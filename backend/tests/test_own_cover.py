"""The owner's own picture as a diary's cover: sealed in the browser, opaque here."""

import base64
import os

from app.db import SessionLocal
from app.models import BookCover, Share

from .conftest import signup


def sealed(body: bytes = b"picture") -> bytes:
    return b"\xe1" + (1).to_bytes(4, "big") + os.urandom(12) + body + os.urandom(16)


def put(client, auth, book, data=None, **extra):
    data = data if data is not None else sealed()
    body = {"key_version": 1, "book_key": "B" * 60, "owner_key": "O" * 60, "data": base64.b64encode(data).decode()}
    return client.put(f"/api/books/{book}/own-cover", json={**body, **extra}, headers=auth)


def new_book(client, auth, **extra):
    r = client.post("/api/books", json={"title": "Mine", "owner_key": "K" * 60, **extra}, headers=auth)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_set_show_change_and_remove(client, auth):
    book = new_book(client, auth)
    url = f"/api/books/{book}"
    assert client.get(url, headers=auth).json()["own_cover"] is None
    assert client.patch(url, json={"cover": "own"}, headers=auth).status_code == 409  # no picture yet

    data = sealed()
    out = put(client, auth, book, data).json()
    assert out["cover"] == "own" and out["own_cover"]["owner_key"] == "O" * 60
    first = out["own_cover"]["id"]
    r = client.get(f"{url}/own-cover/{first}", headers=auth)
    assert r.content == data and "immutable" in r.headers["cache-control"]

    # Another cover, and back again: the picture is kept.
    assert client.patch(url, json={"cover": "denim"}, headers=auth).json()["own_cover"]["id"] == first
    assert client.patch(url, json={"cover": "own"}, headers=auth).json()["cover"] == "own"

    second = put(client, auth, book).json()["own_cover"]["id"]
    assert second != first
    assert client.get(f"{url}/own-cover/{first}", headers=auth).status_code == 404

    out = client.delete(f"{url}/own-cover", headers=auth).json()
    assert out["cover"] == "theme" and out["own_cover"] is None


def test_who_may_see_and_change_it(client, auth):
    book = new_book(client, auth)
    pic = put(client, auth, book).json()["own_cover"]["id"]
    url = f"/api/books/{book}/own-cover"
    friend = signup(client, "mei@example.com")
    assert client.get(f"{url}/{pic}", headers=friend).status_code == 404
    assert put(client, friend, book).status_code == 404
    assert client.get(f"{url}/{pic}").status_code == 401

    with SessionLocal() as db:
        import uuid

        me = uuid.UUID(client.get("/api/me", headers=friend).json()["id"])
        db.add(Share(book_id=uuid.UUID(book), user_id=me, access="write"))
        db.commit()
    assert client.get(f"{url}/{pic}", headers=friend).status_code == 200
    seen = client.get(f"/api/books/{book}", headers=friend).json()["own_cover"]
    assert seen["book_key"] == "B" * 60 and seen["owner_key"] is None
    assert put(client, friend, book).status_code == 403
    assert client.delete(url, headers=friend).status_code == 403


def test_only_encrypted_pictures_locked_with_the_current_key(client, auth):
    book = new_book(client, auth)
    assert put(client, auth, book, b"\xff\xd8\xff" + b"x" * 64).status_code == 400
    assert put(client, auth, book, b"\xe1short").status_code == 400
    assert put(client, auth, book, sealed(b"x" * 5000)).status_code == 413
    assert put(client, auth, book, data=None, key_version=2).status_code == 409
    key = f"/api/books/{book}/own-cover/key"
    assert client.put(key, json={"key_version": 1, "book_key": "N" * 60}, headers=auth).status_code == 404
    put(client, auth, book)
    r = client.put(key, json={"key_version": 1, "book_key": "N" * 60}, headers=auth)
    assert r.json()["own_cover"]["book_key"] == "N" * 60
    assert client.put(key, json={"key_version": 2, "book_key": "N" * 60}, headers=auth).status_code == 409


def test_locked_diary_shows_its_cover_and_deleting_takes_it_along(client, auth):
    book = new_book(client, auth, code="1234")
    pic = put(client, auth, book).json()["own_cover"]["id"]
    assert client.get(f"/api/books/{book}/own-cover/{pic}", headers=auth).status_code == 200
    token = client.post(f"/api/books/{book}/unlock", json={"code": "1234"}, headers=auth).json()["unlock_token"]
    r = client.delete(f"/api/books/{book}", headers={**auth, "X-Book-Unlock": token})
    assert r.status_code == 204
    with SessionLocal() as db:
        assert db.query(BookCover).count() == 0
