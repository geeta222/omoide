import base64
import binascii
import time
import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, undefer

from ..access import get_book, lock_applies, unlock_header
from ..config import get_settings
from ..db import get_db
from ..envelope import SEALED, BadEnvelope, check
from ..hub import Hub
from ..models import Book, BookCover, Invite, Page, PageUpdate, Share, User, utcnow
from ..schemas import (
    BookIn,
    BookKeyIn,
    BookOut,
    BookPatch,
    BookRekeyIn,
    LockIn,
    OwnCoverIn,
    OwnCoverKeyIn,
    OwnCoverOut,
    PageRekeyIn,
    UnlockIn,
    UnlockOut,
)
from ..security import UNLOCK_TOKEN_SECONDS, create_unlock_token, current_user, hash_password, verify_password

router = APIRouter(prefix="/books", tags=["books"])

# Slow down guessing: after MAX_TRIES wrong codes, wait COOLDOWN seconds.
# In-memory is fine for one server; Milestone 6 moves rate limits to Redis.
MAX_TRIES = 5
COOLDOWN = 60
_failures: dict[tuple[uuid.UUID, uuid.UUID], tuple[int, float]] = {}


def get_hub(request: Request) -> Hub:
    return request.app.state.hub


def book_out(db: Session, book: Book, user: User) -> BookOut:
    """The book as this user sees it: their role, their copy of the key, what they can count."""
    out = BookOut.model_validate(book)
    out.key_version = book.key_version
    cover = db.get(BookCover, book.id)
    if cover:
        out.own_cover = OwnCoverOut(
            id=cover.picture_id,
            key_version=cover.key_version,
            book_key=cover.book_key,
            owner_key=cover.owner_key if book.owner_id == user.id else None,
        )
    if book.owner_id == user.id:
        out.role = "owner"
        out.locked = lock_applies(book, user.id)
        out.my_key = book.owner_key
        out.needs_rekey = book.needs_rekey
        out.shared = db.scalar(select(Share.id).where(Share.book_id == book.id).limit(1)) is not None
        out.page_count = db.scalar(select(func.count()).select_from(Page).where(Page.book_id == book.id)) or 0
        return out

    shares = db.scalars(select(Share).where(Share.book_id == book.id, Share.user_id == user.id)).all()
    whole = next((s for s in shares if s.page_id is None), None)
    out.role = whole.access if whole else None  # type: ignore[assignment]
    out.locked = False
    out.owner_name = book.owner.display_name or "A friend"
    out.my_key = whole.shared_key if whole else None
    if whole:
        out.page_count = db.scalar(select(func.count()).select_from(Page).where(Page.book_id == book.id)) or 0
    else:
        out.page_count = len(shares)
    return out


def first_spread(book: Book) -> None:
    """A diary opens on two facing pages, so every new book starts with two."""
    today = utcnow().date()
    book.pages.extend([Page(position=1, entry_date=today), Page(position=2, entry_date=today)])


@router.get("", response_model=list[BookOut])
def list_books(user: User = Depends(current_user), db: Session = Depends(get_db)) -> list[BookOut]:
    """Your own diaries first, then the ones friends shared with you (a whole book or some pages)."""
    own = db.scalars(select(Book).where(Book.owner_id == user.id).order_by(Book.created_at)).all()
    shared_ids = select(Share.book_id).where(Share.user_id == user.id).distinct()
    shared = db.scalars(select(Book).where(Book.id.in_(shared_ids)).order_by(Book.created_at)).all()
    return [book_out(db, b, user) for b in [*own, *shared]]


@router.post("", response_model=BookOut, status_code=status.HTTP_201_CREATED)
def create_book(body: BookIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> BookOut:
    if body.cover == "own":
        raise HTTPException(status.HTTP_409_CONFLICT, "Add your own cover picture after making the diary")
    book = Book(owner_id=user.id, title=body.title.strip(), theme=body.theme, cover=body.cover)
    if body.code:
        book.lock_hash = hash_password(body.code)
    if body.owner_key:
        book.owner_key, book.key_version = body.owner_key, 1
    first_spread(book)
    db.add(book)
    db.commit()
    return book_out(db, book, user)


@router.get("/{book_id}", response_model=BookOut)
def read_book(book_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> BookOut:
    return book_out(db, get_book(db, book_id, user), user)


@router.patch("/{book_id}", response_model=BookOut)
def update_book(
    book_id: uuid.UUID, body: BookPatch, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> BookOut:
    """Rename a diary, or change its theme or cover. Works while locked: all show on the shelf anyway."""
    book = get_book(db, book_id, user, need="owner")
    if body.cover == "own" and db.get(BookCover, book.id) is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Add your own cover picture first")
    for field, value in body.model_dump(exclude_unset=True, exclude_none=True).items():
        setattr(book, field, value.strip() if isinstance(value, str) and field == "title" else value)
    db.commit()
    return book_out(db, book, user)


@router.delete("/{book_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_book(
    book_id: uuid.UUID,
    background: BackgroundTasks,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
    hub: Hub = Depends(get_hub),
) -> Response:
    # Deleting destroys the writing inside, so a locked diary needs its code first.
    book = get_book(db, book_id, user, need="owner", unlock=unlock, content=True)
    page_ids = [p.id for p in book.pages]
    db.delete(book)
    db.commit()
    background.add_task(hub.pages_gone, page_ids)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- the owner's own cover picture ----------


@router.put("/{book_id}/own-cover", response_model=BookOut)
def set_own_cover(
    book_id: uuid.UUID, body: OwnCoverIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> BookOut:
    """Store a picture (sealed in the owner's browser) and use it as the cover."""
    book = get_book(db, book_id, user, need="owner")
    if body.key_version != book.key_version:
        raise HTTPException(status.HTTP_409_CONFLICT, "The book key changed meanwhile. Reload and try again.")
    data = decode_b64(body.data)
    if len(data) > get_settings().max_sticker_bytes:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "That picture is too large")
    if len(data) < 1 + 4 + 12 + 16 or data[0] != SEALED:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Cover pictures must be encrypted")
    cover = db.get(BookCover, book.id)
    if cover is None:
        cover = BookCover(book_id=book.id)
        db.add(cover)
    cover.picture_id = uuid.uuid4()
    cover.owner_key, cover.book_key, cover.key_version = body.owner_key, body.book_key, body.key_version
    cover.data = data
    book.cover = "own"
    db.commit()
    return book_out(db, book, user)


@router.put("/{book_id}/own-cover/key", response_model=BookOut)
def relock_own_cover(
    book_id: uuid.UUID, body: OwnCoverKeyIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> BookOut:
    """After the book key changed: the same picture key, locked with the new one."""
    book = get_book(db, book_id, user, need="owner")
    cover = db.get(BookCover, book.id)
    if cover is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    if body.key_version != book.key_version:
        raise HTTPException(status.HTTP_409_CONFLICT, "The book key changed meanwhile. Reload and try again.")
    cover.book_key, cover.key_version = body.book_key, body.key_version
    db.commit()
    return book_out(db, book, user)


@router.get("/{book_id}/own-cover/{picture_id}")
def read_own_cover(
    book_id: uuid.UUID, picture_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> Response:
    """Works while locked, like the title: covers show on the shelf anyway."""
    get_book(db, book_id, user)
    cover = db.scalar(
        select(BookCover)
        .options(undefer(BookCover.data))
        .where(BookCover.book_id == book_id, BookCover.picture_id == picture_id)
    )
    if cover is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    return Response(
        content=cover.data,
        media_type="application/octet-stream",
        headers={"Cache-Control": "private, max-age=31536000, immutable"},
    )


@router.delete("/{book_id}/own-cover", response_model=BookOut)
def remove_own_cover(
    book_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> BookOut:
    book = get_book(db, book_id, user, need="owner")
    cover = db.get(BookCover, book.id)
    if cover is not None:
        db.delete(cover)
    if book.cover == "own":
        book.cover = "theme"
    db.commit()
    return book_out(db, book, user)


# ---------- lock code ----------


@router.put("/{book_id}/lock", response_model=BookOut)
def set_lock(
    book_id: uuid.UUID, body: LockIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> BookOut:
    """Set a code, change it, or remove it (code = null).

    Changing or removing needs the current code, or the account password if it was forgotten.
    """
    book = get_book(db, book_id, user, need="owner")
    if book.lock_hash:
        code_ok = bool(body.current_code) and verify_password(body.current_code, book.lock_hash)
        password_ok = bool(body.password) and verify_password(body.password, user.password_hash)
        if not (code_ok or password_ok):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "The current code (or password) is wrong")
    book.lock_hash = hash_password(body.code) if body.code else None
    db.commit()
    return book_out(db, book, user)


@router.post("/{book_id}/unlock", response_model=UnlockOut)
def unlock(
    book_id: uuid.UUID, body: UnlockIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> UnlockOut:
    book = get_book(db, book_id, user)
    if not lock_applies(book, user.id):
        return UnlockOut(unlock_token=create_unlock_token(user.id, book.id), expires_in=UNLOCK_TOKEN_SECONDS)

    key = (user.id, book.id)
    fails, until = _failures.get(key, (0, 0.0))
    now = time.monotonic()
    if until > now:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, f"Too many tries. Wait {int(until - now) + 1} seconds.")

    if not verify_password(body.code, book.lock_hash or ""):
        fails += 1
        _failures[key] = (0, now + COOLDOWN) if fails >= MAX_TRIES else (fails, 0.0)
        raise HTTPException(status.HTTP_403_FORBIDDEN, "That code isn't right")

    _failures.pop(key, None)
    return UnlockOut(unlock_token=create_unlock_token(user.id, book.id), expires_in=UNLOCK_TOKEN_SECONDS)


# ---------- Milestone 4: keys (all made and read only by browsers) ----------


def decode_b64(value: str) -> bytes:
    try:
        return base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Not valid base64") from exc


@router.put("/{book_id}/key", response_model=BookOut)
def set_first_book_key(
    book_id: uuid.UUID, body: BookKeyIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> BookOut:
    """The owner's browser made this book's first key (books from before Milestone 4)."""
    book = get_book(db, book_id, user, need="owner")
    if book.key_version != 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "This book already has a key")
    book.owner_key, book.key_version = body.owner_key, 1
    db.commit()
    return book_out(db, book, user)


def apply_page_rekey(db: Session, page: Page, body: PageRekeyIn) -> None:
    """Swap in a page's new key and its re-encrypted snapshot, all or nothing.

    Refused (409) if anything was written since the browser read the page, so no update
    locked with the old key is ever left behind: the browser just reads again and retries.
    """
    if body.key_version != page.key_version + 1:
        raise HTTPException(status.HTTP_409_CONFLICT, "The page key changed meanwhile. Reload and try again.")
    if body.covers_seq != page.last_seq:
        raise HTTPException(status.HTTP_409_CONFLICT, "Someone wrote on the page meanwhile. Try again.")
    snapshot = decode_b64(body.snapshot)
    try:
        check(snapshot, body.key_version)
    except BadEnvelope as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Snapshot isn't locked with the new key") from exc
    page_shares = {s.id: s for s in db.scalars(select(Share).where(Share.page_id == page.id))}
    if set(body.shares) != set(page_shares):
        raise HTTPException(status.HTTP_409_CONFLICT, "The people this page is shared with changed. Try again.")
    for share_id, key in body.shares.items():
        page_shares[share_id].shared_key = key
    now = utcnow()
    page.page_key, page.key_version, page.needs_rekey = body.page_key, body.key_version, False
    page.snapshot, page.snapshot_seq, page.snapshot_at, page.updated_at = snapshot, body.covers_seq, now, now
    db.execute(delete(PageUpdate).where(PageUpdate.page_id == page.id))
    # Unused invites hold the old key: they can't work any more.
    db.execute(delete(Invite).where(Invite.page_id == page.id, Invite.used_by.is_(None)))


@router.post("/{book_id}/rekey", response_model=BookOut)
def rekey_book(
    book_id: uuid.UUID,
    body: BookRekeyIn,
    background: BackgroundTasks,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
    hub: Hub = Depends(get_hub),
) -> BookOut:
    """New book key and new page keys for every page, after a whole-book share was removed.

    The friend who left knew the old keys, so every page is re-encrypted with a fresh one.
    """
    book = get_book(db, book_id, user, need="owner", unlock=unlock, content=True)
    if body.key_version != book.key_version + 1:
        raise HTTPException(status.HTTP_409_CONFLICT, "The book key changed meanwhile. Reload and try again.")
    whole = {s.id: s for s in db.scalars(select(Share).where(Share.book_id == book.id, Share.page_id.is_(None)))}
    if set(body.shares) != set(whole):
        raise HTTPException(status.HTTP_409_CONFLICT, "The people this book is shared with changed. Try again.")
    pages = {p.id: p for p in book.pages}
    if set(body.pages) != set(pages):
        raise HTTPException(status.HTTP_409_CONFLICT, "Pages were added or removed meanwhile. Try again.")

    for page_id, page_body in body.pages.items():
        apply_page_rekey(db, pages[page_id], page_body)
    for share_id, key in body.shares.items():
        whole[share_id].shared_key = key
    book.owner_key, book.key_version, book.needs_rekey = body.owner_key, body.key_version, False
    db.execute(delete(Invite).where(Invite.book_id == book.id, Invite.used_by.is_(None)))
    db.commit()

    for page_id, page_body in body.pages.items():
        background.add_task(hub.to_room, page_id, {"type": "rekey", "key_version": page_body.key_version})
    return book_out(db, book, user)
