"""Milestone 4: your key pair, the recovery key, and linking a new device.

The browser makes every key. The server stores:
- your public key (friends lock book keys with it),
- your private key *encrypted with your recovery key* (``key_backup``), which it can't open,
- a hash of a "proof" value that is also derived from the recovery key, so it can check you
  hold the recovery key (to reset a forgotten password) without being able to derive the
  key that opens the backup. The two values come from the recovery key through HKDF with
  different labels, so knowing one says nothing about the other.

Your login password never protects your keys: the server sees the password at every login,
so a password-derived key would not be end-to-end.
"""

import hashlib
import hmac
import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import DeviceLink, User, utcnow
from ..schemas import DeviceLinkIn, DeviceLinkOut, KeysIn, KeysOut, NewRecoveryIn, RecoverIn, TokenOut
from ..security import create_access_token, current_user, hash_password, verify_password

router = APIRouter(tags=["keys"])

LINK_MINUTES = 10


def proof_hash(proof_hex: str) -> str:
    # The proof is 256 random-looking bits, so a plain SHA-256 is enough (nothing to brute-force).
    return hashlib.sha256(bytes.fromhex(proof_hex)).hexdigest()


def save_keys(user: User, keys: KeysIn) -> None:
    user.public_key = keys.public_key
    user.settings.key_backup = keys.key_backup
    user.recovery_check = proof_hash(keys.recovery_proof)


@router.get("/me/keys", response_model=KeysOut)
def my_keys(user: User = Depends(current_user)) -> KeysOut:
    return KeysOut(public_key=user.public_key, key_backup=user.settings.key_backup)


@router.put("/me/keys", response_model=KeysOut)
def set_up_keys(body: KeysIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> KeysOut:
    """First key pair for an account made before Milestone 4. Never replaces an existing one:
    that would make every diary locked with the old key unreadable."""
    if user.public_key:
        raise HTTPException(status.HTTP_409_CONFLICT, "This account already has keys")
    save_keys(user, body)
    db.commit()
    return KeysOut(public_key=user.public_key, key_backup=user.settings.key_backup)


@router.put("/me/recovery", status_code=status.HTTP_204_NO_CONTENT)
def new_recovery_key(body: NewRecoveryIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Make a new recovery key (the old one stops working). Needs your password."""
    if not user.public_key:
        raise HTTPException(status.HTTP_409_CONFLICT, "Set up your keys first")
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Wrong password")
    user.settings.key_backup = body.key_backup
    user.recovery_check = proof_hash(body.recovery_proof)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/auth/recover", response_model=TokenOut)
def recover_account(body: RecoverIn, db: Session = Depends(get_db)) -> TokenOut:
    """Forgot your password? Your recovery key sets a new one, and then opens your keys."""
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    ok = (
        user is not None
        and user.recovery_check is not None
        and hmac.compare_digest(user.recovery_check, proof_hash(body.recovery_proof))
    )
    if not ok:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "That recovery key doesn't match this account")
    assert user is not None
    user.password_hash = hash_password(body.new_password)
    db.commit()
    return TokenOut(access_token=create_access_token(user.id))


# ---------- link a new device (QR code) ----------
#
# 1. The new device makes a one-time ECDH key pair and asks for a link id. It shows a QR
#    code with the link id and its public key.
# 2. The old device scans it, makes its own ECDH key pair, derives the shared secret,
#    encrypts the private key with it and posts {its public key, iv, ciphertext}.
# 3. The new device picks that up and derives the same secret.
# The new device's public key goes screen-to-camera, never through the server, so the
# server can't swap in its own key and read the private key.


def _own_link(db: Session, link_id: uuid.UUID, user: User) -> DeviceLink:
    link = db.get(DeviceLink, link_id)
    if link is None or link.user_id != user.id or link.expires_at <= utcnow():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This link code expired. Make a new one.")
    return link


@router.post("/devices/links", response_model=DeviceLinkOut, status_code=status.HTTP_201_CREATED)
def start_link(user: User = Depends(current_user), db: Session = Depends(get_db)) -> DeviceLinkOut:
    db.execute(delete(DeviceLink).where(DeviceLink.expires_at <= utcnow()))
    link = DeviceLink(user_id=user.id, expires_at=utcnow() + timedelta(minutes=LINK_MINUTES))
    db.add(link)
    db.commit()
    return DeviceLinkOut(id=link.id, expires_at=link.expires_at)


@router.put("/devices/links/{link_id}", status_code=status.HTTP_204_NO_CONTENT)
def answer_link(
    link_id: uuid.UUID, body: DeviceLinkIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> Response:
    """The old device (signed in to the same account) hands over the encrypted private key."""
    link = _own_link(db, link_id, user)
    if link.payload is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "This code was already used")
    link.payload = body.payload
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/devices/links/{link_id}", response_model=DeviceLinkOut)
def poll_link(link_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)) -> DeviceLinkOut:
    """The new device checks for the answer. It's handed out once, then deleted."""
    link = _own_link(db, link_id, user)
    out = DeviceLinkOut(id=link.id, expires_at=link.expires_at, payload=link.payload)
    if link.payload is not None:
        db.delete(link)
        db.commit()
    return out
