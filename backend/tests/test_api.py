from .conftest import signup


def test_health(client):
    assert client.get("/api/health").json()["message"] == "Hello Omoide"


def test_signup_login_and_me(client):
    signup(client)
    assert (
        client.post("/api/auth/signup", json={"email": "AIKO@example.com", "password": "another-pw"}).status_code == 409
    )
    assert (
        client.post("/api/auth/login", json={"email": "aiko@example.com", "password": "wrong-pass"}).status_code == 401
    )

    r = client.post("/api/auth/login", json={"email": "Aiko@Example.com", "password": "sakura-123"})
    assert r.status_code == 200
    me = client.get("/api/me", headers={"Authorization": f"Bearer {r.json()['access_token']}"}).json()
    assert me["email"] == "aiko@example.com"
    assert me["settings"]["calm_mode"] is False


def test_requires_login(client):
    assert client.get("/api/books").status_code == 401
    assert client.get("/api/books", headers={"Authorization": "Bearer nonsense"}).status_code == 401


def test_new_user_gets_a_diary(client, auth):
    books = client.get("/api/books", headers=auth).json()
    assert [b["title"] for b in books] == ["My Diary"]
    assert books[0]["theme"] == "sakura"


def test_books_crud(client, auth):
    r = client.post("/api/books", json={"title": "College Life", "theme": "autumn"}, headers=auth)
    assert r.status_code == 201
    book_id = r.json()["id"]
    assert client.post("/api/books", json={"theme": "neon"}, headers=auth).status_code == 422

    r = client.patch(f"/api/books/{book_id}", json={"theme": "sakura"}, headers=auth)
    assert r.json()["theme"] == "sakura"
    assert len(client.get("/api/books", headers=auth).json()) == 2

    assert client.delete(f"/api/books/{book_id}", headers=auth).status_code == 204
    assert client.get(f"/api/books/{book_id}", headers=auth).status_code == 404


def test_pages_and_snapshot_roundtrip(client, auth):
    book_id = client.get("/api/books", headers=auth).json()[0]["id"]
    p1 = client.post(f"/api/books/{book_id}/pages", headers=auth).json()
    p2 = client.post(
        f"/api/books/{book_id}/pages", json={"font": "indie-flower", "paper_style": "dotted"}, headers=auth
    ).json()
    assert (p1["position"], p2["position"]) == (1, 2)
    assert p2["font"] == "indie-flower"

    assert client.get(f"/api/pages/{p1['id']}/snapshot", headers=auth).status_code == 204

    blob = bytes(range(256)) * 2  # arbitrary binary, server must not care what it is
    r = client.put(f"/api/pages/{p1['id']}/snapshot", content=blob, headers=auth)
    assert r.status_code == 200 and r.json()["snapshot_at"]
    r = client.get(f"/api/pages/{p1['id']}/snapshot", headers=auth)
    assert r.content == blob

    r = client.patch(f"/api/pages/{p1['id']}", json={"ink_color": "pink"}, headers=auth)
    assert r.json()["ink_color"] == "pink"
    assert client.patch(f"/api/pages/{p1['id']}", json={"ink_color": "neon"}, headers=auth).status_code == 422

    assert client.get(f"/api/books/{book_id}", headers=auth).json()["page_count"] == 2
    assert client.delete(f"/api/pages/{p2['id']}", headers=auth).status_code == 204
    assert [p["id"] for p in client.get(f"/api/books/{book_id}/pages", headers=auth).json()] == [p1["id"]]


def test_snapshot_size_limit(client, auth):
    book_id = client.get("/api/books", headers=auth).json()[0]["id"]
    page_id = client.post(f"/api/books/{book_id}/pages", headers=auth).json()["id"]
    assert client.put(f"/api/pages/{page_id}/snapshot", content=b"x" * 2048, headers=auth).status_code == 413
    assert client.put(f"/api/pages/{page_id}/snapshot", content=b"", headers=auth).status_code == 400


def test_other_users_cannot_see_my_diary(client, auth):
    book_id = client.get("/api/books", headers=auth).json()[0]["id"]
    page_id = client.post(f"/api/books/{book_id}/pages", headers=auth).json()["id"]

    rahul = signup(client, email="rahul@example.com")
    assert book_id not in [b["id"] for b in client.get("/api/books", headers=rahul).json()]
    # 404, not 403: a stranger can't even tell the book exists
    assert client.get(f"/api/books/{book_id}", headers=rahul).status_code == 404
    assert client.get(f"/api/books/{book_id}/pages", headers=rahul).status_code == 404
    assert client.get(f"/api/pages/{page_id}/snapshot", headers=rahul).status_code == 404
    assert client.put(f"/api/pages/{page_id}/snapshot", content=b"evil", headers=rahul).status_code == 404
    assert client.post(f"/api/books/{book_id}/pages", headers=rahul).status_code == 404
    assert client.delete(f"/api/books/{book_id}", headers=rahul).status_code == 404


def test_settings(client, auth):
    r = client.patch(
        "/api/me/settings",
        json={"calm_mode": True, "reminder_time": "21:30:00", "timezone": "Asia/Tokyo"},
        headers=auth,
    )
    assert r.status_code == 200
    s = r.json()
    assert (s["calm_mode"], s["reminder_time"], s["timezone"]) == (True, "21:30:00", "Asia/Tokyo")
    s = client.patch("/api/me/settings", json={"reminder_time": None}, headers=auth).json()
    assert s["reminder_time"] is None and s["calm_mode"] is True


def test_random_quote(client, auth):
    q = client.get("/api/quotes/random", headers=auth).json()
    assert q["text"] and q["mood"]
    assert client.get("/api/quotes/random?mood=happy", headers=auth).json()["mood"] == "happy"


def test_timestamps_are_utc_aware(client, auth):
    book_id = client.get("/api/books", headers=auth).json()[0]["id"]
    page_id = client.post(f"/api/books/{book_id}/pages", headers=auth).json()["id"]
    saved = client.put(f"/api/pages/{page_id}/snapshot", content=b"\x01", headers=auth).json()
    # Must carry a zone, or browsers read UTC as local time.
    assert saved["snapshot_at"].endswith(("Z", "+00:00"))
