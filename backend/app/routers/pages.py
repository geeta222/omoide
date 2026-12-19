import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..access import get_book, get_page, unlock_header
from ..config import get_settings
from ..db import get_db
from ..models import Page, User, utcnow
from ..schemas import PageIn, PageOut, PagePatch
from ..security import current_user

router = APIRouter(tags=["pages"])

YJS_MEDIA_TYPE = "application/octet-stream"


@router.get("/books/{book_id}/pages", response_model=list[PageOut])
def list_pages(
    book_id: uuid.UUID,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
) -> list[Page]:
    book = get_book(db, book_id, user, unlock=unlock, content=True)
    return list(db.scalars(select(Page).where(Page.book_id == book.id).order_by(Page.position)))


@router.post("/books/{book_id}/pages", response_model=list[PageOut], status_code=status.HTTP_201_CREATED)
def add_pages(
    book_id: uuid.UUID,
    body: PageIn | None = None,
    count: int = Query(default=2, ge=1, le=2, description="2 adds a whole spread (left + right page)"),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
) -> list[Page]:
    book = get_book(db, book_id, user, need="write", unlock=unlock, content=True)
    last = db.scalar(select(func.max(Page.position)).where(Page.book_id == book.id)) or 0
    style = body.model_dump(exclude_none=True) if body else {}
    pages = [Page(book_id=book.id, position=last + i + 1, **style) for i in range(count)]
    db.add_all(pages)
    db.commit()
    return pages


@router.patch("/pages/{page_id}", response_model=PageOut)
def update_page(
    page_id: uuid.UUID,
    body: PagePatch,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
) -> Page:
    page = get_page(db, page_id, user, need="write", unlock=unlock)
    for field, value in body.model_dump(exclude_none=True).items():
        setattr(page, field, value)
    page.updated_at = utcnow()
    db.commit()
    return page


@router.delete("/pages/{page_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_page(
    page_id: uuid.UUID,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
) -> Response:
    db.delete(get_page(db, page_id, user, need="owner", unlock=unlock))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---- Yjs snapshot: opaque bytes. The server stores them and never looks inside. ----


@router.get("/pages/{page_id}/snapshot")
def read_snapshot(
    page_id: uuid.UUID,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
) -> Response:
    page = get_page(db, page_id, user, unlock=unlock)
    if not page.snapshot:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    return Response(content=page.snapshot, media_type=YJS_MEDIA_TYPE)


@router.put("/pages/{page_id}/snapshot", response_model=PageOut)
async def write_snapshot(
    page_id: uuid.UUID,
    request: Request,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
) -> Page:
    page = get_page(db, page_id, user, need="write", unlock=unlock)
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
