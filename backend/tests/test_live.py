"""The live relay: two people on one page, read only, reconnecting, and being removed."""

import asyncio
import json
import uuid

import pytest
from starlette.websockets import WebSocketDisconnect

from .conftest import signup

PLAIN = b"\xe0"


def token_of(headers: dict) -> str:
    return headers["Authorization"].split()[1]


def setup(client, access="write"):
    aiko = signup(client)
    rahul = signup(client, email="rahul@example.com", password="rahul-pass-1")
    book_id = client.get("/api/books", headers=aiko).json()[0]["id"]
    page_id = client.get(f"/api/books/{book_id}/pages", headers=aiko).json()[0]["id"]
    token = client.post(f"/api/books/{book_id}/invites", json={"access": access}, headers=aiko).json()["token"]
    client.post(f"/api/invites/{token}/accept", json={}, headers=rahul)
    return aiko, rahul, book_id, page_id


def hello(ws, headers, since=0, client_id=None, unlock=None):
    ws.send_text(
        json.dumps({"type": "auth", "token": token_of(headers), "since": since, "client": client_id, "unlock": unlock})
    )
    welcome = ws.receive_json()
    assert welcome["type"] == "welcome", welcome
    frames = []
    while True:
        msg = ws.receive()
        if msg.get("text"):
            data = json.loads(msg["text"])
            assert data["type"] == "synced", data
            return welcome, frames, data["seq"]
        frames.append(msg["bytes"])


def send_update(ws, ref: int, payload: bytes):
    ws.send_bytes(bytes([1]) + ref.to_bytes(4, "big") + payload)


def parse(frame: bytes) -> tuple[int, int, bytes]:
    return frame[0], int.from_bytes(frame[1:9], "big"), frame[9:]


def test_two_people_see_each_others_updates(client):
    aiko, rahul, _, page_id = setup(client)
    url = f"/api/ws/pages/{page_id}"
    with client.websocket_connect(url) as a, client.websocket_connect(url) as r:
        wa, _, _ = hello(a, aiko, client_id=11)
        wr, _, _ = hello(r, rahul, client_id=22)
        assert (wa["role"], wr["role"]) == ("owner", "write")
        assert wr["others"] == 1

        send_update(a, 7, PLAIN + b"hello from aiko")
        assert a.receive_json() == {"type": "ack", "ref": 7, "seq": 1}
        assert parse(r.receive_bytes()) == (1, 1, PLAIN + b"hello from aiko")

        send_update(r, 1, PLAIN + b"hi aiko")
        assert r.receive_json() == {"type": "ack", "ref": 1, "seq": 2}
        assert parse(a.receive_bytes()) == (1, 2, PLAIN + b"hi aiko")

        # Awareness (cursor, "Rahul is here") is passed on but never stored.
        r.send_bytes(bytes([2]) + b"cursor-at-5")
        assert a.receive_bytes() == bytes([2]) + b"cursor-at-5"

    # The updates were stored for anyone who joins later.
    with client.websocket_connect(url) as late:
        _, frames, seq = hello(late, aiko)
        assert [parse(f)[1:] for f in frames] == [(1, PLAIN + b"hello from aiko"), (2, PLAIN + b"hi aiko")]
        assert seq == 2


def test_leaving_tells_the_others_to_drop_the_cursor(client):
    aiko, rahul, _, page_id = setup(client)
    url = f"/api/ws/pages/{page_id}"
    with client.websocket_connect(url) as a:
        hello(a, aiko, client_id=11)
        with client.websocket_connect(url) as r:
            hello(r, rahul, client_id=22)
        assert a.receive_json() == {"type": "left", "client": 22}


def test_read_only_friend_is_refused_by_the_server(client):
    aiko, rahul, _, page_id = setup(client, access="read")
    url = f"/api/ws/pages/{page_id}"
    with client.websocket_connect(url) as a, client.websocket_connect(url) as r:
        hello(a, aiko)
        welcome, _, _ = hello(r, rahul)
        assert welcome["role"] == "read"
        # A hacked client that ignores the hidden buttons still can't write.
        send_update(r, 5, PLAIN + b"sneaky edit")
        assert r.receive_json() == {"type": "error", "ref": 5, "code": "read-only"}
        # Nothing reached Aiko or the log; her next update is number 1.
        send_update(a, 1, PLAIN + b"mine")
        assert a.receive_json()["seq"] == 1
        assert parse(r.receive_bytes())[1] == 1


def test_reconnect_gets_only_what_was_missed(client):
    aiko, rahul, _, page_id = setup(client)
    url = f"/api/ws/pages/{page_id}"
    with client.websocket_connect(url) as a:
        hello(a, aiko)
        for i in range(3):
            send_update(a, i, PLAIN + f"u{i}".encode())
            a.receive_json()
    # Rahul was offline after seq 1 and comes back.
    with client.websocket_connect(url) as r:
        _, frames, seq = hello(r, rahul, since=1)
        assert [parse(f)[1] for f in frames] == [2, 3]
        assert seq == 3


def test_snapshot_folds_in_the_log(client):
    aiko, _, _, page_id = setup(client)
    url = f"/api/ws/pages/{page_id}"
    with client.websocket_connect(url) as a:
        hello(a, aiko)
        for i in range(3):
            send_update(a, i, PLAIN + bytes([i]))
            a.receive_json()

    # A browser saves the whole page, covering updates 1-2. Update 3 stays in the log.
    r = client.put(f"/api/pages/{page_id}/snapshot?covers_seq=2", content=PLAIN + b"state@2", headers=aiko)
    assert r.json()["snapshot_seq"] == 2
    assert client.put(f"/api/pages/{page_id}/snapshot?covers_seq=9", content=PLAIN, headers=aiko).status_code == 422

    with client.websocket_connect(url) as fresh:
        _, frames, seq = hello(fresh, aiko, since=0)
        assert [parse(f)[:2] for f in frames] == [(3, 2), (1, 3)]  # snapshot@2, then update 3
        assert parse(frames[0])[2] == PLAIN + b"state@2"
        assert seq == 3
    # Someone who already had update 1 is behind the snapshot too: they get it.
    with client.websocket_connect(url) as behind:
        _, frames, _ = hello(behind, aiko, since=1)
        assert [parse(f)[:2] for f in frames] == [(3, 2), (1, 3)]
    # Up to date: nothing to send.
    with client.websocket_connect(url) as current:
        _, frames, seq = hello(current, aiko, since=3)
        assert frames == [] and seq == 3


def test_removing_a_friend_kicks_them_out_instantly(client):
    aiko, rahul, book_id, page_id = setup(client)
    url = f"/api/ws/pages/{page_id}"
    share_id = client.get(f"/api/books/{book_id}/shares", headers=aiko).json()[0]["id"]
    with client.websocket_connect(url) as r:
        hello(r, rahul)
        # Downgrade first: the open page turns read only on the spot.
        client.patch(f"/api/shares/{share_id}", json={"access": "read"}, headers=aiko)
        assert r.receive_json() == {"type": "role", "role": "read"}
        client.delete(f"/api/shares/{share_id}", headers=aiko)
        assert r.receive_json() == {"type": "revoked"}
        with pytest.raises(WebSocketDisconnect) as exc:
            r.receive_json()
        assert exc.value.code == 4403
    # And can't come back.
    with client.websocket_connect(url) as r:
        r.send_text(json.dumps({"type": "auth", "token": token_of(rahul)}))
        with pytest.raises(WebSocketDisconnect) as exc:
            r.receive_json()
        assert exc.value.code == 4404


def test_deleting_the_page_closes_the_room(client):
    aiko, rahul, _, page_id = setup(client)
    with client.websocket_connect(f"/api/ws/pages/{page_id}") as r:
        hello(r, rahul)
        client.delete(f"/api/pages/{page_id}", headers=aiko)
        assert r.receive_json() == {"type": "gone"}


def test_strangers_and_bad_tokens_are_turned_away(client):
    aiko, _, _, page_id = setup(client)
    mei = signup(client, email="mei@example.com")
    url = f"/api/ws/pages/{page_id}"
    for auth, code in [(token_of(mei), 4404), ("nonsense", 4401)]:
        with client.websocket_connect(url) as ws:
            ws.send_text(json.dumps({"type": "auth", "token": auth}))
            with pytest.raises(WebSocketDisconnect) as exc:
                ws.receive_json()
            assert exc.value.code == code
    with client.websocket_connect(f"/api/ws/pages/{uuid.uuid4()}") as ws:
        ws.send_text(json.dumps({"type": "auth", "token": token_of(aiko)}))
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_json()
        assert exc.value.code == 4404


def test_locked_diary_needs_the_unlock_token_for_its_owner(client):
    aiko, _, book_id, page_id = setup(client)
    client.put(f"/api/books/{book_id}/lock", json={"code": "2468"}, headers=aiko)
    url = f"/api/ws/pages/{page_id}"
    with client.websocket_connect(url) as ws:
        ws.send_text(json.dumps({"type": "auth", "token": token_of(aiko)}))
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_json()
        assert exc.value.code == 4423
    unlock = client.post(f"/api/books/{book_id}/unlock", json={"code": "2468"}, headers=aiko).json()["unlock_token"]
    with client.websocket_connect(url) as ws:
        welcome, _, _ = hello(ws, aiko, unlock=unlock)
        assert welcome["role"] == "owner"


def test_stale_key_updates_are_refused(client):
    aiko, _, _, page_id = setup(client)
    with client.websocket_connect(f"/api/ws/pages/{page_id}") as a:
        hello(a, aiko)
        # Page isn't encrypted yet (key 0): data sealed with key 3 doesn't belong here.
        send_update(a, 1, b"\xe1" + (3).to_bytes(4, "big") + bytes(12) + b"ciphertext")
        assert a.receive_json() == {"type": "error", "ref": 1, "code": "stale-key"}
        send_update(a, 2, b"no envelope")
        assert a.receive_json() == {"type": "error", "ref": 2, "code": "bad-envelope"}


# ---------- several servers, one room (the Redis pub/sub path) ----------


class FakeWs:
    def __init__(self):
        self.sent: list = []

    async def send_bytes(self, b):
        self.sent.append(b)

    async def send_text(self, t):
        self.sent.append(json.loads(t))

    async def close(self, code=1000, reason=""):
        self.sent.append(("closed", code))


def test_friends_on_different_servers_see_each_other():
    from app.hub import Conn, Hub, MemoryBroker

    async def run():
        redis = MemoryBroker()  # stands in for Redis pub/sub
        roles = {"rahul": "write"}
        server1 = Hub(redis.connect(), recheck=lambda page, user: roles["rahul"])
        server2 = Hub(redis.connect(), recheck=lambda page, user: roles["rahul"])
        await server1.start()
        await server2.start()

        page, book = uuid.uuid4(), uuid.uuid4()
        aiko_id, rahul_id = uuid.uuid4(), uuid.uuid4()
        aiko = Conn(ws=FakeWs(), user_id=aiko_id, page_id=page, book_id=book, role="owner")
        rahul = Conn(ws=FakeWs(), user_id=rahul_id, page_id=page, book_id=book, role="write")
        server1.join(aiko)
        server2.join(rahul)
        writers = [asyncio.create_task(c.writer()) for c in (aiko, rahul)]

        await server1.to_room(page, b"\x01update-from-aiko", exclude=aiko.id)
        await server2.to_room(page, {"type": "left", "client": 5}, exclude=rahul.id)
        # Removing Rahul on server 1 kicks him off server 2.
        roles["rahul"] = None
        await server1.access_changed(book, rahul_id)
        await asyncio.sleep(0.05)
        for w in writers:
            w.cancel()
        return aiko.ws.sent, rahul.ws.sent

    aiko_got, rahul_got = asyncio.run(run())
    assert rahul_got == [b"\x01update-from-aiko", {"type": "revoked"}, ("closed", 4403)]
    assert aiko_got == [{"type": "left", "client": 5}]


def test_updates_can_be_read_over_http_for_rebuilding(client):
    aiko, rahul, _, page_id = setup(client)
    with client.websocket_connect(f"/api/ws/pages/{page_id}") as a:
        hello(a, aiko)
        for i in range(3):
            send_update(a, i, PLAIN + bytes([65 + i]))
            a.receive_json()
    r = client.get(f"/api/pages/{page_id}/updates?after=1", headers=rahul)
    assert r.headers["X-Last-Seq"] == "3"
    body, out = r.content, []
    while body:
        seq, n = int.from_bytes(body[:8], "big"), int.from_bytes(body[8:12], "big")
        out.append((seq, body[12 : 12 + n]))
        body = body[12 + n :]
    assert out == [(2, PLAIN + b"B"), (3, PLAIN + b"C")]
