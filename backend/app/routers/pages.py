import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..access import get_book, get_page
from ..config import get_settings
from ..db import get_db
from ..models import Page, User, utcnow
from ..schemas import PageIn, PageOut, PagePatch
from ..security import current_user

router = APIRouter(tags=["pages"])

YJS_MEDIA_TYPE = "application/octet-stream"


@router.get("/books/{book_id}/pages", response_model=list[PageOut])
def list_pages(book_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> list[Page]:
    book = get_book(db, book_id, user)
    return list(db.scalars(select(Page).where(Page.book_id == book.id).order_by(Page.position)))


@router.post("/books/{book_id}/pages", response_model=PageOut, status_code=status.HTTP_201_CREATED)
def add_page(
    book_id: uuid.UUID,
    body: PageIn | None = None,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> Page:
    book = get_book(db, book_id, user, need="write")
    last = db.scalar(select(func.max(Page.position)).where(Page.book_id == book.id))
    page = Page(book_id=book.id, position=(last or 0) + 1)
    if body:
        for field, value in body.model_dump(exclude_none=True).items():
            setattr(page, field, value)
    db.add(page)
    db.commit()
    return page


@router.patch("/pages/{page_id}", response_model=PageOut)
def update_page(
    page_id: uuid.UUID, body: PagePatch, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> Page:
    page = get_page(db, page_id, user, need="write")
    for field, value in body.model_dump(exclude_none=True).items():
        setattr(page, field, value)
    page.updated_at = utcnow()
    db.commit()
    return page


@router.delete("/pages/{page_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_page(page_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> Response:
    db.delete(get_page(db, page_id, user, need="owner"))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---- Yjs snapshot: opaque bytes. The server stores them and never looks inside. ----


@router.get("/pages/{page_id}/snapshot")
def read_snapshot(page_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> Response:
    page = get_page(db, page_id, user)
    if not page.snapshot:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    return Response(content=page.snapshot, media_type=YJS_MEDIA_TYPE)


@router.put("/pages/{page_id}/snapshot", response_model=PageOut)
async def write_snapshot(
    page_id: uuid.UUID, request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> Page:
    page = get_page(db, page_id, user, need="write")
    limit = get_settings().max_snapshot_bytes

    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "Page is too large")

    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > limit:
            raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "Page is too large")
    if not body:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Empty snapshot")

    now = utcnow()
    page.snapshot = bytes(body)
    page.snapshot_at = now
    page.updated_at = now
    db.commit()
    return page
