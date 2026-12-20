from .conftest import signup


def setup_pair(client):
    """Aiko owns a diary; Rahul is a friend with no access yet."""
    aiko = signup(client)
    rahul = signup(client, email="rahul@example.com")
    book_id = client.get("/api/books", headers=aiko).json()[0]["id"]
    pages = client.get(f"/api/books/{book_id}/pages", headers=aiko).json()
    return aiko, rahul, book_id, [p["id"] for p in pages]


def invite(client, owner, book_id, **body) -> str:
    r = client.post(f"/api/books/{book_id}/invites", json=body, headers=owner)
    assert r.status_code == 201, r.text
    return r.json()["token"]


def test_share_whole_book_including_future_pages(client):
    aiko, rahul, book_id, (p1, p2) = setup_pair(client)
    token = invite(client, aiko, book_id, access="read")

    preview = client.get(f"/api/invites/{token}", headers=rahul).json()
    assert (preview["status"], preview["book_title"], preview["access"]) == ("ok", "My Diary", "read")
    assert preview["owner_name"] == "Aiko"
    assert client.get(f"/api/invites/{token}", headers=aiko).json()["status"] == "own"

    r = client.post(f"/api/invites/{token}/accept", json={}, headers=rahul)
    assert r.status_code == 200 and r.json()["book_id"] == book_id

    shelf = client.get("/api/books", headers=rahul).json()
    shared = next(b for b in shelf if b["id"] == book_id)
    assert (shared["role"], shared["owner_name"], shared["page_count"]) == ("read", "Aiko", 2)
    assert client.get("/api/books", headers=aiko).json()[0]["shared"] is True

    # New pages in a shared book are shared too.
    client.post(f"/api/books/{book_id}/pages", headers=aiko)
    assert len(client.get(f"/api/books/{book_id}/pages", headers=rahul).json()) == 4

    # Read only really is read only.
    assert client.get(f"/api/pages/{p1}/snapshot", headers=rahul).status_code == 204
    assert client.put(f"/api/pages/{p1}/snapshot", content=b"\xe0x", headers=rahul).status_code == 403
    assert client.patch(f"/api/pages/{p1}", json={"font": "caveat"}, headers=rahul).status_code == 403
    assert client.post(f"/api/books/{book_id}/pages", headers=rahul).status_code == 403
    # Friends never manage the book.
    assert client.patch(f"/api/books/{book_id}", json={"title": "Mine now"}, headers=rahul).status_code == 403
    assert client.delete(f"/api/books/{book_id}", headers=rahul).status_code == 403
    assert client.delete(f"/api/pages/{p1}", headers=rahul).status_code == 403
    assert client.get(f"/api/books/{book_id}/shares", headers=rahul).status_code == 403

    # The link works once.
    mei = signup(client, email="mei@example.com")
    assert client.post(f"/api/invites/{token}/accept", json={}, headers=mei).status_code == 410
    assert client.get(f"/api/invites/{token}", headers=mei).json()["status"] == "used"


def test_share_one_page_hides_everything_else(client):
    aiko, rahul, book_id, (p1, p2) = setup_pair(client)
    other_book = client.post("/api/books", json={"title": "Secret"}, headers=aiko).json()["id"]
    token = invite(client, aiko, book_id, access="write", page_id=p2)
    assert client.get(f"/api/invites/{token}", headers=rahul).json()["page_number"] == 2
    client.post(f"/api/invites/{token}/accept", json={}, headers=rahul)

    shelf = client.get("/api/books", headers=rahul).json()
    ids = [b["id"] for b in shelf]
    assert book_id in ids and other_book not in ids
    book = next(b for b in shelf if b["id"] == book_id)
    assert book["role"] is None and book["page_count"] == 1

    # Only the shared page exists for Rahul.
    assert [p["id"] for p in client.get(f"/api/books/{book_id}/pages", headers=rahul).json()] == [p2]
    assert client.get(f"/api/pages/{p1}/snapshot", headers=rahul).status_code == 404
    assert client.put(f"/api/pages/{p1}/snapshot", content=b"\xe0x", headers=rahul).status_code == 404
    assert client.get(f"/api/books/{other_book}", headers=rahul).status_code == 404
    # He can write on his page, but not add pages to the book.
    assert client.put(f"/api/pages/{p2}/snapshot", content=b"\xe0hi", headers=rahul).status_code == 200
    assert client.post(f"/api/books/{book_id}/pages", headers=rahul).status_code == 403


def test_change_access_and_remove(client):
    aiko, rahul, book_id, (p1, _) = setup_pair(client)
    client.post(f"/api/invites/{invite(client, aiko, book_id, access='read')}/accept", json={}, headers=rahul)

    shares = client.get(f"/api/books/{book_id}/shares", headers=aiko).json()
    assert len(shares) == 1
    assert shares[0]["user"]["email"] == "rahul@example.com" and shares[0]["page_id"] is None
    share_id = shares[0]["id"]

    assert client.put(f"/api/pages/{p1}/snapshot", content=b"\xe0x", headers=rahul).status_code == 403
    r = client.patch(f"/api/shares/{share_id}", json={"access": "write"}, headers=aiko)
    assert r.json()["access"] == "write"
    assert client.put(f"/api/pages/{p1}/snapshot", content=b"\xe0x", headers=rahul).status_code == 200
    # Only the owner changes access.
    assert client.patch(f"/api/shares/{share_id}", json={"access": "write"}, headers=rahul).status_code == 404

    assert client.delete(f"/api/shares/{share_id}", headers=aiko).status_code == 204
    assert client.get(f"/api/books/{book_id}", headers=rahul).status_code == 404
    assert book_id not in [b["id"] for b in client.get("/api/books", headers=rahul).json()]


def test_friend_can_leave(client):
    aiko, rahul, book_id, _ = setup_pair(client)
    client.post(f"/api/invites/{invite(client, aiko, book_id)}/accept", json={}, headers=rahul)
    share_id = client.get(f"/api/books/{book_id}/shares", headers=aiko).json()[0]["id"]
    assert client.delete(f"/api/shares/{share_id}", headers=rahul).status_code == 204
    assert client.get(f"/api/books/{book_id}/shares", headers=aiko).json() == []


def test_invites_expire_and_can_be_cancelled(client):
    from datetime import timedelta

    from app.db import SessionLocal
    from app.models import Invite, utcnow

    aiko, rahul, book_id, _ = setup_pair(client)
    token = invite(client, aiko, book_id, expires_hours=1)
    assert client.post(f"/api/books/{book_id}/invites", json={"expires_hours": 0}, headers=aiko).status_code == 422
    assert len(client.get(f"/api/books/{book_id}/invites", headers=aiko).json()) == 1

    with SessionLocal() as db:
        inv = db.query(Invite).filter_by(token=token).one()
        inv.expires_at = utcnow() - timedelta(minutes=1)
        db.commit()
    assert client.get(f"/api/invites/{token}", headers=rahul).json()["status"] == "expired"
    assert client.post(f"/api/invites/{token}/accept", json={}, headers=rahul).status_code == 410
    assert client.get(f"/api/books/{book_id}/invites", headers=aiko).json() == []

    token2 = invite(client, aiko, book_id)
    invite_id = client.get(f"/api/books/{book_id}/invites", headers=aiko).json()[0]["id"]
    assert client.delete(f"/api/invites/{invite_id}", headers=rahul).status_code == 404
    assert client.delete(f"/api/invites/{invite_id}", headers=aiko).status_code == 204
    assert client.get(f"/api/invites/{token2}", headers=rahul).status_code == 404


def test_strangers_cannot_invite_or_see_invites(client):
    aiko, rahul, book_id, _ = setup_pair(client)
    assert client.post(f"/api/books/{book_id}/invites", json={}, headers=rahul).status_code == 404
    assert client.get(f"/api/books/{book_id}/invites", headers=rahul).status_code == 404
    other = signup(client, email="other@example.com")
    other_page = client.get(
        f"/api/books/{client.get('/api/books', headers=other).json()[0]['id']}/pages", headers=other
    ).json()[0]["id"]
    # Can't make an invite for someone else's page through your own book.
    r = client.post(f"/api/books/{book_id}/invites", json={"page_id": other_page}, headers=aiko)
    assert r.status_code == 404


def test_lock_code_is_the_owners_alone(client):
    aiko, rahul, book_id, (p1, _) = setup_pair(client)
    client.post(f"/api/invites/{invite(client, aiko, book_id)}/accept", json={}, headers=rahul)
    client.put(f"/api/books/{book_id}/lock", json={"code": "2468"}, headers=aiko)
    assert client.get(f"/api/books/{book_id}/pages", headers=aiko).status_code == 423
    # The friend was shared with on purpose and doesn't know the code.
    assert client.get(f"/api/books/{book_id}/pages", headers=rahul).status_code == 200
    assert next(b for b in client.get("/api/books", headers=rahul).json() if b["id"] == book_id)["locked"] is False


def test_a_new_link_never_lowers_access(client):
    aiko, rahul, book_id, _ = setup_pair(client)
    client.post(f"/api/invites/{invite(client, aiko, book_id, access='write')}/accept", json={}, headers=rahul)
    client.post(f"/api/invites/{invite(client, aiko, book_id, access='read')}/accept", json={}, headers=rahul)
    shares = client.get(f"/api/books/{book_id}/shares", headers=aiko).json()
    assert [s["access"] for s in shares] == ["write"]


def test_cover_and_new_paper_styles(client, auth):
    """A diary has a cover everyone sees, and pages take the new paper styles."""
    h = auth
    book = client.post("/api/books", json={"title": "Starry", "cover": "starry-night"}, headers=h).json()
    assert book["cover"] == "starry-night"
    book = client.patch(f"/api/books/{book['id']}", json={"cover": "kitty-wine"}, headers=h).json()
    assert book["cover"] == "kitty-wine"
    assert client.patch(f"/api/books/{book['id']}", json={"cover": "made-up"}, headers=h).status_code == 422

    page = client.get(f"/api/books/{book['id']}/pages", headers=h).json()[0]
    for style in ("grid", "handmade", "kraft", "sakura-frame", "scrapbook"):
        r = client.patch(f"/api/pages/{page['id']}", json={"paper_style": style}, headers=h)
        assert r.status_code == 200 and r.json()["paper_style"] == style
    assert client.patch(f"/api/pages/{page['id']}", json={"paper_style": "wallpaper"}, headers=h).status_code == 422


def test_backdrop_is_a_personal_setting(client, auth):
    h = auth
    assert client.get("/api/me", headers=h).json()["settings"]["backdrop"] == "theme"
    s = client.patch("/api/me/settings", json={"backdrop": "ocean", "backdrop_soften": 40}, headers=h).json()
    assert (s["backdrop"], s["backdrop_soften"]) == ("ocean", 40)
    assert client.patch("/api/me/settings", json={"backdrop_soften": 95}, headers=h).status_code == 422
    assert client.patch("/api/me/settings", json={"backdrop": "../../etc"}, headers=h).status_code == 422


def test_old_database_gets_the_new_columns(tmp_path):
    """add_missing_columns adds NOT NULL text columns with a quoted default."""
    from sqlalchemy import create_engine, inspect, text

    from app.db import add_missing_columns
    from app.models import Base

    engine = create_engine(f"sqlite:///{tmp_path / 'old.db'}")
    Base.metadata.create_all(engine)
    with engine.begin() as conn:
        conn.exec_driver_sql('ALTER TABLE books DROP COLUMN "cover"')
        conn.exec_driver_sql(
            "INSERT INTO users (id, email, password_hash, created_at) VALUES ('u1', 'a@b.c', 'x', '2026-01-01')"
        )
    add_missing_columns(engine)
    assert "cover" in {c["name"] for c in inspect(engine).get_columns("books")}
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO books (id, owner_id, title, theme, created_at) "
                "VALUES ('b1', 'u1', 't', 'sakura', '2026-01-01')"
            )
        )
        assert conn.execute(text("SELECT cover FROM books")).scalar() == "theme"
