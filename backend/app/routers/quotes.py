from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Quote, User
from ..schemas import QuoteOut
from ..security import current_user

router = APIRouter(prefix="/quotes", tags=["quotes"])


@router.get("/random", response_model=QuoteOut)
def random_quote(
    mood: str | None = None, _user: User = Depends(current_user), db: Session = Depends(get_db)
) -> Quote:
    query = select(Quote).order_by(func.random()).limit(1)
    if mood:
        query = query.where(Quote.mood == mood)
    quote = db.scalar(query)
    if quote is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No quotes yet")
    return quote
