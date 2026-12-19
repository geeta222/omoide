"""Starter quotes. All real, attributed quotes (never AI-written)."""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import Quote

QUOTES: list[tuple[str, str, str]] = [
    ("Fill your paper with the breathings of your heart.", "William Wordsworth", "calm"),
    ("Keep a diary, and someday it'll keep you.", "Mae West", "happy"),
    (
        "The life of every man is a diary in which he means to write one story, and writes another.",
        "J. M. Barrie",
        "calm",
    ),
    ("Fall seven times, stand up eight.", "Japanese proverb", "stressed"),
    ("Even monkeys fall from trees.", "Japanese proverb", "sad"),
    ("I write because I don't know what I think until I read what I say.", "Flannery O'Connor", "calm"),
    ("Not all those who wander are lost.", "J. R. R. Tolkien", "happy"),
    ("This too shall pass.", "Persian adage", "sad"),
    ("It always seems impossible until it's done.", "Nelson Mandela", "stressed"),
    ("Paper is more patient than people.", "Anne Frank", "sad"),
    ("In the middle of difficulty lies opportunity.", "Albert Einstein", "stressed"),
    ("Happiness is not something ready made. It comes from your own actions.", "Dalai Lama", "happy"),
    ("Adopt the pace of nature: her secret is patience.", "Ralph Waldo Emerson", "calm"),
    ("Autumn is a second spring when every leaf is a flower.", "Albert Camus", "happy"),
    ("The bamboo that bends is stronger than the oak that resists.", "Japanese proverb", "stressed"),
]


def seed_quotes(db: Session) -> None:
    if db.scalar(select(func.count()).select_from(Quote)):
        return
    db.add_all(Quote(text=t, author=a, mood=m) for t, a, m in QUOTES)
    db.commit()
