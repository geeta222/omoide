"""Live rooms: one room per page, and a broker so several servers act as one.

A server keeps the WebSocket connections it holds in local rooms. Every message for a room
is delivered to the local connections straight away and also published on the broker.
Other servers receive it and deliver it to *their* connections in that room. With one
server (local dev, tests) the broker is a no-op; in Docker/production it is Redis pub/sub.

Control events (someone's access changed, a page was deleted, a page key changed) go over
the same broker, so removing a friend kicks them out on whichever server they're on.
"""

import asyncio
import contextlib
import json
import logging
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, Protocol

from starlette.websockets import WebSocket

log = logging.getLogger("omoide.hub")

ROOM_PREFIX = "omoide:room:"
CONTROL_CHANNEL = "omoide:control"
# A client that can't keep up gets disconnected (it will reconnect and catch up from the log).
MAX_QUEUE = 1000


class Broker(Protocol):
    async def start(self, on_message: Callable[[str, bytes], Awaitable[None]]) -> None: ...
    async def publish(self, channel: str, data: bytes) -> None: ...
    async def stop(self) -> None: ...


class LocalBroker:
    """One server: nothing to pass on."""

    async def start(self, on_message) -> None:
        pass

    async def publish(self, channel: str, data: bytes) -> None:
        pass

    async def stop(self) -> None:
        pass


class MemoryBroker:
    """Several hubs in one process (tests): stands in for Redis."""

    def __init__(self) -> None:
        self._subs: list[Callable[[str, bytes], Awaitable[None]]] = []

    def connect(self) -> "MemoryBroker._Client":
        return MemoryBroker._Client(self)

    class _Client:
        def __init__(self, parent: "MemoryBroker") -> None:
            self.parent = parent
            self.handler: Callable[[str, bytes], Awaitable[None]] | None = None

        async def start(self, on_message) -> None:
            self.handler = on_message
            self.parent._subs.append(on_message)

        async def publish(self, channel: str, data: bytes) -> None:
            for sub in list(self.parent._subs):
                await sub(channel, data)

        async def stop(self) -> None:
            if self.handler in self.parent._subs:
                self.parent._subs.remove(self.handler)


class RedisBroker:
    """Redis pub/sub. Every server subscribes to all room channels and keeps what it needs."""

    def __init__(self, url: str) -> None:
        import redis.asyncio as redis

        self._redis = redis.from_url(url)
        self._pubsub = self._redis.pubsub()
        self._task: asyncio.Task | None = None

    async def start(self, on_message) -> None:
        await self._pubsub.psubscribe(ROOM_PREFIX + "*", CONTROL_CHANNEL)

        async def reader() -> None:
            async for msg in self._pubsub.listen():
                if msg["type"] not in ("message", "pmessage"):
                    continue
                channel = msg["channel"].decode() if isinstance(msg["channel"], bytes) else msg["channel"]
                try:
                    await on_message(channel, msg["data"])
                except Exception:  # one bad message must not stop the reader
                    log.exception("broker message failed")

        self._task = asyncio.create_task(reader())

    async def publish(self, channel: str, data: bytes) -> None:
        await self._redis.publish(channel, data)

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._task
        with contextlib.suppress(Exception):
            await self._pubsub.aclose()
            await self._redis.aclose()


@dataclass(eq=False)
class Conn:
    """One browser tab on one page."""

    ws: WebSocket
    user_id: uuid.UUID
    page_id: uuid.UUID
    book_id: uuid.UUID
    role: str
    client_id: int | None = None  # the tab's Yjs awareness id, so others can drop its cursor
    id: str = field(default_factory=lambda: uuid.uuid4().hex)
    queue: asyncio.Queue = field(default_factory=lambda: asyncio.Queue(MAX_QUEUE))
    closed: bool = False

    def send(self, message: bytes | dict) -> None:
        """Queue a message; one writer task per connection sends them in order."""
        if self.closed:
            return
        try:
            self.queue.put_nowait(message)
        except asyncio.QueueFull:
            self.close(4408, "too slow")

    def close(self, code: int, reason: str = "") -> None:
        if self.closed:
            return
        self.closed = True
        with contextlib.suppress(asyncio.QueueFull):
            self.queue.put_nowait(("close", code, reason))

    async def writer(self) -> None:
        while True:
            item = await self.queue.get()
            try:
                if isinstance(item, tuple):
                    await self.ws.close(code=item[1], reason=item[2])
                    return
                if isinstance(item, bytes):
                    await self.ws.send_bytes(item)
                else:
                    await self.ws.send_text(json.dumps(item))
            except Exception:  # socket already gone
                return


# A function that decides a connection's current role again (None = no access any more).
Recheck = Callable[[uuid.UUID, uuid.UUID], str | None]


def _pack(header: dict, body: bytes = b"") -> bytes:
    return json.dumps(header).encode() + b"\n" + body


def _unpack(data: bytes) -> tuple[dict, bytes]:
    head, _, body = data.partition(b"\n")
    return json.loads(head), body


class Hub:
    def __init__(self, broker: Broker | None = None, recheck: Recheck | None = None) -> None:
        self.broker: Broker = broker or LocalBroker()
        self.server_id = uuid.uuid4().hex
        self.rooms: dict[uuid.UUID, set[Conn]] = {}
        self.recheck = recheck

    async def start(self) -> None:
        await self.broker.start(self._on_broker)

    async def stop(self) -> None:
        await self.broker.stop()

    # ---------- rooms ----------
    def join(self, conn: Conn) -> None:
        self.rooms.setdefault(conn.page_id, set()).add(conn)

    def leave(self, conn: Conn) -> None:
        room = self.rooms.get(conn.page_id)
        if room is not None:
            room.discard(conn)
            if not room:
                del self.rooms[conn.page_id]

    def room_size(self, page_id: uuid.UUID) -> int:
        return len(self.rooms.get(page_id, ()))

    def _deliver(self, page_id: uuid.UUID, message: bytes | dict, exclude: str | None) -> None:
        for conn in list(self.rooms.get(page_id, ())):
            if conn.id != exclude:
                conn.send(message)

    async def to_room(self, page_id: uuid.UUID, message: bytes | dict, exclude: str | None = None) -> None:
        """Send to everyone on this page, on every server (except connection ``exclude``)."""
        self._deliver(page_id, message, exclude)
        header = {"o": self.server_id, "x": exclude}
        if isinstance(message, bytes):
            payload = _pack({**header, "b": 1}, message)
        else:
            payload = _pack({**header, "j": message})
        await self.broker.publish(ROOM_PREFIX + str(page_id), payload)

    # ---------- control events ----------
    async def control(self, event: dict[str, Any]) -> None:
        await self._apply_control(event)
        await self.broker.publish(CONTROL_CHANNEL, _pack({"o": self.server_id, "e": event}))

    async def access_changed(self, book_id: uuid.UUID, user_id: uuid.UUID) -> None:
        await self.control({"type": "access", "book": str(book_id), "user": str(user_id)})

    async def pages_gone(self, page_ids: list[uuid.UUID]) -> None:
        await self.control({"type": "gone", "pages": [str(p) for p in page_ids]})

    async def _apply_control(self, event: dict[str, Any]) -> None:
        kind = event.get("type")
        if kind == "gone":
            for pid in event["pages"]:
                for conn in list(self.rooms.get(uuid.UUID(pid), ())):
                    conn.send({"type": "gone"})
                    conn.close(4404, "page deleted")
        elif kind == "access" and self.recheck is not None:
            book_id, user_id = uuid.UUID(event["book"]), uuid.UUID(event["user"])
            affected = [
                c for room in self.rooms.values() for c in room if c.book_id == book_id and c.user_id == user_id
            ]
            for conn in affected:
                role = await asyncio.to_thread(self.recheck, conn.page_id, conn.user_id)
                if role is None:
                    conn.send({"type": "revoked"})
                    conn.close(4403, "access removed")
                elif role != conn.role:
                    conn.role = role
                    conn.send({"type": "role", "role": role})

    async def _on_broker(self, channel: str, data: bytes) -> None:
        header, body = _unpack(data)
        if header.get("o") == self.server_id:
            return  # our own message, already delivered locally
        if channel == CONTROL_CHANNEL:
            await self._apply_control(header["e"])
        elif channel.startswith(ROOM_PREFIX):
            page_id = uuid.UUID(channel[len(ROOM_PREFIX) :])
            if page_id in self.rooms:
                self._deliver(page_id, body if header.get("b") else header["j"], header.get("x"))
