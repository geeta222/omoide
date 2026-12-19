"""Database tables for Milestone 1.

These mirror ``schema.sql`` (users ≈ auth.users + profiles). Columns needed only by
later milestones (owner_key, page_key, ...) are already here so we don't need to
reshape tables later. Tables for sharing, stickers and push come in their milestones.
"""

import uuid
from datetime import UTC, date, datetime, time

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    Time,
    TypeDecorator,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def utcnow() -> datetime:
    return datetime.now(UTC)


class UTCDateTime(TypeDecorator):
    """Timezone-aware datetimes everywhere. SQLite drops the zone, so add UTC back on read."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is not None and value.tzinfo is None:
            value = value.replace(tzinfo=UTC)
        return value.astimezone(UTC) if value is not None else None

    def process_result_value(self, value, dialect):
        if value is not None and value.tzinfo is None:
            value = value.replace(tzinfo=UTC)
        return value


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(100))
    display_name: Mapped[str | None] = mapped_column(String(80))
    public_key: Mapped[str | None] = mapped_column(Text)  # Milestone 4
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    settings: Mapped["UserSettings"] = relationship(back_populates="user", cascade="all, delete-orphan", uselist=False)
    books: Mapped[list["Book"]] = relationship(back_populates="owner", cascade="all, delete-orphan")


class UserSettings(Base):
    __tablename__ = "settings"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    reminder_time: Mapped[time | None] = mapped_column(Time)  # null = quote reminders off
    night_mode: Mapped[bool] = mapped_column(Boolean, default=False)
    calm_mode: Mapped[bool] = mapped_column(Boolean, default=False)
    key_backup: Mapped[str | None] = mapped_column(Text)  # Milestone 4

    user: Mapped[User] = relationship(back_populates="settings")


class Book(Base):
    __tablename__ = "books"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(120), default="My Diary")
    theme: Mapped[str] = mapped_column(String(32), default="sakura")
    owner_key: Mapped[str | None] = mapped_column(Text)  # Milestone 4
    # bcrypt hash of the diary's lock code; null = no lock.
    lock_hash: Mapped[str | None] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    owner: Mapped[User] = relationship(back_populates="books")
    pages: Mapped[list["Page"]] = relationship(
        back_populates="book", cascade="all, delete-orphan", order_by="Page.position"
    )


class Page(Base):
    __tablename__ = "pages"
    __table_args__ = (Index("ix_pages_book_position", "book_id", "position"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    book_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("books.id", ondelete="CASCADE"))
    position: Mapped[int] = mapped_column(Integer)
    entry_date: Mapped[date] = mapped_column(Date, default=lambda: utcnow().date())
    font: Mapped[str] = mapped_column(String(32), default="caveat")
    ink_color: Mapped[str] = mapped_column(String(32), default="black")
    paper_style: Mapped[str] = mapped_column(String(16), default="lined")
    page_key: Mapped[str | None] = mapped_column(Text)  # Milestone 4
    # The whole page as one Yjs update. The server never decodes it.
    snapshot: Mapped[bytes | None] = mapped_column(LargeBinary)
    snapshot_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    book: Mapped[Book] = relationship(back_populates="pages")


class Quote(Base):
    __tablename__ = "quotes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    text: Mapped[str] = mapped_column(Text)
    author: Mapped[str | None] = mapped_column(String(120))
    mood: Mapped[str] = mapped_column(String(32))
