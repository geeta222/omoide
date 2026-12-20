"""Milestone 4: open a locked diary with a fingerprint or face (passkeys / WebAuthn).

A passkey is another way to prove you may open a locked diary, instead of typing its code.
The biometric never leaves the device: the device signs a fresh challenge with a key that
only it holds, and we check the signature against the public key saved at registration.

The challenge travels in a short-lived signed token (stateless), so this works the same
with one server or many.
"""

import uuid
from datetime import UTC, datetime, timedelta

import jwt
from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
from webauthn.helpers.exceptions import InvalidAuthenticationResponse, InvalidRegistrationResponse
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from ..access import get_book, lock_applies
from ..config import get_settings
from ..db import get_db
from ..models import Passkey, User, utcnow
from ..schemas import UnlockOut
from ..security import UNLOCK_TOKEN_SECONDS, create_unlock_token, current_user

router = APIRouter(tags=["passkeys"])

CHALLENGE_SECONDS = 120


class OptionsOut(BaseModel):
    options: dict
    state: str


class RegisterIn(BaseModel):
    state: str
    credential: dict
    name: str = Field(default="Passkey", max_length=60)


class AssertIn(BaseModel):
    state: str
    credential: dict


class PasskeyOut(BaseModel):
    id: str
    name: str
    created_at: datetime


def _state(user_id: uuid.UUID, purpose: str, challenge: bytes) -> str:
    s = get_settings()
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "typ": f"webauthn-{purpose}",
        "chal": bytes_to_base64url(challenge),
        "iat": now,
        "exp": now + timedelta(seconds=CHALLENGE_SECONDS),
    }
    return jwt.encode(payload, s.jwt_secret, algorithm=s.jwt_algorithm)


def _challenge(state: str, user_id: uuid.UUID, purpose: str) -> bytes:
    s = get_settings()
    try:
        payload = jwt.decode(state, s.jwt_secret, algorithms=[s.jwt_algorithm])
    except jwt.PyJWTError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That took too long. Try again.") from exc
    if payload.get("typ") != f"webauthn-{purpose}" or payload.get("sub") != str(user_id):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Wrong challenge")
    return base64url_to_bytes(payload["chal"])


def _options(opts) -> dict:
    import json

    return json.loads(options_to_json(opts))


@router.get("/passkeys", response_model=list[PasskeyOut])
def list_passkeys(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Passkey).where(Passkey.user_id == user.id).order_by(Passkey.created_at)).all()
    return [PasskeyOut(id=p.id, name=p.name, created_at=p.created_at) for p in rows]


@router.post("/passkeys/register/options", response_model=OptionsOut)
def registration_options(user: User = Depends(current_user), db: Session = Depends(get_db)) -> OptionsOut:
    s = get_settings()
    existing = db.scalars(select(Passkey.id).where(Passkey.user_id == user.id)).all()
    opts = generate_registration_options(
        rp_id=s.webauthn_rp_id,
        rp_name=s.webauthn_rp_name,
        user_id=user.id.bytes,
        user_name=user.email,
        user_display_name=user.display_name or user.email,
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.PREFERRED,
            user_verification=UserVerificationRequirement.REQUIRED,  # fingerprint, face or device PIN
        ),
        exclude_credentials=[PublicKeyCredentialDescriptor(id=base64url_to_bytes(i)) for i in existing],
    )
    return OptionsOut(options=_options(opts), state=_state(user.id, "register", opts.challenge))


@router.post("/passkeys/register", response_model=PasskeyOut, status_code=status.HTTP_201_CREATED)
def register_passkey(body: RegisterIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    s = get_settings()
    try:
        verified = verify_registration_response(
            credential=body.credential,
            expected_challenge=_challenge(body.state, user.id, "register"),
            expected_rp_id=s.webauthn_rp_id,
            expected_origin=s.webauthn_origin_list,
            require_user_verification=True,
        )
    except InvalidRegistrationResponse as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Couldn't add this passkey: {exc}") from exc
    passkey = Passkey(
        id=bytes_to_base64url(verified.credential_id),
        user_id=user.id,
        public_key=verified.credential_public_key,
        sign_count=verified.sign_count,
        name=body.name.strip() or "Passkey",
    )
    db.add(passkey)
    db.commit()
    return PasskeyOut(id=passkey.id, name=passkey.name, created_at=passkey.created_at or utcnow())


@router.delete("/passkeys/{passkey_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_passkey(passkey_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> Response:
    passkey = db.get(Passkey, passkey_id)
    if passkey is None or passkey.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    db.delete(passkey)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/books/{book_id}/unlock/passkey/options", response_model=OptionsOut)
def unlock_options(book_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    book = get_book(db, book_id, user, need="owner")
    if not lock_applies(book, user.id):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This diary isn't locked")
    ids = db.scalars(select(Passkey.id).where(Passkey.user_id == user.id)).all()
    if not ids:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No fingerprint or face unlock set up yet")
    opts = generate_authentication_options(
        rp_id=get_settings().webauthn_rp_id,
        allow_credentials=[PublicKeyCredentialDescriptor(id=base64url_to_bytes(i)) for i in ids],
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    return OptionsOut(options=_options(opts), state=_state(user.id, f"unlock-{book.id}", opts.challenge))


@router.post("/books/{book_id}/unlock/passkey", response_model=UnlockOut)
def unlock_with_passkey(
    book_id: uuid.UUID, body: AssertIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> UnlockOut:
    s = get_settings()
    book = get_book(db, book_id, user, need="owner")
    cred_id = str(body.credential.get("id", ""))
    passkey = db.get(Passkey, cred_id)
    if passkey is None or passkey.user_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "That passkey isn't registered to you")
    try:
        verified = verify_authentication_response(
            credential=body.credential,
            expected_challenge=_challenge(body.state, user.id, f"unlock-{book.id}"),
            expected_rp_id=s.webauthn_rp_id,
            expected_origin=s.webauthn_origin_list,
            credential_public_key=passkey.public_key,
            credential_current_sign_count=passkey.sign_count,
            require_user_verification=True,
        )
    except InvalidAuthenticationResponse as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Fingerprint or face check failed") from exc
    passkey.sign_count = verified.new_sign_count
    db.commit()
    return UnlockOut(unlock_token=create_unlock_token(user.id, book.id), expires_in=UNLOCK_TOKEN_SECONDS)
