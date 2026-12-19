"""Who may do what with a book or page.

Same idea as ``private.book_role`` / ``private.page_role`` in schema.sql: return the
caller's role ('owner', 'write', 'read') or None. In Milestone 1 only owners exist;
Milestone 3 adds the ``shares`` lookup here and every route picks it up for free.
"""

import uuid
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from .models import Book, Page, User

Role = Literal["owner", "write", "read"]
_RANK = {"read": 1, "write": 2, "owner": 3}


def book_role(book: Book, user: User) -> Role | None:
    if book.owner_id == user.id:
        return "owner"
    return None  # Milestone 3: look up shares


def page_role(page: Page, user: User) -> Role | None:
    return book_role(page.book, user)  # Milestone 3: page-level shares too


def _check(role: Role | None, need: Role) -> None:
    # Unknown and forbidden look the same (404), so nobody can tell a private book exists.
    if role is None or _RANK[role] < _RANK[need]:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")


def get_book(db: Session, book_id: uuid.UUID, user: User, need: Role = "read") -> Book:
    book = db.get(Book, book_id)
    if book is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    _check(book_role(book, user), need)
    return book


def get_page(db: Session, page_id: uuid.UUID, user: User, need: Role = "read") -> Page:
    page = db.get(Page, page_id)
    if page is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    _check(page_role(page, user), need)
    return page
