"""Database tables.

These mirror ``schema.sql`` (users ≈ auth.users + profiles).

Milestone 3 adds sharing (``shares``, ``invites``) and the live edit log (``page_updates``).
Milestone 4 adds the key columns (all opaque to the server), device links and passkeys.
Milestone 2 (built after 4) adds ``stickers``: pictures encrypted in the browser.

Everything that holds diary content (``snapshot``, ``page_updates.data``) or a key
(``owner_key``, ``page_key``, ``shared_key``, ``key_backup``) is bytes or text that the
browser made and only the browser can read. The server stores it and passes it on.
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
    UniqueConstraint,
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
    # Milestone 4: the user's RSA-OAEP public key (SPKI, base64). Friends lock keys with it.
    public_key: Mapped[str | None] = mapped_column(Text)
    # SHA-256 of a value derived from the recovery key. Proves you hold the recovery key
    # without letting the server derive the key that opens your private-key backup.
    recovery_check: Mapped[str | None] = mapped_column(String(64))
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
    # The picture behind the book while writing (personal: each reader picks their own).
    backdrop: Mapped[str] = mapped_column(String(32), default="theme", server_default="theme")
    backdrop_soften: Mapped[int] = mapped_column(Integer, default=25, server_default="25")
    # The private key, encrypted in the browser with a key derived from the recovery key.
    key_backup: Mapped[str | None] = mapped_column(Text)

    user: Mapped[User] = relationship(back_populates="settings")


class Book(Base):
    __tablename__ = "books"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(120), default="My Diary")
    theme: Mapped[str] = mapped_column(String(32), default="sakura")
    # The cover everyone sees on the shelf (picked by the owner).
    cover: Mapped[str] = mapped_column(String(32), default="theme", server_default="theme")
    # The book key, locked with the owner's public key. Null until the owner's browser makes one.
    owner_key: Mapped[str | None] = mapped_column(Text)
    # Goes up each time the book key changes (0 = no key yet).
    key_version: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Set when a whole-book share is removed: the owner's browser should change the keys.
    needs_rekey: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    # bcrypt hash of the diary's lock code; null = no lock.
    lock_hash: Mapped[str | None] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    owner: Mapped[User] = relationship(back_populates="books")
    pages: Mapped[list["Page"]] = relationship(
        back_populates="book", cascade="all, delete-orphan", order_by="Page.position"
    )
    shares: Mapped[list["Share"]] = relationship(back_populates="book", cascade="all, delete-orphan")


class BookCover(Base):
    """The owner's own picture as a diary's cover. Encrypted in their browser before upload.

    The picture has its own random key, kept twice: locked with the book key (for everyone who
    holds it: the owner and whole-book friends) and with the owner's public key, so the owner's
    browser can lock it again after the book key changes.
    """

    __tablename__ = "book_covers"

    book_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("books.id", ondelete="CASCADE"), primary_key=True)
    # New for every picture, so browsers can keep a picture for good.
    picture_id: Mapped[uuid.UUID] = mapped_column(Uuid, default=uuid.uuid4)
    owner_key: Mapped[str] = mapped_column(Text)
    book_key: Mapped[str] = mapped_column(Text)
    # Which book key ``book_key`` is locked with.
    key_version: Mapped[int] = mapped_column(Integer)
    # 0xE1 envelope (see envelope.py), JPEG inside.
    data: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)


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
    # The page key, locked with the book key. Null until the page is first encrypted.
    page_key: Mapped[str | None] = mapped_column(Text)
    # Which page key encrypts this page's data (0 = not encrypted yet, from before Milestone 4).
    key_version: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    needs_rekey: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    # The whole page as one Yjs update (encrypted from Milestone 4). The server never decodes it.
    snapshot: Mapped[bytes | None] = mapped_column(LargeBinary)
    snapshot_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # The snapshot already contains every update up to and including this number.
    snapshot_seq: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Number of the newest live update. Each page counts its own updates 1, 2, 3, ...
    last_seq: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    book: Mapped[Book] = relationship(back_populates="pages")


class PageUpdate(Base):
    """One live edit (a Yjs update, encrypted from Milestone 4), waiting to be folded into a snapshot."""

    __tablename__ = "page_updates"

    page_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"), primary_key=True)
    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    author_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    data: Mapped[bytes] = mapped_column(LargeBinary)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Share(Base):
    """A friend's access to a whole book (page_id null) or to one page of it."""

    __tablename__ = "shares"
    __table_args__ = (
        # One row per friend per book and per page. (page_id null = the whole book; the
        # "only one whole-book share" rule is checked in code because NULLs never clash.)
        UniqueConstraint("book_id", "page_id", "user_id", name="uq_share_scope_user"),
        Index("ix_shares_user", "user_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    book_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("books.id", ondelete="CASCADE"), index=True)
    page_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"))
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    access: Mapped[str] = mapped_column(String(8), default="read")  # 'read' or 'write'
    # The book key (or page key), locked with this friend's public key.
    shared_key: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)

    book: Mapped[Book] = relationship(back_populates="shares")
    user: Mapped[User] = relationship()


class Invite(Base):
    """A link that turns into a Share when a friend opens it. Expires, and works once."""

    __tablename__ = "invites"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    token: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    book_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("books.id", ondelete="CASCADE"), index=True)
    page_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("pages.id", ondelete="CASCADE"))
    access: Mapped[str] = mapped_column(String(8), default="read")
    # The book or page key, encrypted with a secret that lives only in the link's #fragment.
    wrapped_key: Mapped[str | None] = mapped_column(Text)
    key_version: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    used_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class DeviceLink(Base):
    """Moves your private key to a new device. The server only ever holds ciphertext."""

    __tablename__ = "device_links"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    payload: Mapped[str | None] = mapped_column(Text)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)


class Passkey(Base):
    """A fingerprint / face / security key that can open a locked diary (WebAuthn)."""

    __tablename__ = "passkeys"

    id: Mapped[str] = mapped_column(String(255), primary_key=True)  # credential id, base64url
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    public_key: Mapped[bytes] = mapped_column(LargeBinary)
    sign_count: Mapped[int] = mapped_column(Integer, default=0)
    name: Mapped[str] = mapped_column(String(60), default="Passkey")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Sticker(Base):
    """A picture someone made into a sticker. Encrypted in their browser before upload.

    Each picture has its own random key. Where a sticker is placed, that key sits inside the
    page's (encrypted) Yjs document, so whoever can read the page can see the sticker. The
    uploader's "My stickers" tray keeps the key too, locked with a key derived from their
    private key (``locked_key``). The server never sees a picture or a usable key.
    """

    __tablename__ = "stickers"
    __table_args__ = (UniqueConstraint("owner_id", "digest", name="uq_sticker_owner_digest"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    # HMAC of the picture with the owner's own secret: spots the same picture added twice,
    # without telling the server anything about it (or letting two people's digests match).
    digest: Mapped[str] = mapped_column(String(64))
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    # The picture's key, locked for the owner's tray.
    locked_key: Mapped[str] = mapped_column(Text)
    # 0xE1 envelope (see envelope.py), WebP or PNG inside. Null until the upload finishes.
    data: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    size: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Shown in "My stickers". Removing it from the tray keeps the picture: pages may use it.
    in_tray: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


class Quote(Base):
    __tablename__ = "quotes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    text: Mapped[str] = mapped_column(Text)
    author: Mapped[str | None] = mapped_column(String(120))
    mood: Mapped[str] = mapped_column(String(32))
