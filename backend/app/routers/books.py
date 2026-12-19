import uuid

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..access import get_book
from ..db import get_db
from ..models import Book, Page, User
from ..schemas import BookIn, BookOut, BookPatch
from ..security import current_user

router = APIRouter(prefix="/books", tags=["books"])


def _out(book: Book, page_count: int) -> BookOut:
    out = BookOut.model_validate(book)
    out.page_count = page_count
    return out


def _page_count(db: Session, book_id: uuid.UUID) -> int:
    return db.scalar(select(func.count()).select_from(Page).where(Page.book_id == book_id)) or 0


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
    book = Book(owner_id=user.id, title=body.title, theme=body.theme)
    db.add(book)
    db.commit()
    return _out(book, 0)


@router.get("/{book_id}", response_model=BookOut)
def read_book(book_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> BookOut:
    book = get_book(db, book_id, user)
    return _out(book, _page_count(db, book.id))


@router.patch("/{book_id}", response_model=BookOut)
def update_book(
    book_id: uuid.UUID, body: BookPatch, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> BookOut:
    book = get_book(db, book_id, user, need="owner")
    for field, value in body.model_dump(exclude_unset=True, exclude_none=True).items():
        setattr(book, field, value)
    db.commit()
    return _out(book, _page_count(db, book.id))


@router.delete("/{book_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_book(book_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> Response:
    db.delete(get_book(db, book_id, user, need="owner"))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
