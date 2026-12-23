"""Starter quotes. All real, attributed quotes (never AI-written)."""

from sqlalchemy import select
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
    # Milestone 5: more of each mood, so the quote can follow how your days have felt.
    ("Hope is the thing with feathers that perches in the soul.", "Emily Dickinson", "sad"),
    ("Forever is composed of nows.", "Emily Dickinson", "calm"),
    ("The best way out is always through.", "Robert Frost", "stressed"),
    ("I am not afraid of storms, for I am learning how to sail my ship.", "Louisa May Alcott", "stressed"),
    (
        "Let everything happen to you: beauty and terror. Just keep going. No feeling is final.",
        "Rainer Maria Rilke",
        "sad",
    ),
    (
        "Isn't it nice to think that tomorrow is a new day with no mistakes in it yet?",
        "L. M. Montgomery",
        "sad",
    ),
    (
        "The sun himself is weak when he first rises, and gathers strength and courage as the day gets on.",
        "Charles Dickens",
        "stressed",
    ),
    ("There is no charm equal to tenderness of heart.", "Jane Austen", "happy"),
    ("I have perceived that to be with those I like is enough.", "Walt Whitman", "happy"),
    ("Grief is the price we pay for love.", "Queen Elizabeth II", "sad"),
    ("There is nothing either good or bad, but thinking makes it so.", "William Shakespeare", "stressed"),
    ("We write to taste life twice, in the moment and in retrospection.", "Anaïs Nin", "calm"),
    ("Arrange whatever pieces come your way.", "Virginia Woolf", "calm"),
    ("Be patient and tough; some day this pain will be useful to you.", "Ovid", "sad"),
    ("Very little is needed to make a happy life.", "Marcus Aurelius", "happy"),
    (
        "I took a deep breath and listened to the old brag of my heart. I am, I am, I am.",
        "Sylvia Plath",
        "calm",
    ),
]


def seed_quotes(db: Session) -> None:
    """Add any starter quote that isn't there yet (so new ones reach old databases too)."""
    have = set(db.scalars(select(Quote.text)))
    new = [Quote(text=t, author=a, mood=m) for t, a, m in QUOTES if t not in have]
    if new:
        db.add_all(new)
        db.commit()
