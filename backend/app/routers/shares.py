"""Sharing: invite links, the "Shared with" list, changing access and removing friends.

A friend only ever gets access by opening an invite link the owner made. The link is
single-use and expires. In Milestone 4 it also carries the book or page key: encrypted with
a secret that sits in the link's #fragment, which browsers never send to the server.
"""

import secrets
import uuid
from datetime import timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..access import get_book
from ..db import get_db
from ..hub import Hub
from ..models import Book, Invite, Page, Share, User, utcnow
from ..schemas import (
    AcceptIn,
    AcceptOut,
    InviteIn,
    InviteOut,
    InvitePreview,
    PersonOut,
    ShareOut,
    SharePatch,
)
from ..security import current_user
from .books import get_hub

router = APIRouter(tags=["sharing"])

_RANK = {"read": 1, "write": 2}


def _page_number(db: Session, page_id: uuid.UUID | None) -> int | None:
    """The page's place in its book (1-based), as the owner sees it."""
    if page_id is None:
        return None
    page = db.get(Page, page_id)
    if page is None:
        return None
    before = select(func.count()).select_from(Page).where(Page.book_id == page.book_id, Page.position < page.position)
    return (db.scalar(before) or 0) + 1


def _share_out(db: Session, share: Share) -> ShareOut:
    return ShareOut(
        id=share.id,
        book_id=share.book_id,
        page_id=share.page_id,
        page_number=_page_number(db, share.page_id),
        access=share.access,  # type: ignore[arg-type]
        has_key=share.shared_key is not None,
        created_at=share.created_at,
        user=PersonOut.model_validate(share.user),
    )


def _invite_out(db: Session, invite: Invite) -> InviteOut:
    out = InviteOut.model_validate(invite)
    out.page_number = _page_number(db, invite.page_id)
    return out


# ---------- the "Shared with" list (owner) ----------


@router.get("/books/{book_id}/shares", response_model=list[ShareOut])
def list_shares(book_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    book = get_book(db, book_id, user, need="owner")
    shares = db.scalars(select(Share).where(Share.book_id == book.id).order_by(Share.created_at)).all()
    return [_share_out(db, s) for s in shares]


def _own_share(db: Session, share_id: uuid.UUID, user: User) -> Share:
    share = db.get(Share, share_id)
    if share is None or share.book.owner_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    return share


@router.patch("/shares/{share_id}", response_model=ShareOut)
def change_access(
    share_id: uuid.UUID,
    body: SharePatch,
    background: BackgroundTasks,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    hub: Hub = Depends(get_hub),
):
    """Read only <-> read + write. Takes effect on open pages right away."""
    share = _own_share(db, share_id, user)
    share.access = body.access
    db.commit()
    background.add_task(hub.access_changed, share.book_id, share.user_id)
    return _share_out(db, share)


@router.put("/shares/{share_id}/key", response_model=ShareOut)
def give_key(share_id: uuid.UUID, body: AcceptIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """The owner's browser locks the book (or page) key for a friend who was shared with
    before the book was encrypted, or before the friend had keys."""
    share = _own_share(db, share_id, user)
    if not body.shared_key:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "shared_key is required")
    share.shared_key = body.shared_key
    db.commit()
    return _share_out(db, share)


@router.delete("/shares/{share_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_share(
    share_id: uuid.UUID,
    background: BackgroundTasks,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    hub: Hub = Depends(get_hub),
) -> Response:
    """The owner removes a friend, or a friend leaves. They lose access instantly, even mid-edit.

    The friend knew the key, so the page (or the whole book) is marked for a key change,
    which the owner's browser does next (Milestone 4).
    """
    share = db.get(Share, share_id)
    if share is None or (share.book.owner_id != user.id and share.user_id != user.id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    book_id, friend_id = share.book_id, share.user_id
    if share.page_id is None:
        if share.book.key_version > 0:
            share.book.needs_rekey = True
    else:
        page = db.get(Page, share.page_id)
        if page is not None and page.key_version > 0:
            page.needs_rekey = True
    db.delete(share)
    db.commit()
    background.add_task(hub.access_changed, book_id, friend_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- invite links ----------


@router.post("/books/{book_id}/invites", response_model=InviteOut, status_code=status.HTTP_201_CREATED)
def create_invite(
    book_id: uuid.UUID, body: InviteIn, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    book = get_book(db, book_id, user, need="owner")
    if body.page_id is not None:
        page = db.get(Page, body.page_id)
        if page is None or page.book_id != book.id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    invite = Invite(
        token=secrets.token_urlsafe(24),
        book_id=book.id,
        page_id=body.page_id,
        access=body.access,
        wrapped_key=body.wrapped_key,
        key_version=body.key_version,
        created_by=user.id,
        expires_at=utcnow() + timedelta(hours=body.expires_hours),
    )
    db.add(invite)
    db.commit()
    return _invite_out(db, invite)


@router.get("/books/{book_id}/invites", response_model=list[InviteOut])
def list_invites(book_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Links that still work: not used and not expired."""
    book = get_book(db, book_id, user, need="owner")
    invites = db.scalars(
        select(Invite)
        .where(Invite.book_id == book.id, Invite.used_by.is_(None), Invite.expires_at > utcnow())
        .order_by(Invite.created_at)
    ).all()
    return [_invite_out(db, i) for i in invites]


@router.delete("/invites/{invite_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_invite(invite_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> Response:
    invite = db.get(Invite, invite_id)
    if invite is None or invite.created_by != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    db.delete(invite)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _find_invite(db: Session, token: str) -> Invite:
    invite = db.scalar(select(Invite).where(Invite.token == token))
    if invite is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This invite link doesn't exist (or was cancelled)")
    return invite


def _status(invite: Invite, user: User, book: Book) -> str:
    if book.owner_id == user.id:
        return "own"
    if invite.used_by is not None:
        return "used"
    if invite.expires_at <= utcnow():
        return "expired"
    return "ok"


@router.get("/invites/{token}", response_model=InvitePreview)
def preview_invite(token: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """What the link opens, so the friend can decide before accepting."""
    invite = _find_invite(db, token)
    book = db.get(Book, invite.book_id)
    assert book is not None  # cascades delete invites with their book
    state = _status(invite, user, book)
    return InvitePreview(
        status=state,  # type: ignore[arg-type]
        book_id=book.id,
        page_id=invite.page_id,
        page_number=_page_number(db, invite.page_id),
        book_title=book.title,
        theme=book.theme,
        cover=book.cover,
        owner_name=book.owner.display_name or "A friend",
        access=invite.access,  # type: ignore[arg-type]
        expires_at=invite.expires_at,
        wrapped_key=invite.wrapped_key if state == "ok" else None,
        key_version=invite.key_version,
    )


@router.post("/invites/{token}/accept", response_model=AcceptOut)
def accept_invite(
    token: str,
    body: AcceptIn,
    background: BackgroundTasks,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
    hub: Hub = Depends(get_hub),
):
    invite = _find_invite(db, token)
    book = db.get(Book, invite.book_id)
    assert book is not None
    state = _status(invite, user, book)
    if state == "own":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This is your own diary")
    if state != "ok":
        raise HTTPException(status.HTTP_410_GONE, f"This invite link was already {state}")
    if invite.wrapped_key and not body.shared_key:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "This diary is encrypted: send your copy of the key")

    scope = Share.page_id.is_(None) if invite.page_id is None else Share.page_id == invite.page_id
    share = db.scalar(select(Share).where(Share.book_id == book.id, Share.user_id == user.id, scope))
    if share is None:
        share = Share(book_id=book.id, page_id=invite.page_id, user_id=user.id, access=invite.access)
        db.add(share)
    elif _RANK[invite.access] > _RANK[share.access]:
        share.access = invite.access  # a new link never quietly takes access away
    if body.shared_key:
        share.shared_key = body.shared_key
    invite.used_by, invite.used_at = user.id, utcnow()
    invite.wrapped_key = None  # the key travelled once; don't keep it around
    db.commit()
    background.add_task(hub.access_changed, book.id, user.id)
    return AcceptOut(book_id=book.id, page_id=invite.page_id)
