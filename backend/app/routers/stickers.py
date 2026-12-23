"""Stickers: pictures encrypted in the browser, stored here as opaque bytes.

Adding one takes two steps, like an upload to object storage with a presigned URL:
  1. POST /stickers           describe it (size, digest, locked key); get an id back
  2. PUT  /stickers/{id}/image send the encrypted bytes (skipped if this picture is already here)

The server can't look inside, so the checks that need the picture (is it really an image,
strip location data, shrink it, convert to WebP) happen in the browser before encryption.
Here we check what we can: who you are, the size, how many you keep, and the envelope header.
"""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, undefer

from ..config import get_settings
from ..db import get_db
from ..envelope import SEALED
from ..models import Sticker, User
from ..schemas import StickerIn, StickerOut
from ..security import current_user
from .pages import read_body

router = APIRouter(prefix="/stickers", tags=["stickers"])

# 0xE1 + version (4 bytes) + iv (12 bytes) + at least the 16-byte AES-GCM tag.
_MIN_SEALED = 1 + 4 + 12 + 16


def sticker_out(s: Sticker) -> StickerOut:
    return StickerOut(
        id=s.id,
        digest=s.digest,
        width=s.width,
        height=s.height,
        locked_key=s.locked_key,
        size=s.size,
        created_at=s.created_at,
        uploaded=s.size > 0,
    )


def own_sticker(db: Session, sticker_id: uuid.UUID, user: User) -> Sticker:
    s = db.get(Sticker, sticker_id)
    if s is None or s.owner_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Sticker not found")
    return s


@router.get("", response_model=list[StickerOut])
def my_stickers(user: User = Depends(current_user), db: Session = Depends(get_db)) -> list[StickerOut]:
    """Your "My stickers" tray, newest first."""
    rows = db.scalars(
        select(Sticker)
        .where(Sticker.owner_id == user.id, Sticker.in_tray.is_(True), Sticker.size > 0)
        .order_by(Sticker.created_at.desc())
    )
    return [sticker_out(s) for s in rows]


@router.post("", response_model=StickerOut)
def add_sticker(
    body: StickerIn, response: Response, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> StickerOut:
    """Start adding a sticker. The same picture again (same digest) reuses the one already stored."""
    existing = db.scalar(select(Sticker).where(Sticker.owner_id == user.id, Sticker.digest == body.digest))
    if existing is not None:
        existing.in_tray = True
        if existing.size == 0:  # an earlier upload never finished: start it again
            existing.width, existing.height, existing.locked_key = body.width, body.height, body.locked_key
        db.commit()
        return sticker_out(existing)

    count = db.scalar(select(func.count()).select_from(Sticker).where(Sticker.owner_id == user.id)) or 0
    if count >= get_settings().max_stickers:
        raise HTTPException(status.HTTP_409_CONFLICT, "You have too many stickers. Remove some first.")
    s = Sticker(owner_id=user.id, **body.model_dump())
    db.add(s)
    db.commit()
    response.status_code = status.HTTP_201_CREATED
    return sticker_out(s)


@router.put("/{sticker_id}/image", response_model=StickerOut)
async def upload_image(
    sticker_id: uuid.UUID, request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> StickerOut:
    s = own_sticker(db, sticker_id, user)
    body = await read_body(request, get_settings().max_sticker_bytes, "Sticker")
    if len(body) < _MIN_SEALED or body[0] != SEALED:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Stickers must be encrypted")
    if s.size > 0:
        # Pictures never change once stored: pages point at them.
        raise HTTPException(status.HTTP_409_CONFLICT, "This sticker is already uploaded")
    s.data = body
    s.size = len(body)
    db.commit()
    return sticker_out(s)


@router.get("/{sticker_id}/image")
def read_image(sticker_id: uuid.UUID, _user: User = Depends(current_user), db: Session = Depends(get_db)) -> Response:
    """Any signed-in person with the id may fetch it. Why that's safe: see decisions.md."""
    s = db.scalar(select(Sticker).options(undefer(Sticker.data)).where(Sticker.id == sticker_id))
    if s is None or not s.data:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Sticker not found")
    return Response(
        content=s.data,
        media_type="application/octet-stream",
        headers={"Cache-Control": "private, max-age=31536000, immutable"},
    )


@router.delete("/{sticker_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_from_tray(sticker_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> None:
    """Take a sticker out of "My stickers". Pages that use it keep showing it."""
    s = own_sticker(db, sticker_id, user)
    s.in_tray = False
    db.commit()
