import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..access import book_role, get_book, get_page, page_role, shared_page_ids, unlock_header
from ..config import get_settings
from ..db import get_db
from ..envelope import BadEnvelope, check
from ..hub import Hub
from ..models import Page, PageUpdate, Share, User, utcnow
from ..schemas import AddPagesIn, PageOut, PagePatch, PageRekeyIn
from ..security import current_user
from .books import apply_page_rekey, get_hub

router = APIRouter(tags=["pages"])

YJS_MEDIA_TYPE = "application/octet-stream"


def page_out(db: Session, page: Page, user: User, role: str | None = None) -> PageOut:
    out = PageOut.model_validate(page)
    out.role = role or page_role(db, page, user.id) or "read"  # type: ignore[assignment]
    if page.book.owner_id != user.id:
        # A friend with a page share holds that page's key locked for them.
        out.my_key = db.scalar(select(Share.shared_key).where(Share.page_id == page.id, Share.user_id == user.id))
    else:
        out.needs_rekey = page.needs_rekey
    return out


@router.get("/books/{book_id}/pages", response_model=list[PageOut])
def list_pages(
    book_id: uuid.UUID,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
) -> list[PageOut]:
    """Every page, or for a friend with page shares, only the pages shared with them."""
    book = get_book(db, book_id, user, unlock=unlock, content=True)
    pages = db.scalars(select(Page).where(Page.book_id == book.id).order_by(Page.position)).all()
    role = book_role(db, book, user.id)
    if role is None:
        visible = shared_page_ids(db, book.id, user.id)
        pages = [p for p in pages if p.id in visible]
    return [page_out(db, p, user) for p in pages]


@router.post("/books/{book_id}/pages", response_model=list[PageOut], status_code=status.HTTP_201_CREATED)
def add_pages(
    book_id: uuid.UUID,
    body: AddPagesIn | None = None,
    count: int = Query(default=2, ge=1, le=2, description="2 adds a whole spread (left + right page)"),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
) -> list[PageOut]:
    # Adding pages needs write access to the whole book (a page share isn't enough).
    book = get_book(db, book_id, user, need="write", unlock=unlock, content=True)
    last = db.scalar(select(func.max(Page.position)).where(Page.book_id == book.id)) or 0
    style = body.model_dump(exclude_none=True, exclude={"page_keys"}) if body else {}
    keys = (body.page_keys if body else None) or []
    if keys and (len(keys) != count or book.key_version == 0):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Need one page key per new page")
    pages = [Page(book_id=book.id, position=last + i + 1, **style) for i in range(count)]
    for page, key in zip(pages, keys, strict=False):
        # Born encrypted: the page key (locked with the book key) comes from the browser.
        page.page_key, page.key_version = key, 1
    db.add_all(pages)
    db.commit()
    return [page_out(db, p, user) for p in pages]


@router.patch("/pages/{page_id}", response_model=PageOut)
def update_page(
    page_id: uuid.UUID,
    body: PagePatch,
    background: BackgroundTasks,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
    hub: Hub = Depends(get_hub),
) -> PageOut:
    page = get_page(db, page_id, user, need="write", unlock=unlock)
    for field, value in body.model_dump(exclude_none=True).items():
        setattr(page, field, value)
    page.updated_at = utcnow()
    db.commit()
    # Friends on this page see the new font / ink / paper straight away.
    style = {k: getattr(page, k) for k in ("font", "ink_color", "paper_style")}
    background.add_task(hub.to_room, page.id, {"type": "style", **style})
    return page_out(db, page, user)


@router.delete("/pages/{page_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_page(
    page_id: uuid.UUID,
    background: BackgroundTasks,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
    hub: Hub = Depends(get_hub),
) -> Response:
    db.delete(get_page(db, page_id, user, need="owner", unlock=unlock))
    db.commit()
    background.add_task(hub.pages_gone, [page_id])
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
    headers = {
        "X-Snapshot-Seq": str(page.snapshot_seq),
        "X-Last-Seq": str(page.last_seq),
        "X-Key-Version": str(page.key_version),
    }
    if not page.snapshot:
        return Response(status_code=status.HTTP_204_NO_CONTENT, headers=headers)
    return Response(content=page.snapshot, media_type=YJS_MEDIA_TYPE, headers=headers)


async def read_body(request: Request, limit: int, what: str = "Page") -> bytes:
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, f"{what} is too large")
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > limit:
            raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, f"{what} is too large")
    if not body:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"{what} is empty")
    return bytes(body)


@router.get("/pages/{page_id}/updates")
def read_updates(
    page_id: uuid.UUID,
    after: int = Query(default=0, ge=0),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
) -> Response:
    """Live updates after ``after``, for a browser that rebuilds the page without the relay
    (e.g. to re-encrypt it). Each is ``seq (u64) | length (u32) | data``."""
    page = get_page(db, page_id, user, unlock=unlock)
    rows = db.execute(
        select(PageUpdate.seq, PageUpdate.data)
        .where(PageUpdate.page_id == page.id, PageUpdate.seq > after)
        .order_by(PageUpdate.seq)
    ).all()
    body = b"".join(seq.to_bytes(8, "big") + len(data).to_bytes(4, "big") + data for seq, data in rows)
    return Response(content=body, media_type=YJS_MEDIA_TYPE, headers={"X-Last-Seq": str(page.last_seq)})


@router.put("/pages/{page_id}/snapshot", response_model=PageOut)
async def write_snapshot(
    page_id: uuid.UUID,
    request: Request,
    covers_seq: int | None = Query(default=None, ge=0, description="The snapshot includes updates up to here"),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
) -> PageOut:
    """Save the whole page, made by a browser (the server can't merge encrypted updates).

    With ``covers_seq`` the live updates up to that number are folded in, so they're deleted
    and the log stays short. Updates after it stay, so nothing written meanwhile is lost.
    """
    page = get_page(db, page_id, user, need="write", unlock=unlock)
    body = await read_body(request, get_settings().max_snapshot_bytes)
    try:
        check(body, page.key_version, allow_legacy=True)
    except BadEnvelope as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, "This page's key changed. Reload it.") from exc

    if covers_seq is not None:
        if covers_seq > page.last_seq:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "covers_seq is newer than the page")
        if covers_seq < page.snapshot_seq:
            return page_out(db, page, user)  # someone already saved a newer one
    now = utcnow()
    page.snapshot = body
    page.snapshot_at = now
    page.updated_at = now
    if covers_seq is not None:
        page.snapshot_seq = covers_seq
        db.execute(delete(PageUpdate).where(PageUpdate.page_id == page.id, PageUpdate.seq <= covers_seq))
    db.commit()
    return page_out(db, page, user)


@router.post("/pages/{page_id}/rekey", response_model=PageOut)
def rekey_page(
    page_id: uuid.UUID,
    body: PageRekeyIn,
    background: BackgroundTasks,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    unlock: str | None = Depends(unlock_header),
    hub: Hub = Depends(get_hub),
) -> PageOut:
    """Lock the page with a new key: its first key (pages from before Milestone 4), or a fresh
    one after a friend lost access. Owner only: they hold the book key and the share list.
    (Pages friends add are born encrypted, see add_pages.)"""
    page = get_page(db, page_id, user, need="owner", unlock=unlock)
    apply_page_rekey(db, page, body)
    db.commit()
    background.add_task(hub.to_room, page.id, {"type": "rekey", "key_version": page.key_version})
    return page_out(db, page, user)
