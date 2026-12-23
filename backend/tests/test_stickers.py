"""Milestone 2: stickers. The browser encrypts each picture; the server stores opaque bytes."""

import os

from .conftest import signup


def sealed(body: bytes = b"picture") -> bytes:
    return b"\xe1" + (1).to_bytes(4, "big") + os.urandom(12) + body + os.urandom(16)


def new(client, auth, digest="a" * 64, **extra):
    body = {"digest": digest, "width": 300, "height": 200, "locked_key": "K" * 60, **extra}
    return client.post("/api/stickers", json=body, headers=auth)


def test_add_upload_list_and_fetch_a_sticker(client, auth):
    r = new(client, auth)
    assert r.status_code == 201, r.text
    s = r.json()
    assert s["uploaded"] is False
    # Not in the tray until the picture arrives.
    assert client.get("/api/stickers", headers=auth).json() == []

    data = sealed()
    r = client.put(f"/api/stickers/{s['id']}/image", content=data, headers=auth)
    assert r.status_code == 200, r.text
    assert r.json()["uploaded"] is True and r.json()["size"] == len(data)

    tray = client.get("/api/stickers", headers=auth).json()
    assert [t["id"] for t in tray] == [s["id"]]
    assert tray[0]["locked_key"] == "K" * 60

    # A friend who sees the sticker on a shared page can fetch the (encrypted) picture.
    friend = signup(client, "mei@example.com")
    r = client.get(f"/api/stickers/{s['id']}/image", headers=friend)
    assert r.status_code == 200 and r.content == data
    assert "immutable" in r.headers["cache-control"]
    # ...but it isn't in their tray, and they can't replace it.
    assert client.get("/api/stickers", headers=friend).json() == []
    assert client.put(f"/api/stickers/{s['id']}/image", content=sealed(), headers=friend).status_code == 404
    # Signed out: nothing.
    assert client.get(f"/api/stickers/{s['id']}/image").status_code == 401


def test_the_same_picture_is_stored_once(client, auth):
    first = new(client, auth).json()
    client.put(f"/api/stickers/{first['id']}/image", content=sealed(), headers=auth)
    again = new(client, auth)
    assert again.status_code == 200
    assert again.json()["id"] == first["id"] and again.json()["uploaded"] is True
    # Pictures never change once stored.
    assert client.put(f"/api/stickers/{first['id']}/image", content=sealed(), headers=auth).status_code == 409
    # Someone else's identical digest is their own sticker (digests are per person).
    other = signup(client, "mei@example.com")
    assert new(client, other).json()["id"] != first["id"]


def test_only_encrypted_pictures_within_the_size_limit(client, auth):
    sid = new(client, auth).json()["id"]
    url = f"/api/stickers/{sid}/image"
    assert client.put(url, content=b"\x89PNG\r\n\x1a\n" + b"x" * 64, headers=auth).status_code == 400
    assert client.put(url, content=b"\xe1short", headers=auth).status_code == 400
    assert client.put(url, content=b"", headers=auth).status_code == 400
    assert client.put(url, content=sealed(b"x" * 5000), headers=auth).status_code == 413
    assert new(client, auth, digest="NOT-HEX").status_code == 422


def test_how_many_stickers_one_person_keeps(client, auth):
    for i in range(3):
        assert new(client, auth, digest=f"{i}" * 64).status_code == 201
    r = new(client, auth, digest="f" * 64)
    assert r.status_code == 409
    # Adding a picture you already have is still fine.
    assert new(client, auth, digest="0" * 64).status_code == 200


def test_removing_from_the_tray_keeps_the_picture(client, auth):
    sid = new(client, auth).json()["id"]
    client.put(f"/api/stickers/{sid}/image", content=sealed(), headers=auth)
    assert client.delete(f"/api/stickers/{sid}", headers=auth).status_code == 204
    assert client.get("/api/stickers", headers=auth).json() == []
    # Pages that use it still show it.
    assert client.get(f"/api/stickers/{sid}/image", headers=auth).status_code == 200
    # Adding it again puts it back, no upload needed.
    again = new(client, auth).json()
    assert again["id"] == sid and again["uploaded"] is True
    assert len(client.get("/api/stickers", headers=auth).json()) == 1
    # Someone else can't touch your tray.
    other = signup(client, "mei@example.com")
    assert client.delete(f"/api/stickers/{sid}", headers=other).status_code == 404
