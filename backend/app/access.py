"""Who may do what with a book or page.

Same idea as ``private.book_role`` / ``private.page_role`` in schema.sql: return the
caller's role ('owner', 'write', 'read') or None. Every route and the live relay ask here,
so sharing rules live in exactly one place.

- A whole-book share gives its access to every page, including pages added later.
- A page share gives access to that page only. Its book shows on the friend's shelf (title
  and cover), but the friend sees only the shared pages. Other pages "don't exist": 404.
- Strangers always get 404, never 403, so nobody can tell a private book exists.

A diary can also have a lock code. The lock is the owner's own privacy screen: their pages
need a valid unlock token in the ``X-Book-Unlock`` header. Friends the owner shared with are
not asked for it (they don't know the code, and the owner chose to share).
"""

import uuid
from typing import Literal

from fastapi import Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Book, Page, Share, User
from .security import unlock_token_valid

Role = Literal["owner", "write", "read"]
_RANK = {"read": 1, "write": 2, "owner": 3}


def unlock_header(x_book_unlock: str | None = Header(default=None)) -> str | None:
    return x_book_unlock


def best(*roles: str | None) -> Role | None:
    found = [r for r in roles if r]
    return max(found, key=_RANK.__getitem__) if found else None  # type: ignore[return-value]


def at_least(role: str | None, need: Role) -> bool:
    return role is not None and _RANK[role] >= _RANK[need]


def book_role(db: Session, book: Book, user_id: uuid.UUID) -> Role | None:
    """Role on the whole book: owner, or a whole-book share. Page shares don't count here."""
    if book.owner_id == user_id:
        return "owner"
    return db.scalar(
        select(Share.access).where(Share.book_id == book.id, Share.page_id.is_(None), Share.user_id == user_id)
    )


def page_role(db: Session, page: Page, user_id: uuid.UUID) -> Role | None:
    if page.book.owner_id == user_id:
        return "owner"
    rows = db.scalars(
        select(Share.access).where(
            Share.book_id == page.book_id,
            Share.user_id == user_id,
            (Share.page_id.is_(None)) | (Share.page_id == page.id),
        )
    ).all()
    return best(*rows)


def can_see_book(db: Session, book: Book, user_id: uuid.UUID) -> bool:
    """On the shelf: owner, a whole-book share, or at least one shared page."""
    if book.owner_id == user_id:
        return True
    return db.scalar(select(Share.id).where(Share.book_id == book.id, Share.user_id == user_id).limit(1)) is not None


def shared_page_ids(db: Session, book_id: uuid.UUID, user_id: uuid.UUID) -> set[uuid.UUID]:
    return set(
        db.scalars(
            select(Share.page_id).where(Share.book_id == book_id, Share.user_id == user_id, Share.page_id.is_not(None))
        )
    )


def _not_found() -> HTTPException:
    # Unknown and forbidden look the same (404), so nobody can tell a private book exists.
    return HTTPException(status.HTTP_404_NOT_FOUND, "Not found")


def lock_applies(book: Book, user_id: uuid.UUID) -> bool:
    return bool(book.lock_hash) and book.owner_id == user_id


def require_unlocked(book: Book, user: User, unlock: str | None) -> None:
    if lock_applies(book, user.id) and not (unlock and unlock_token_valid(unlock, user.id, book.id)):
        raise HTTPException(status.HTTP_423_LOCKED, "This diary is locked")


def get_book(
    db: Session,
    book_id: uuid.UUID,
    user: User,
    need: Role | None = None,
    *,
    unlock: str | None = None,
    content: bool = False,
) -> Book:
    """``need=None``: anyone who can see the book on their shelf (incl. page-only shares).
    ``content=True`` for anything that reads or changes what's inside the diary."""
    book = db.get(Book, book_id)
    if book is None:
        raise _not_found()
    if need is None:
        if not can_see_book(db, book, user.id):
            raise _not_found()
    else:
        role = book_role(db, book, user.id)
        if not at_least(role, need):
            # A friend who can see the book (page share) but lacks this right gets 403;
            # a stranger still gets 404.
            if can_see_book(db, book, user.id):
                raise HTTPException(status.HTTP_403_FORBIDDEN, "You don't have access to do that")
            raise _not_found()
    if content:
        require_unlocked(book, user, unlock)
    return book


def get_page(db: Session, page_id: uuid.UUID, user: User, need: Role = "read", *, unlock: str | None = None) -> Page:
    page = db.get(Page, page_id)
    if page is None:
        raise _not_found()
    role = page_role(db, page, user.id)
    if role is None:
        raise _not_found()
    if not at_least(role, need):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only read this page")
    require_unlocked(page.book, user, unlock)
    return page
