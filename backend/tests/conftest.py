import os
import tempfile
from pathlib import Path

# Point the app at a throwaway SQLite file before it is imported.
_tmp = Path(tempfile.mkdtemp()) / "test.db"
os.environ["OMOIDE_DATABASE_URL"] = f"sqlite:///{_tmp.as_posix()}"
os.environ["OMOIDE_MAX_SNAPSHOT_BYTES"] = "1024"
os.environ["OMOIDE_MAX_STICKER_BYTES"] = "4096"
os.environ["OMOIDE_MAX_STICKERS"] = "3"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture()
def client():
    Base.metadata.drop_all(engine)
    with TestClient(app) as c:  # runs startup: creates tables + seeds quotes
        yield c


def signup(client: TestClient, email: str = "aiko@example.com", password: str = "sakura-123") -> dict:
    r = client.post("/api/auth/signup", json={"email": email, "password": password, "display_name": "Aiko"})
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture()
def auth(client):
    return signup(client)
