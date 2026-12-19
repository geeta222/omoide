from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .db import Base, SessionLocal, add_missing_columns, engine
from .routers import auth, books, pages, quotes
from .seed import seed_quotes


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Milestone 1 keeps it simple: create missing tables on start. Switch to Alembic
    # migrations before the first real deploy with user data (see decisions.md).
    Base.metadata.create_all(engine)
    add_missing_columns(engine)
    with SessionLocal() as db:
        seed_quotes(db)
    yield


app = FastAPI(title="Omoide API", version="0.1.0", lifespan=lifespan)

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


for r in (auth.router, books.router, pages.router, quotes.router):
    api.include_router(r)

app.include_router(api)
