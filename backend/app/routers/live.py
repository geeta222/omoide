"""The live relay: one WebSocket room per page.

The server is a *relay*. It receives an update, checks the sender may write, stores it,
gives it a number and passes it on, without ever reading what's inside. That's why adding
end-to-end encryption (Milestone 4) changed nothing here except one header check.

Protocol (after the WebSocket opens):

  client -> {"type": "auth", "token": ..., "unlock": ..., "since": N, "client": awarenessId}
  server -> {"type": "welcome", "role": ..., "key_version": ..., "last_seq": ...}
  server -> [3][seq u64][snapshot]         only if the client is behind the snapshot
  server -> [1][seq u64][update] ...       every stored update after `since` (catch-up)
  server -> {"type": "synced", "seq": N}

  client -> [1][ref u32][update]           an edit. Answered with {"type":"ack","ref","seq"}
                                           or {"type":"error","ref","code"} (read-only, stale-key)
  client -> [2][awareness]                 cursor / name / colour, passed on, never stored
  server -> [1][seq][update] | [2][awareness] | {"type": "left", "client": id}
  server -> {"type": "role" | "revoked" | "gone" | "rekey" | "style", ...}

Each page numbers its own updates 1, 2, 3, ... so a client that reconnects says the last
number it has and gets exactly what it missed.
"""

import asyncio
import contextlib
import json
import uuid
from dataclasses import dataclass

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy import select, update

from ..access import lock_applies, page_role
from ..config import get_settings
from ..db import SessionLocal
from ..envelope import BadEnvelope, key_version_of
from ..hub import Conn, Hub
from ..models import Page, PageUpdate, User, utcnow
from ..security import decode_token, unlock_token_valid

router = APIRouter(tags=["live"])

UPDATE, AWARENESS, SNAPSHOT = 1, 2, 3
AUTH_TIMEOUT = 10


@dataclass
class Joined:
    role: str
    book_id: uuid.UUID
    key_version: int
    last_seq: int
    snapshot_seq: int


def _join(page_id: uuid.UUID, user_id: uuid.UUID, unlock: str | None) -> Joined | int:
    """Returns the join info, or a close code."""
    with SessionLocal() as db:
        if db.get(User, user_id) is None:
            return 4401
        page = db.get(Page, page_id)
        if page is None:
            return 4404
        role = page_role(db, page, user_id)
        if role is None:
            return 4404  # same as "doesn't exist"
        if lock_applies(page.book, user_id) and not (unlock and unlock_token_valid(unlock, user_id, page.book_id)):
            return 4423
        return Joined(role, page.book_id, page.key_version, page.last_seq, page.snapshot_seq)


def _catch_up(page_id: uuid.UUID, since: int) -> tuple[tuple[int, bytes] | None, list[tuple[int, bytes]]]:
    """The snapshot (if the client is behind it) and every update after that."""
    with SessionLocal() as db:
        page = db.get(Page, page_id)
        if page is None:
            return None, []
        snapshot = None
        start = since
        if page.snapshot and (since == 0 or since < page.snapshot_seq):
            snapshot = (page.snapshot_seq, page.snapshot)
            start = max(since, page.snapshot_seq)
        rows = db.execute(
            select(PageUpdate.seq, PageUpdate.data)
            .where(PageUpdate.page_id == page_id, PageUpdate.seq > start)
            .order_by(PageUpdate.seq)
        ).all()
        return snapshot, [(seq, data) for seq, data in rows]


def _store(page_id: uuid.UUID, user_id: uuid.UUID, data: bytes) -> tuple[int | None, str | None]:
    """Check (fresh from the database, every time) and store one update. Returns (seq, error)."""
    with SessionLocal() as db:
        page = db.get(Page, page_id)
        if page is None:
            return None, "gone"
        role = page_role(db, page, user_id)
        if role is None:
            return None, "revoked"
        if role == "read":
            return None, "read-only"  # hiding buttons isn't enough: the server says no
        try:
            if key_version_of(data) != page.key_version:
                return None, "stale-key"
        except BadEnvelope:
            return None, "bad-envelope"
        # Take the next number for this page. The row lock makes concurrent writers queue up.
        seq = db.execute(
            update(Page).where(Page.id == page_id).values(last_seq=Page.last_seq + 1).returning(Page.last_seq)
        ).scalar_one()
        db.add(PageUpdate(page_id=page_id, seq=seq, author_id=user_id, data=data))
        page.updated_at = utcnow()
        db.commit()
        return seq, None


def _recheck(page_id: uuid.UUID, user_id: uuid.UUID) -> str | None:
    with SessionLocal() as db:
        page = db.get(Page, page_id)
        return page_role(db, page, user_id) if page else None


def frame(kind: int, seq: int, payload: bytes) -> bytes:
    return bytes([kind]) + seq.to_bytes(8, "big") + payload


@router.websocket("/ws/pages/{page_id}")
async def page_room(ws: WebSocket, page_id: uuid.UUID) -> None:
    hub: Hub = ws.app.state.hub
    settings = get_settings()
    await ws.accept()

    # The token comes in the first message, not the URL, so it never lands in access logs.
    try:
        auth = json.loads(await asyncio.wait_for(ws.receive_text(), AUTH_TIMEOUT))
        user_id = decode_token(str(auth["token"]))
        since = max(0, int(auth.get("since") or 0))
        client_id = auth.get("client")
        client_id = int(client_id) if client_id is not None else None
    except HTTPException:
        await ws.close(code=4401, reason="not logged in")
        return
    except (TimeoutError, KeyError, TypeError, ValueError, WebSocketDisconnect):
        with contextlib.suppress(Exception):
            await ws.close(code=4400, reason="bad hello")
        return

    joined = await asyncio.to_thread(_join, page_id, user_id, auth.get("unlock"))
    if isinstance(joined, int):
        await ws.close(code=joined)
        return

    conn = Conn(ws=ws, user_id=user_id, page_id=page_id, book_id=joined.book_id, role=joined.role, client_id=client_id)
    writer = asyncio.create_task(conn.writer())
    # Join first, then catch up: an update arriving in between is sent twice at worst, and
    # applying a Yjs update twice changes nothing. The client also drops seqs it already has.
    hub.join(conn)
    try:
        conn.send(
            {
                "type": "welcome",
                "role": joined.role,
                "key_version": joined.key_version,
                "last_seq": joined.last_seq,
                "snapshot_seq": joined.snapshot_seq,
                "others": hub.room_size(page_id) - 1,
            }
        )
        snapshot, updates = await asyncio.to_thread(_catch_up, page_id, since)
        if snapshot:
            conn.send(frame(SNAPSHOT, *snapshot))
        for seq, data in updates:
            conn.send(frame(UPDATE, seq, data))
        conn.send({"type": "synced", "seq": updates[-1][0] if updates else max(since, snapshot[0] if snapshot else 0)})

        while not conn.closed:
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                break
            data = msg.get("bytes")
            if data is None:
                text = msg.get("text") or ""
                if text == '{"type":"ping"}':
                    conn.send({"type": "pong"})
                continue
            if not data:
                continue
            kind = data[0]
            if kind == UPDATE and len(data) > 5:
                ref = int.from_bytes(data[1:5], "big")
                payload = data[5:]
                if len(payload) > settings.max_update_bytes:
                    conn.send({"type": "error", "ref": ref, "code": "too-large"})
                    continue
                seq, error = await asyncio.to_thread(_store, page_id, user_id, payload)
                if error:
                    conn.send({"type": "error", "ref": ref, "code": error})
                    if error == "read-only" and conn.role != "read":
                        conn.role = "read"
                        conn.send({"type": "role", "role": "read"})
                    if error in ("revoked", "gone"):
                        conn.close(4403 if error == "revoked" else 4404)
                    continue
                assert seq is not None
                conn.send({"type": "ack", "ref": ref, "seq": seq})
                await hub.to_room(page_id, frame(UPDATE, seq, payload), exclude=conn.id)
            elif kind == AWARENESS and len(data) <= settings.max_awareness_bytes:
                await hub.to_room(page_id, data, exclude=conn.id)
    except WebSocketDisconnect:
        pass
    finally:
        hub.leave(conn)
        if client_id is not None:
            # Let the others drop this tab's cursor at once instead of waiting for a timeout.
            await hub.to_room(page_id, {"type": "left", "client": client_id})
        conn.close(1000)
        with contextlib.suppress(Exception):
            await asyncio.wait_for(writer, 2)
        writer.cancel()


def make_recheck():
    return _recheck
