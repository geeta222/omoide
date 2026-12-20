from collections.abc import Iterator

from sqlalchemy import create_engine, event, inspect
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import get_settings


class Base(DeclarativeBase):
    pass


def make_engine(url: str):
    if url.startswith("sqlite"):
        engine = create_engine(url, connect_args={"check_same_thread": False})

        # SQLite ignores foreign keys (and so ON DELETE CASCADE) unless told otherwise.
        @event.listens_for(engine, "connect")
        def _fk_on(dbapi_conn, _record):
            dbapi_conn.execute("PRAGMA foreign_keys=ON")

        return engine
    return create_engine(url, pool_pre_ping=True)


engine = make_engine(get_settings().database_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def add_missing_columns(engine) -> None:
    """Add new nullable columns to tables that already exist.

    ``create_all`` never alters an existing table, so a database made by an older
    version would crash on a new column. This covers simple additions until we
    move to Alembic (see decisions.md).
    """
    insp = inspect(engine)
    with engine.begin() as conn:
        for table in Base.metadata.sorted_tables:
            if not insp.has_table(table.name):
                continue
            existing = {c["name"] for c in insp.get_columns(table.name)}
            for col in table.columns:
                if col.name in existing:
                    continue
                col_type = col.type.compile(dialect=engine.dialect)
                if col.nullable:
                    conn.exec_driver_sql(f'ALTER TABLE "{table.name}" ADD COLUMN "{col.name}" {col_type}')
                elif col.server_default is not None:
                    # NOT NULL needs a default so existing rows get a value.
                    default = col.server_default.arg
                    if col_type.upper() == "BOOLEAN" and engine.dialect.name == "postgresql":
                        default = "false" if str(default) in ("0", "false") else "true"
                    elif not str(default).lstrip("-").isdigit():
                        default = "'" + str(default).replace("'", "''") + "'"  # a text default needs quotes
                    conn.exec_driver_sql(
                        f'ALTER TABLE "{table.name}" ADD COLUMN "{col.name}" {col_type} NOT NULL DEFAULT {default}'
                    )
