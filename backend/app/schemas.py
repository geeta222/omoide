import uuid
from datetime import date, datetime, time
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

ThemeId = Literal["sakura", "autumn"]
FontId = Literal["caveat", "dancing-script", "homemade-apple", "indie-flower"]
InkColor = Literal["black", "blue", "brown", "pink"]
PaperStyle = Literal["lined", "plain", "dotted"]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------- auth ----------
class SignupIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    display_name: str | None = Field(default=None, max_length=80)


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


class SettingsPatch(BaseModel):
    timezone: str | None = Field(default=None, max_length=64)
    reminder_time: time | None = None
    night_mode: bool | None = None
    calm_mode: bool | None = None


class MeOut(ORM):
    id: uuid.UUID
    email: str
    display_name: str | None
    settings: SettingsOut


# ---------- books ----------
class BookIn(BaseModel):
    title: str = Field(default="My Diary", min_length=1, max_length=120)
    theme: ThemeId = "sakura"
    code: str | None = Field(default=None, min_length=4, max_length=12)


class BookPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    theme: ThemeId | None = None


class BookOut(ORM):
    id: uuid.UUID
    title: str
    theme: str
    created_at: datetime
    page_count: int = 0
    locked: bool = False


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


# ---------- quotes ----------
class QuoteOut(ORM):
    id: int
    text: str
    author: str | None
    mood: str
