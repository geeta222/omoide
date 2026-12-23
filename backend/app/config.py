from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """App settings, read from environment variables (or backend/.env)."""

    model_config = SettingsConfigDict(env_file=".env", env_prefix="OMOIDE_", extra="ignore")

    # SQLite works with zero setup for local dev; Docker Compose points this at PostgreSQL.
    database_url: str = "sqlite:///./omoide.db"

    # CHANGE THIS in production. Used to sign login tokens.
    jwt_secret: str = "dev-only-change-me-please-0123456789abcdef"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 60 * 24 * 7  # one week

    # Comma-separated list of frontend origins allowed to call the API.
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Largest Yjs snapshot we accept for one page.
    max_snapshot_bytes: int = 5 * 1024 * 1024

    # Largest single live update (one Yjs update over the WebSocket).
    max_update_bytes: int = 512 * 1024
    # Largest awareness message (cursor + name).
    max_awareness_bytes: int = 16 * 1024

    # Stickers: largest encrypted picture, and how many one person may keep.
    max_sticker_bytes: int = 2 * 1024 * 1024
    max_stickers: int = 500

    # Redis for pub/sub between servers. Empty = one server, rooms in memory only.
    redis_url: str = ""

    # Passkeys (WebAuthn). rp_id must be the site's domain (no port); origins are full URLs.
    webauthn_rp_id: str = "localhost"
    webauthn_rp_name: str = "Omoide"
    webauthn_origins: str = "http://localhost:5173,http://localhost:8080"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def webauthn_origin_list(self) -> list[str]:
        return [o.strip() for o in self.webauthn_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
