"""Milestone 4: keys, recovery, device linking and key changes. The server only sees ciphertext."""

import base64
import hashlib
import os

from .conftest import signup

PUB = "P" * 400  # stand-ins: the server must treat keys as opaque text
BACKUP = "B" * 300


def sealed(version: int, body: bytes = b"ciphertext") -> bytes:
    return b"\xe1" + version.to_bytes(4, "big") + os.urandom(12) + body


def b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def keys_body(proof: bytes):
    return {"public_key": PUB, "key_backup": BACKUP, "recovery_proof": proof.hex()}


def test_signup_with_keys_and_recover_a_forgotten_password(client):
    proof = os.urandom(32)
    r = client.post(
        "/api/auth/signup",
        json={"email": "aiko@example.com", "password": "sakura-123", "keys": keys_body(proof)},
    )
    auth = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert client.get("/api/me", headers=auth).json()["has_keys"] is True
    assert client.get("/api/me/keys", headers=auth).json() == {"public_key": PUB, "key_backup": BACKUP}

    from app.db import SessionLocal
    from app.models import User

    with SessionLocal() as db:
        stored = db.query(User).one().recovery_check
    assert stored == hashlib.sha256(proof).hexdigest() and proof.hex() not in stored

    wrong = {"email": "aiko@example.com", "recovery_proof": os.urandom(32).hex(), "new_password": "new-pass-99"}
    assert client.post("/api/auth/recover", json=wrong).status_code == 403
    right = {**wrong, "recovery_proof": proof.hex()}
    r = client.post("/api/auth/recover", json=right)
    assert r.status_code == 200
    assert (
        client.post("/api/auth/login", json={"email": "aiko@example.com", "password": "new-pass-99"}).status_code == 200
    )
    assert (
        client.post("/api/auth/login", json={"email": "aiko@example.com", "password": "sakura-123"}).status_code == 401
    )


def test_keys_are_set_once(client):
    auth = signup(client)
    assert client.get("/api/me", headers=auth).json()["has_keys"] is False
    assert client.put("/api/me/keys", json=keys_body(os.urandom(32)), headers=auth).status_code == 200
    # Replacing would orphan every diary locked with the old key.
    assert client.put("/api/me/keys", json=keys_body(os.urandom(32)), headers=auth).status_code == 409
    # A new recovery key needs the password.
    new = {"key_backup": "N" * 300, "recovery_proof": os.urandom(32).hex(), "password": "wrong-pass"}
    assert client.put("/api/me/recovery", json=new, headers=auth).status_code == 403
    assert client.put("/api/me/recovery", json={**new, "password": "sakura-123"}, headers=auth).status_code == 204
    assert client.get("/api/me/keys", headers=auth).json()["key_backup"] == "N" * 300


def test_link_a_new_device(client):
    auth = signup(client)
    link = client.post("/api/devices/links", headers=auth).json()
    assert client.get(f"/api/devices/links/{link['id']}", headers=auth).json()["payload"] is None
    # Someone else can't answer it.
    rahul = signup(client, email="rahul@example.com")
    payload = '{"epk":"...","iv":"...","ct":"..."}'
    assert client.put(f"/api/devices/links/{link['id']}", json={"payload": payload}, headers=rahul).status_code == 404
    assert client.put(f"/api/devices/links/{link['id']}", json={"payload": payload}, headers=auth).status_code == 204
    assert client.put(f"/api/devices/links/{link['id']}", json={"payload": payload}, headers=auth).status_code == 409
    assert client.get(f"/api/devices/links/{link['id']}", headers=auth).json()["payload"] == payload
    # Handed out once, then gone.
    assert client.get(f"/api/devices/links/{link['id']}", headers=auth).status_code == 404


def test_encrypting_an_old_page_and_new_pages_born_encrypted(client):
    auth = signup(client)
    book_id = client.get("/api/books", headers=auth).json()[0]["id"]
    p1 = client.get(f"/api/books/{book_id}/pages", headers=auth).json()[0]["id"]
    client.put(f"/api/pages/{p1}/snapshot", content=b"\xe0plain words", headers=auth)

    r = client.put(f"/api/books/{book_id}/key", json={"owner_key": "OWNERKEY"}, headers=auth)
    assert (r.json()["key_version"], r.json()["my_key"]) == (1, "OWNERKEY")
    assert client.put(f"/api/books/{book_id}/key", json={"owner_key": "X"}, headers=auth).status_code == 409

    body = {"key_version": 1, "page_key": "PK1", "snapshot": b64(sealed(1)), "covers_seq": 0}
    r = client.post(f"/api/pages/{p1}/rekey", json=body, headers=auth)
    assert r.status_code == 200, r.text
    assert (r.json()["key_version"], r.json()["page_key"]) == (1, "PK1")
    # The database now holds only ciphertext for this page.
    assert client.get(f"/api/pages/{p1}/snapshot", headers=auth).content.startswith(b"\xe1\x00\x00\x00\x01")
    # Plaintext (or the old key) is refused from now on.
    assert client.put(f"/api/pages/{p1}/snapshot", content=b"\xe0plain", headers=auth).status_code == 409
    assert client.put(f"/api/pages/{p1}/snapshot", content=sealed(1), headers=auth).status_code == 200

    added = client.post(f"/api/books/{book_id}/pages", json={"page_keys": ["K3", "K4"]}, headers=auth).json()
    assert [(p["key_version"], p["page_key"]) for p in added] == [(1, "K3"), (1, "K4")]
    assert client.post(f"/api/books/{book_id}/pages", json={"page_keys": ["only one"]}, headers=auth).status_code == 422


def test_removing_a_friend_marks_the_page_for_a_new_key(client):
    aiko = signup(client)
    rahul = signup(client, email="rahul@example.com")
    book_id = client.get("/api/books", headers=aiko).json()[0]["id"]
    client.put(f"/api/books/{book_id}/key", json={"owner_key": "OK1"}, headers=aiko)
    p1, p2 = (p["id"] for p in client.get(f"/api/books/{book_id}/pages", headers=aiko).json())
    for p in (p1, p2):
        body = {"key_version": 1, "page_key": "PK1", "snapshot": b64(sealed(1)), "covers_seq": 0}
        client.post(f"/api/pages/{p}/rekey", json=body, headers=aiko)

    # Share page 1 with Rahul. The page key travels inside the invite, sealed with the link secret.
    inv = client.post(
        f"/api/books/{book_id}/invites",
        json={"page_id": p1, "access": "write", "wrapped_key": "SEALED-FOR-LINK", "key_version": 1},
        headers=aiko,
    ).json()
    preview = client.get(f"/api/invites/{inv['token']}", headers=rahul).json()
    assert preview["wrapped_key"] == "SEALED-FOR-LINK"
    # An encrypted share needs the friend's own copy of the key.
    assert client.post(f"/api/invites/{inv['token']}/accept", json={}, headers=rahul).status_code == 422
    client.post(f"/api/invites/{inv['token']}/accept", json={"shared_key": "PK1-FOR-RAHUL"}, headers=rahul)
    assert client.get(f"/api/books/{book_id}/pages", headers=rahul).json()[0]["my_key"] == "PK1-FOR-RAHUL"

    share_id = client.get(f"/api/books/{book_id}/shares", headers=aiko).json()[0]["id"]
    client.delete(f"/api/shares/{share_id}", headers=aiko)
    pages = {p["id"]: p for p in client.get(f"/api/books/{book_id}/pages", headers=aiko).json()}
    assert pages[p1]["needs_rekey"] is True and pages[p2]["needs_rekey"] is False

    # The owner's browser re-encrypts the page with a fresh key.
    stale = {"key_version": 3, "page_key": "PK2", "snapshot": b64(sealed(3)), "covers_seq": 0}
    assert client.post(f"/api/pages/{p1}/rekey", json=stale, headers=aiko).status_code == 409
    ok = {"key_version": 2, "page_key": "PK2", "snapshot": b64(sealed(2)), "covers_seq": 0}
    assert client.post(f"/api/pages/{p1}/rekey", json=ok, headers=aiko).json()["needs_rekey"] is False


def test_rotating_the_whole_book_after_a_friend_leaves(client):
    aiko = signup(client)
    rahul = signup(client, email="rahul@example.com")
    mei = signup(client, email="mei@example.com")
    book_id = client.get("/api/books", headers=aiko).json()[0]["id"]
    client.put(f"/api/books/{book_id}/key", json={"owner_key": "OK1"}, headers=aiko)
    pages = [p["id"] for p in client.get(f"/api/books/{book_id}/pages", headers=aiko).json()]
    for friend, key in ((rahul, "BK1-R"), (mei, "BK1-M")):
        inv = client.post(f"/api/books/{book_id}/invites", json={"wrapped_key": "W", "key_version": 1}, headers=aiko)
        client.post(f"/api/invites/{inv.json()['token']}/accept", json={"shared_key": key}, headers=friend)
    shares = {s["user"]["email"]: s["id"] for s in client.get(f"/api/books/{book_id}/shares", headers=aiko).json()}

    client.delete(f"/api/shares/{shares['rahul@example.com']}", headers=aiko)
    assert client.get(f"/api/books/{book_id}", headers=aiko).json()["needs_rekey"] is True

    page_body = {"key_version": 1, "page_key": "NEW", "snapshot": b64(sealed(1)), "covers_seq": 0}
    body = {"key_version": 2, "owner_key": "OK2", "shares": {}, "pages": {p: page_body for p in pages}}
    # Must include Mei's new copy of the book key...
    assert client.post(f"/api/books/{book_id}/rekey", json=body, headers=aiko).status_code == 409
    body["shares"] = {shares["mei@example.com"]: "BK2-M"}
    # ...and every page.
    partial = {**body, "pages": {pages[0]: page_body}}
    assert client.post(f"/api/books/{book_id}/rekey", json=partial, headers=aiko).status_code == 409
    r = client.post(f"/api/books/{book_id}/rekey", json=body, headers=aiko)
    assert r.status_code == 200, r.text
    assert (r.json()["key_version"], r.json()["my_key"], r.json()["needs_rekey"]) == (2, "OK2", False)
    mei_book = next(b for b in client.get("/api/books", headers=mei).json() if b["id"] == book_id)
    assert (mei_book["key_version"], mei_book["my_key"]) == (2, "BK2-M")
    # Friends can't rotate keys.
    assert client.post(f"/api/books/{book_id}/rekey", json=body, headers=mei).status_code == 403


def test_passkey_options_and_guards(client):
    auth = signup(client)
    book_id = client.get("/api/books", headers=auth).json()[0]["id"]
    r = client.post("/api/passkeys/register/options", headers=auth).json()
    assert r["options"]["rp"]["id"] == "localhost" and r["options"]["challenge"] and r["state"]
    assert r["options"]["authenticatorSelection"]["userVerification"] == "required"
    # Unlocking with a passkey only makes sense for a locked diary, with a passkey set up.
    assert client.post(f"/api/books/{book_id}/unlock/passkey/options", headers=auth).status_code == 400
    client.put(f"/api/books/{book_id}/lock", json={"code": "2468"}, headers=auth)
    assert client.post(f"/api/books/{book_id}/unlock/passkey/options", headers=auth).status_code == 404
    # A forged answer is refused.
    bad = {"state": r["state"], "credential": {"id": "abc", "rawId": "abc", "type": "public-key", "response": {}}}
    assert client.post(f"/api/books/{book_id}/unlock/passkey", json=bad, headers=auth).status_code == 403
    assert client.get("/api/passkeys", headers=auth).json() == []


def test_owner_gives_a_key_to_a_friend_shared_before_encryption(client):
    aiko = signup(client)
    rahul = signup(client, email="rahul@example.com")
    book_id = client.get("/api/books", headers=aiko).json()[0]["id"]
    token = client.post(f"/api/books/{book_id}/invites", json={}, headers=aiko).json()["token"]
    client.post(f"/api/invites/{token}/accept", json={}, headers=rahul)
    share = client.get(f"/api/books/{book_id}/shares", headers=aiko).json()[0]
    assert share["has_key"] is False
    assert client.put(f"/api/shares/{share['id']}/key", json={"shared_key": "K"}, headers=rahul).status_code == 404
    r = client.put(f"/api/shares/{share['id']}/key", json={"shared_key": "K"}, headers=aiko)
    assert r.json()["has_key"] is True
    assert next(b for b in client.get("/api/books", headers=rahul).json() if b["id"] == book_id)["my_key"] == "K"
    # Friends can't re-encrypt the owner's pages.
    page_id = client.get(f"/api/books/{book_id}/pages", headers=rahul).json()[0]["id"]
    body = {"key_version": 1, "page_key": "X", "snapshot": b64(sealed(1)), "covers_seq": 0}
    assert client.post(f"/api/pages/{page_id}/rekey", json=body, headers=rahul).status_code == 403
