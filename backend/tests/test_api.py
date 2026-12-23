from .conftest import signup


def first_book(client, auth) -> str:
    return client.get("/api/books", headers=auth).json()[0]["id"]


def test_health(client):
    assert client.get("/api/health").json()["message"] == "Hello Omoide"


def test_signup_login_and_me(client):
    signup(client)
    r = client.post("/api/auth/signup", json={"email": "AIKO@example.com", "password": "another-pw"})
    assert r.status_code == 409
    r = client.post("/api/auth/login", json={"email": "aiko@example.com", "password": "wrong-pass"})
    assert r.status_code == 401

    r = client.post("/api/auth/login", json={"email": "Aiko@Example.com", "password": "sakura-123"})
    assert r.status_code == 200
    me = client.get("/api/me", headers={"Authorization": f"Bearer {r.json()['access_token']}"}).json()
    assert me["email"] == "aiko@example.com"
    assert me["settings"]["calm_mode"] is False


def test_requires_login(client):
    assert client.get("/api/books").status_code == 401
    assert client.get("/api/books", headers={"Authorization": "Bearer nonsense"}).status_code == 401


def test_new_user_gets_a_diary_open_on_two_pages(client, auth):
    books = client.get("/api/books", headers=auth).json()
    assert [b["title"] for b in books] == ["My Diary"]
    assert books[0]["theme"] == "sakura"
    assert books[0]["page_count"] == 2
    assert books[0]["locked"] is False


def test_books_crud_and_rename(client, auth):
    r = client.post("/api/books", json={"title": "  College Life ", "theme": "autumn"}, headers=auth)
    assert r.status_code == 201
    assert r.json()["title"] == "College Life"
    assert r.json()["page_count"] == 2
    book_id = r.json()["id"]
    assert client.post("/api/books", json={"theme": "neon"}, headers=auth).status_code == 422

    r = client.patch(f"/api/books/{book_id}", json={"title": "Trip with Friends", "theme": "sakura"}, headers=auth)
    assert (r.json()["title"], r.json()["theme"]) == ("Trip with Friends", "sakura")
    assert client.patch(f"/api/books/{book_id}", json={"title": ""}, headers=auth).status_code == 422
    assert len(client.get("/api/books", headers=auth).json()) == 2

    assert client.delete(f"/api/books/{book_id}", headers=auth).status_code == 204
    assert client.get(f"/api/books/{book_id}", headers=auth).status_code == 404


def test_pages_come_in_spreads_and_snapshot_roundtrip(client, auth):
    book_id = first_book(client, auth)
    p1, p2 = client.get(f"/api/books/{book_id}/pages", headers=auth).json()
    assert (p1["position"], p2["position"]) == (1, 2)

    spread = client.post(f"/api/books/{book_id}/pages", json={"font": "indie-flower"}, headers=auth).json()
    assert [p["position"] for p in spread] == [3, 4]
    assert all(p["font"] == "indie-flower" for p in spread)
    single = client.post(f"/api/books/{book_id}/pages?count=1", headers=auth).json()
    assert [p["position"] for p in single] == [5]
    assert client.post(f"/api/books/{book_id}/pages?count=3", headers=auth).status_code == 422

    assert client.get(f"/api/pages/{p1['id']}/snapshot", headers=auth).status_code == 204
    blob = bytes(range(256)) * 2  # arbitrary binary, server must not care what it is
    r = client.put(f"/api/pages/{p1['id']}/snapshot", content=blob, headers=auth)
    assert r.status_code == 200 and r.json()["snapshot_at"]
    assert client.get(f"/api/pages/{p1['id']}/snapshot", headers=auth).content == blob

    r = client.patch(f"/api/pages/{p1['id']}", json={"ink_color": "pink"}, headers=auth)
    assert r.json()["ink_color"] == "pink"
    assert client.patch(f"/api/pages/{p1['id']}", json={"ink_color": "neon"}, headers=auth).status_code == 422

    assert client.get(f"/api/books/{book_id}", headers=auth).json()["page_count"] == 5
    assert client.delete(f"/api/pages/{single[0]['id']}", headers=auth).status_code == 204
    assert len(client.get(f"/api/books/{book_id}/pages", headers=auth).json()) == 4


def test_snapshot_size_limit(client, auth):
    page_id = client.get(f"/api/books/{first_book(client, auth)}/pages", headers=auth).json()[0]["id"]
    assert client.put(f"/api/pages/{page_id}/snapshot", content=b"x" * 2048, headers=auth).status_code == 413
    assert client.put(f"/api/pages/{page_id}/snapshot", content=b"", headers=auth).status_code == 400


def test_other_users_cannot_see_my_diary(client, auth):
    book_id = first_book(client, auth)
    page_id = client.get(f"/api/books/{book_id}/pages", headers=auth).json()[0]["id"]

    rahul = signup(client, email="rahul@example.com")
    assert book_id not in [b["id"] for b in client.get("/api/books", headers=rahul).json()]
    # 404, not 403: a stranger can't even tell the book exists
    assert client.get(f"/api/books/{book_id}", headers=rahul).status_code == 404
    assert client.get(f"/api/books/{book_id}/pages", headers=rahul).status_code == 404
    assert client.get(f"/api/pages/{page_id}/snapshot", headers=rahul).status_code == 404
    assert client.put(f"/api/pages/{page_id}/snapshot", content=b"evil", headers=rahul).status_code == 404
    assert client.post(f"/api/books/{book_id}/pages", headers=rahul).status_code == 404
    assert client.delete(f"/api/books/{book_id}", headers=rahul).status_code == 404
    assert client.post(f"/api/books/{book_id}/unlock", json={"code": "1234"}, headers=rahul).status_code == 404
    assert client.put(f"/api/books/{book_id}/lock", json={"code": "1234"}, headers=rahul).status_code == 404


def test_lock_code(client, auth):
    book_id = first_book(client, auth)
    page_id = client.get(f"/api/books/{book_id}/pages", headers=auth).json()[0]["id"]
    client.put(f"/api/pages/{page_id}/snapshot", content=b"secret", headers=auth)

    assert client.put(f"/api/books/{book_id}/lock", json={"code": "12"}, headers=auth).status_code == 422
    r = client.put(f"/api/books/{book_id}/lock", json={"code": "2468"}, headers=auth)
    assert r.json()["locked"] is True

    # Title and cover still show on the shelf, but nothing inside opens.
    assert client.get("/api/books", headers=auth).json()[0]["locked"] is True
    assert client.get(f"/api/books/{book_id}/pages", headers=auth).status_code == 423
    assert client.get(f"/api/pages/{page_id}/snapshot", headers=auth).status_code == 423
    assert client.put(f"/api/pages/{page_id}/snapshot", content=b"x", headers=auth).status_code == 423
    assert client.patch(f"/api/pages/{page_id}", json={"font": "caveat"}, headers=auth).status_code == 423
    assert client.post(f"/api/books/{book_id}/pages", headers=auth).status_code == 423
    assert client.delete(f"/api/books/{book_id}", headers=auth).status_code == 423
    # Renaming is fine while locked.
    assert client.patch(f"/api/books/{book_id}", json={"title": "Secret"}, headers=auth).status_code == 200

    assert client.post(f"/api/books/{book_id}/unlock", json={"code": "0000"}, headers=auth).status_code == 403
    token = client.post(f"/api/books/{book_id}/unlock", json={"code": "2468"}, headers=auth).json()["unlock_token"]
    unlocked = {**auth, "X-Book-Unlock": token}
    assert client.get(f"/api/pages/{page_id}/snapshot", headers=unlocked).content == b"secret"
    assert len(client.get(f"/api/books/{book_id}/pages", headers=unlocked).json()) == 2

    # An unlock token is not a login token, and only opens its own book.
    assert client.get("/api/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401
    other = client.post("/api/books", json={"title": "Other", "code": "1111"}, headers=auth).json()
    assert client.get(f"/api/books/{other['id']}/pages", headers=unlocked).status_code == 423

    # Changing or removing the code needs the current one.
    assert client.put(f"/api/books/{book_id}/lock", json={"code": None}, headers=auth).status_code == 403
    wrong_pw = {"code": None, "password": "not-my-password"}
    assert client.put(f"/api/books/{book_id}/lock", json=wrong_pw, headers=auth).status_code == 403
    r = client.put(f"/api/books/{book_id}/lock", json={"code": "1357", "current_code": "2468"}, headers=auth)
    assert r.json()["locked"] is True
    # Forgot the code: the account password can remove it.
    r = client.put(f"/api/books/{book_id}/lock", json={"code": None, "password": "sakura-123"}, headers=auth)
    assert r.json()["locked"] is False
    assert client.get(f"/api/books/{book_id}/pages", headers=auth).status_code == 200


def test_too_many_wrong_codes(client, auth):
    book_id = first_book(client, auth)
    client.put(f"/api/books/{book_id}/lock", json={"code": "2468"}, headers=auth)
    for _ in range(5):
        assert client.post(f"/api/books/{book_id}/unlock", json={"code": "0000"}, headers=auth).status_code == 403
    # Even the right code waits now.
    assert client.post(f"/api/books/{book_id}/unlock", json={"code": "2468"}, headers=auth).status_code == 429


def test_settings(client, auth):
    body = {"calm_mode": True, "reminder_time": "21:30:00", "timezone": "Asia/Tokyo"}
    r = client.patch("/api/me/settings", json=body, headers=auth)
    assert r.status_code == 200
    s = r.json()
    assert (s["calm_mode"], s["reminder_time"], s["timezone"]) == (True, "21:30:00", "Asia/Tokyo")
    s = client.patch("/api/me/settings", json={"reminder_time": None}, headers=auth).json()
    assert s["reminder_time"] is None and s["calm_mode"] is True


def test_random_quote(client, auth):
    q = client.get("/api/quotes/random", headers=auth).json()
    assert q["text"] and q["mood"]
    assert client.get("/api/quotes/random?mood=happy", headers=auth).json()["mood"] == "happy"


def test_seed_quotes_adds_only_missing(client):
    from sqlalchemy import func, select

    from app.db import SessionLocal
    from app.models import Quote
    from app.seed import QUOTES, seed_quotes

    with SessionLocal() as db:
        db.delete(db.scalars(select(Quote).where(Quote.text == QUOTES[-1][0])).one())
        db.commit()
        seed_quotes(db)
        seed_quotes(db)  # running it again changes nothing
        assert db.scalar(select(func.count()).select_from(Quote)) == len(QUOTES)
        assert all(m in {"happy", "calm", "sad", "stressed"} for _, _, m in QUOTES)


def test_timestamps_are_utc_aware(client, auth):
    page_id = client.get(f"/api/books/{first_book(client, auth)}/pages", headers=auth).json()[0]["id"]
    saved = client.put(f"/api/pages/{page_id}/snapshot", content=b"\x01", headers=auth).json()
    # Must carry a zone, or browsers read UTC as local time.
    assert saved["snapshot_at"].endswith(("Z", "+00:00"))


def test_old_database_gets_new_columns(tmp_path):
    """A diary made before lock codes existed must still start up."""
    from sqlalchemy import create_engine, inspect, text

    from app.db import Base, add_missing_columns

    engine = create_engine(f"sqlite:///{(tmp_path / 'old.db').as_posix()}")
    Base.metadata.create_all(engine)
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE books DROP COLUMN lock_hash"))
    add_missing_columns(engine)
    assert "lock_hash" in {c["name"] for c in inspect(engine).get_columns("books")}
