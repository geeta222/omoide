import logging
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .db import Base, SessionLocal, add_missing_columns, engine
from .hub import Hub, LocalBroker, RedisBroker
from .routers import auth, books, keys, live, pages, passkeys, quotes, shares, stickers
from .seed import seed_quotes


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Milestone 1 keeps it simple: create missing tables on start. Switch to Alembic
    # migrations before the first real deploy with user data (see decisions.md).
    Base.metadata.create_all(engine)
    add_missing_columns(engine)
    with SessionLocal() as db:
        seed_quotes(db)

    _app.state.hub = await start_hub(get_settings().redis_url)
    yield
    await _app.state.hub.stop()


async def start_hub(redis_url: str) -> Hub:
    """Live rooms. With Redis, several API servers share rooms; without it, just this one."""
    if redis_url:
        try:
            hub = Hub(RedisBroker(redis_url), recheck=live.make_recheck())
            await hub.start()
            return hub
        except Exception:
            logging.getLogger("omoide").warning("Redis unavailable; live rooms stay on this server")
    hub = Hub(LocalBroker(), recheck=live.make_recheck())
    await hub.start()
    return hub


app = FastAPI(title="Omoide API", version="0.4.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origin_list,
    allow_credentials=False,  # we use bearer tokens, not cookies
    allow_methods=["*"],
    allow_headers=["*"],
)

api = APIRouter(prefix="/api")


@api.get("/health", tags=["meta"])
def health() -> dict[str, str]:
    return {"status": "ok", "message": "Hello Omoide"}


for r in (
    auth.router,
    books.router,
    pages.router,
    shares.router,
    keys.router,
    passkeys.router,
    live.router,
    stickers.router,
    quotes.router,
):
    api.include_router(r)

app.include_router(api)
