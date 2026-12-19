import time
import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..access import get_book, unlock_header
from ..db import get_db
from ..models import Book, Page, User, utcnow
from ..schemas import BookIn, BookOut, BookPatch, LockIn, UnlockIn, UnlockOut
from ..security import UNLOCK_TOKEN_SECONDS, create_unlock_token, current_user, hash_password, verify_password

router = APIRouter(prefix="/books", tags=["books"])

# Slow down guessing: after MAX_TRIES wrong codes, wait COOLDOWN seconds.
# In-memory is fine for one server; Milestone 6 moves rate limits to Redis.
MAX_TRIES = 5
COOLDOWN = 60
_failures: dict[tuple[uuid.UUID, uuid.UUID], tuple[int, float]] = {}


def _out(book: Book, page_count: int) -> BookOut:
    out = BookOut.model_validate(book)
    out.page_count = page_count
    out.locked = bool(book.lock_hash)
    return out


def _page_count(db: Session, book_id: uuid.UUID) -> int:
    return db.scalar(select(func.count()).select_from(Page).where(Page.book_id == book_id)) or 0


def first_spread(book: Book) -> None:
    """A diary opens on two facing pages, so every new book starts with two."""
    today = utcnow().date()
    book.pages.extend([Page(position=1, entry_date=today), Page(position=2, entry_date=today)])


@router.get("", response_model=list[BookOut])
def list_books(user: User = Depends(current_user), db: Session = Depends(get_db)) -> list[BookOut]:
    # Milestone 3: also include books shared with this user.
    rows = db.execute(
        select(Book, func.count(Page.id))
        .outerjoin(Page, Page.book_id == Book.id)
        .where(Book.owner_id == user.id)
        .group_by(Book.id)
        .order_by(Book.created_at)
    ).all()
    return [_out(book, count) for book, count in rows]


@router.post("", response_model=BookOut, status_code=status.HTTP_201_CREATED)
def create_book(body: BookIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> BookOut:
    book = Book(owner_id=user.id, title=body.title.strip(), theme=body.theme)
    if body.code:
        book.lock_hash = hash_password(body.code)
    first_spread(book)
    db.add(book)
    db.commit()
    return _out(book, 2)


@router.get("/{book_id}", response_model=BookOut)
def read_book(book_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> BookOut:
    book = get_book(db, book_id, user)
    return _out(book, _page_count(db, book.id))


@router.patch("/{book_id}", response_model=BookOut)
def update_book(
    book_id: uuid.UUID, body: BookPatch, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> BookOut:
    """Rename a diary or change its theme. Works while locked: both show on the shelf anyway."""
    book = get_book(db, book_id, user, need="owner")
    for field, value in body.model_dump(exclude_unset=True, exclude_none=True).items():
        setattr(book, field, value.strip() if isinstance(value, str) and field == "title" else value)
    db.commit()
    return _out(book, _page_count(db, book.id))


@router.delete("/{book_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_book(
    book_id: uuid.UUID,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
) -> Response:
    # Deleting destroys the writing inside, so a locked diary needs its code first.
    db.delete(get_book(db, book_id, user, need="owner", unlock=unlock, content=True))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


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
    return _out(book, _page_count(db, book.id))


@router.post("/{book_id}/unlock", response_model=UnlockOut)
def unlock(
    book_id: uuid.UUID, body: UnlockIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> UnlockOut:
    book = get_book(db, book_id, user)
    if not book.lock_hash:
        return UnlockOut(unlock_token=create_unlock_token(user.id, book.id), expires_in=UNLOCK_TOKEN_SECONDS)

    key = (user.id, book.id)
    fails, until = _failures.get(key, (0, 0.0))
    now = time.monotonic()
    if until > now:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, f"Too many tries. Wait {int(until - now) + 1} seconds.")

    if not verify_password(body.code, book.lock_hash):
        fails += 1
        _failures[key] = (0, now + COOLDOWN) if fails >= MAX_TRIES else (fails, 0.0)
        raise HTTPException(status.HTTP_403_FORBIDDEN, "That code isn't right")

    _failures.pop(key, None)
    return UnlockOut(unlock_token=create_unlock_token(user.id, book.id), expires_in=UNLOCK_TOKEN_SECONDS)
