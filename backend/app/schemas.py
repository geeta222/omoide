import uuid
from datetime import date, datetime, time
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

ThemeId = Literal["sakura", "autumn"]
FontId = Literal["caveat", "dancing-script", "homemade-apple", "indie-flower", "times", "newsreader"]
InkColor = Literal["black", "blue", "brown", "pink"]
PaperStyle = Literal["lined", "plain", "dotted", "grid", "handmade", "kraft", "sakura-frame", "scrapbook"]
# The diary cover. "theme" = drawn in the diary theme's colours; the rest are pictures or fabrics.
CoverId = Literal[
    "theme",
    "kitty-stripes",
    "kitty-wine",
    "starry-night",
    "cherry-pixel",
    "pink-tiles",
    "clover",
    "meadow",
    "ocean",
    "denim",
    "gingham",
    "own",  # the owner's picture (see OwnCoverIn)
]
# What's behind the book while you write. "theme" = the theme's colours; "own" = a picture kept
# only on that device (the server never sees it).
BackdropId = Literal[
    "theme",
    "starry-night",
    "cherry-pixel",
    "scrapbook-desk",
    "ocean",
    "sketch-stars",
    "sunshine",
    "clover-picnic",
    "meadow",
    "pink-tiles",
    "clips-and-stars",
    "own",
]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------- auth ----------
class KeysIn(BaseModel):
    """Made in the browser (Milestone 4). The server can't read any of it."""

    public_key: str = Field(min_length=100, max_length=2000)  # RSA-OAEP SPKI, base64
    key_backup: str = Field(min_length=100, max_length=8000)  # private key locked with the recovery key
    recovery_proof: str = Field(pattern=r"^[0-9a-f]{64}$")  # derived from the recovery key, hex


class SignupIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    display_name: str | None = Field(default=None, max_length=80)
    keys: KeysIn | None = None


class RecoverIn(BaseModel):
    """Forgot your password: the recovery key proves it's you."""

    email: EmailStr
    recovery_proof: str = Field(pattern=r"^[0-9a-f]{64}$")
    new_password: str = Field(min_length=8, max_length=128)


class KeysOut(BaseModel):
    public_key: str | None
    key_backup: str | None


class NewRecoveryIn(BaseModel):
    key_backup: str = Field(min_length=100, max_length=8000)
    recovery_proof: str = Field(pattern=r"^[0-9a-f]{64}$")
    password: str = Field(max_length=128)


class DeviceLinkOut(BaseModel):
    id: uuid.UUID
    expires_at: datetime
    payload: str | None = None


class DeviceLinkIn(BaseModel):
    payload: str = Field(min_length=10, max_length=8000)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(max_length=128)


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"


# ---------- user + settings ----------
class SettingsOut(ORM):
    timezone: str
    reminder_time: time | None
    night_mode: bool
    calm_mode: bool
    backdrop: str = "theme"
    backdrop_soften: int = 25


class SettingsPatch(BaseModel):
    timezone: str | None = Field(default=None, max_length=64)
    reminder_time: time | None = None
    night_mode: bool | None = None
    calm_mode: bool | None = None
    backdrop: BackdropId | None = None
    # How much the background picture is softened (blur + veil) so the page stands out, 0 to 80.
    backdrop_soften: int | None = Field(default=None, ge=0, le=80)


class MeOut(ORM):
    id: uuid.UUID
    email: str
    display_name: str | None
    settings: SettingsOut
    has_keys: bool = False


# ---------- books ----------
class BookIn(BaseModel):
    title: str = Field(default="My Diary", min_length=1, max_length=120)
    theme: ThemeId = "sakura"
    cover: CoverId = "theme"
    code: str | None = Field(default=None, min_length=4, max_length=12)
    owner_key: str | None = Field(default=None, max_length=2000)  # Milestone 4: the new book key, locked


class BookPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    theme: ThemeId | None = None
    cover: CoverId | None = None


Access = Literal["read", "write"]
Role = Literal["owner", "write", "read"]


class OwnCoverKeyIn(BaseModel):
    """The cover picture's key, locked with the current book key."""

    key_version: int = Field(ge=1)
    book_key: str = Field(min_length=1, max_length=2000)


class OwnCoverIn(OwnCoverKeyIn):
    owner_key: str = Field(min_length=1, max_length=2000)  # the same key, locked for the owner
    data: str = Field(max_length=3_000_000)  # base64 of the sealed picture


class OwnCoverOut(BaseModel):
    id: uuid.UUID
    key_version: int
    book_key: str
    owner_key: str | None = None  # (owner)


class BookOut(ORM):
    id: uuid.UUID
    title: str
    theme: str
    cover: str = "theme"
    created_at: datetime
    page_count: int = 0
    # The lock code applies to you (only owners are asked for it).
    locked: bool = False
    # Your role on the whole book. Null when only some pages are shared with you.
    role: Role | None = "owner"
    owner_name: str | None = None
    # Owner: someone else can see this book or a page of it.
    shared: bool = False
    # Milestone 4: the book key, locked for you (owner_key or your share's shared_key).
    key_version: int = 0
    my_key: str | None = None
    needs_rekey: bool = False
    # The owner's own cover picture, if there is one (it may not be the cover in use).
    own_cover: OwnCoverOut | None = None


class LockIn(BaseModel):
    """Set, change or remove (code=None) a diary's lock code."""

    code: str | None = Field(default=None, min_length=4, max_length=12)
    current_code: str | None = Field(default=None, max_length=12)
    # Forgot the code? Your account password works instead.
    password: str | None = Field(default=None, max_length=128)


class UnlockIn(BaseModel):
    code: str = Field(max_length=12)


class UnlockOut(BaseModel):
    unlock_token: str
    expires_in: int


# ---------- pages ----------
class PageIn(BaseModel):
    font: FontId | None = None
    ink_color: InkColor | None = None
    paper_style: PaperStyle | None = None
    entry_date: date | None = None


class PagePatch(PageIn):
    pass


class AddPagesIn(PageIn):
    # Milestone 4: one new page key per page (locked with the book key), so pages start encrypted.
    page_keys: list[str] | None = Field(default=None, max_length=2)


class PageOut(ORM):
    id: uuid.UUID
    book_id: uuid.UUID
    position: int
    entry_date: date
    font: str
    ink_color: str
    paper_style: str
    created_at: datetime
    updated_at: datetime
    snapshot_at: datetime | None
    snapshot_seq: int = 0
    last_seq: int = 0
    role: Role = "owner"
    # Milestone 4: page key locked with the book key, and (page shares) locked for you.
    key_version: int = 0
    page_key: str | None = None
    my_key: str | None = None
    needs_rekey: bool = False


class PageRekeyIn(BaseModel):
    """A new page key: the page re-encrypted from scratch by the owner's browser."""

    key_version: int = Field(ge=1)
    page_key: str = Field(max_length=2000)
    snapshot: str = Field(max_length=8_000_000)  # base64 of the sealed snapshot
    covers_seq: int = Field(ge=0)
    # Page shares of this page: the new page key locked for each friend.
    shares: dict[uuid.UUID, str | None] = Field(default_factory=dict)


class BookRekeyIn(BaseModel):
    """A new book key (and new page keys for every page) after a friend lost access."""

    key_version: int = Field(ge=1)
    owner_key: str = Field(max_length=2000)
    # Whole-book shares (None: that friend has no keys yet).
    shares: dict[uuid.UUID, str | None] = Field(default_factory=dict)
    pages: dict[uuid.UUID, PageRekeyIn] = Field(default_factory=dict)


class BookKeyIn(BaseModel):
    """The owner's browser made the first book key."""

    owner_key: str = Field(max_length=2000)


# ---------- sharing ----------
class PersonOut(ORM):
    id: uuid.UUID
    display_name: str | None
    email: str
    public_key: str | None


class ShareOut(ORM):
    id: uuid.UUID
    book_id: uuid.UUID
    page_id: uuid.UUID | None
    page_number: int | None = None
    access: Access
    has_key: bool = False
    created_at: datetime
    user: PersonOut


class SharePatch(BaseModel):
    access: Access


class InviteIn(BaseModel):
    access: Access = "read"
    page_id: uuid.UUID | None = None  # null = the whole book
    expires_hours: int = Field(default=72, ge=1, le=24 * 14)
    wrapped_key: str | None = Field(default=None, max_length=2000)
    key_version: int = 0


class InviteOut(ORM):
    id: uuid.UUID
    token: str
    book_id: uuid.UUID
    page_id: uuid.UUID | None
    page_number: int | None = None
    access: Access
    expires_at: datetime
    created_at: datetime


class InvitePreview(BaseModel):
    status: Literal["ok", "expired", "used", "own"]
    book_id: uuid.UUID
    page_id: uuid.UUID | None
    page_number: int | None
    book_title: str
    theme: str
    cover: str = "theme"
    owner_name: str | None
    access: Access
    expires_at: datetime
    wrapped_key: str | None = None
    key_version: int = 0


class AcceptIn(BaseModel):
    shared_key: str | None = Field(default=None, max_length=2000)


class AcceptOut(BaseModel):
    book_id: uuid.UUID
    page_id: uuid.UUID | None


# ---------- stickers ----------
class StickerIn(BaseModel):
    digest: str = Field(pattern=r"^[0-9a-f]{64}$")
    width: int = Field(ge=1, le=4096)
    height: int = Field(ge=1, le=4096)
    locked_key: str = Field(min_length=16, max_length=200)


class StickerOut(ORM):
    id: uuid.UUID
    digest: str
    width: int
    height: int
    locked_key: str
    size: int
    created_at: datetime
    # False: send the picture with PUT /stickers/{id}/image before using it.
    uploaded: bool


# ---------- quotes ----------
class QuoteOut(ORM):
    id: int
    text: str
    author: str | None
    mood: str
