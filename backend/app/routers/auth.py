from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Book, User, UserSettings
from ..schemas import LoginIn, MeOut, SettingsOut, SettingsPatch, SignupIn, TokenOut
from ..security import create_access_token, current_user, hash_password, verify_password
from .books import first_spread
from .keys import save_keys

router = APIRouter(tags=["auth"])


@router.post("/auth/signup", response_model=TokenOut, status_code=status.HTTP_201_CREATED)
def signup(body: SignupIn, db: Session = Depends(get_db)) -> TokenOut:
    email = body.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")

    user = User(email=email, password_hash=hash_password(body.password), display_name=body.display_name)
    user.settings = UserSettings()
    if body.keys:
        save_keys(user, body.keys)  # Milestone 4: made in the browser, unreadable here
    # Everyone starts with one diary, so the first screen isn't empty.
    book = Book(title="My Diary", theme="sakura")
    first_spread(book)
    user.books.append(book)
    db.add(user)
    db.commit()
    return TokenOut(access_token=create_access_token(user.id))


@router.post("/auth/login", response_model=TokenOut)
def login(body: LoginIn, db: Session = Depends(get_db)) -> TokenOut:
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong email or password")
    return TokenOut(access_token=create_access_token(user.id))


@router.get("/me", response_model=MeOut)
def me(user: User = Depends(current_user)) -> MeOut:
    out = MeOut.model_validate(user)
    out.has_keys = bool(user.public_key)
    return out


@router.patch("/me/settings", response_model=SettingsOut)
def update_settings(
    body: SettingsPatch, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> UserSettings:
    s = user.settings
    for field, value in body.model_dump(exclude_unset=True).items():
        # reminder_time may be explicitly set to null (= reminders off); booleans may not.
        if value is None and field != "reminder_time":
            continue
        setattr(s, field, value)
    db.commit()
    return s
