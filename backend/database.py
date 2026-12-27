"""Подключение к базе данных и базовый класс моделей.

По умолчанию используется локальный SQLite (файл planner.db).
На хостинге задаётся переменная окружения DATABASE_URL — например,
строка подключения Neon/Supabase Postgres:
    postgresql://user:password@host/dbname?sslmode=require
"""
import os
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

DB_PATH = Path(__file__).resolve().parent.parent / "planner.db"

DATABASE_URL = os.getenv("DATABASE_URL", "").strip()

if DATABASE_URL:
    # Приводим URL к формату, понятному SQLAlchemy + psycopg
    if DATABASE_URL.startswith("postgres://"):
        DATABASE_URL = "postgresql://" + DATABASE_URL[len("postgres://"):]
    if DATABASE_URL.startswith("postgresql://"):
        DATABASE_URL = (
            "postgresql+psycopg://" + DATABASE_URL[len("postgresql://"):]
        )
    engine = create_engine(DATABASE_URL, pool_pre_ping=True)
else:
    engine = create_engine(
        f"sqlite:///{DB_PATH}",
        connect_args={"check_same_thread": False},
    )

IS_SQLITE = engine.dialect.name == "sqlite"

SessionLocal = sessionmaker(bind=engine, autoflush=False)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()