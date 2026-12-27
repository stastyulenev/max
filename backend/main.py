"""Планировщик целей 2027 — REST API и раздача фронтенда."""
import hashlib
import hmac
import json
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import List, Optional
from urllib.parse import parse_qsl

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.orm import Session

from . import models, schemas
from .database import IS_SQLITE, Base, SessionLocal, engine, get_db

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"
PLANNER_YEAR = 2027

# Сферы колеса баланса
DEFAULT_AREAS = [
    ("Семья и дом", "🏠", "#f783ac"),
    ("Финансы и карьера", "💼", "#4dabf7"),
    ("Саморазвитие и образование", "📚", "#9775fa"),
    ("Тело и здоровье", "🏃", "#ff6b6b"),
    ("Общество и культура", "🎭", "#ffa94d"),
    ("Духовное развитие и этика", "✨", "#38d9a9"),
]

GOAL_STATUSES = {"planned", "in_progress", "done"}

# Токен бота MAX — для проверки подписи initData (изоляция пользователей).
# Если не задан, приложение работает как обычный сайт (или в dev-режиме:
# id пользователя берётся из initData без проверки подписи).
MAX_BOT_TOKEN = os.getenv("MAX_BOT_TOKEN", "").strip()

# Перенос старых сфер на новые при смене состава (для существующих данных)
AREA_REMAP = {
    "Здоровье": "Тело и здоровье",
    "Карьера": "Финансы и карьера",
    "Финансы": "Финансы и карьера",
    "Семья и отношения": "Семья и дом",
    "Саморазвитие": "Саморазвитие и образование",
    "Отдых и эмоции": "Общество и культура",
    "Окружение": "Общество и культура",
    "Смыслы": "Духовное развитие и этика",
}


def migrate_areas(db: Session) -> None:
    """Заменяет старый состав сфер на новый, перенося цели и оценки.

    Работает «чистым» SQL, чтобы не задевать ORM-связи (иначе удаление
    старой сферы обнуляет area_id у оценок и ломает NOT NULL).
    Идемпотентна: если сферы уже новые — ничего не делает.
    """
    conn = db.connection()
    existing_names = {row[0] for row in conn.execute(text("SELECT name FROM areas"))}
    new_names = {name for name, _, _ in DEFAULT_AREAS}
    if existing_names == new_names:
        return

    # создаём новые сферы
    new_ids = {}
    for i, (name, icon, color) in enumerate(DEFAULT_AREAS):
        area = models.Area(name=name, icon=icon, color=color, sort_order=i)
        db.add(area)
        db.flush()
        new_ids[name] = area.id

    old_id_by_name = {
        row[0]: row[1] for row in conn.execute(text("SELECT name, id FROM areas"))
    }

    # цели переносим на новые сферы
    for old_name, new_name in AREA_REMAP.items():
        old_id = old_id_by_name.get(old_name)
        if old_id is None:
            continue
        conn.execute(
            text("UPDATE goals SET area_id = :new WHERE area_id = :old"),
            {"new": new_ids[new_name], "old": old_id},
        )

    # оценки переносим, при слиянии сфер сохраняем максимальную
    _migrate_ratings(conn, new_ids, old_id_by_name)

    # удаляем старые сферы
    for old_name in AREA_REMAP:
        conn.execute(text("DELETE FROM areas WHERE name = :n"), {"n": old_name})

    db.commit()


def _migrate_ratings(conn, new_ids: dict, old_id_by_name: dict) -> None:
    """Переносит оценки колёс на новые сферы, группируя по (участник, год, сфера).

    Если несколько старых сфер слились в одну — оставляет оценку с максимумом.
    """
    from collections import defaultdict

    old_to_new = {}
    for old_name, new_name in AREA_REMAP.items():
        old_id = old_id_by_name.get(old_name)
        if old_id is not None:
            old_to_new[old_id] = new_ids[new_name]

    rows = conn.execute(
        text("SELECT id, member_id, area_id, year, value, note FROM area_ratings")
    ).fetchall()

    groups = defaultdict(list)
    for r in rows:
        new_area = old_to_new.get(r.area_id)
        if new_area is None:
            continue  # сфера не участвует в переносе — не трогаем
        groups[(r.member_id, r.year, new_area)].append(r)

    for (member_id, year, new_area), group in groups.items():
        best = max(group, key=lambda r: r.value)
        for r in group:
            conn.execute(
                text("DELETE FROM area_ratings WHERE id = :id"), {"id": r.id}
            )
        existing = conn.execute(
            text(
                "SELECT id FROM area_ratings "
                "WHERE member_id = :m AND area_id = :a AND year = :y"
            ),
            {"m": member_id, "a": new_area, "y": year},
        ).fetchone()
        if existing:
            conn.execute(
                text("UPDATE area_ratings SET value = :v, note = :n WHERE id = :id"),
                {"v": best.value, "n": best.note, "id": existing[0]},
            )
        else:
            conn.execute(
                text(
                    "INSERT INTO area_ratings (member_id, area_id, year, value, note) "
                    "VALUES (:m, :a, :y, :v, :n)"
                ),
                {"m": member_id, "a": new_area, "y": year, "v": best.value, "n": best.note},
            )


def seed(db: Session) -> None:
    """Наполняет БД сферами и первым участником при первом запуске."""
    migrate_areas(db)
    if not db.query(models.Area).count():
        for i, (name, icon, color) in enumerate(DEFAULT_AREAS):
            db.add(models.Area(name=name, icon=icon, color=color, sort_order=i))
    if not db.query(models.Member).count():
        db.add(models.Member(name="Я", emoji="🙂", color="#7c6cff", sort_order=0))
    db.commit()


def migrate() -> None:
    """Лёгкая миграция SQLite: добавляет weight/progress в таблицу goals.

    На Postgres миграция не нужна: таблицы создаются из моделей с нуля.
    """
    if not IS_SQLITE:
        return
    with engine.begin() as conn:
        cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(goals)")}
        added_progress = "progress" not in cols
        if "weight" not in cols:
            conn.exec_driver_sql(
                "ALTER TABLE goals ADD COLUMN weight INTEGER NOT NULL DEFAULT 2"
            )
        if added_progress:
            conn.exec_driver_sql(
                "ALTER TABLE goals ADD COLUMN progress INTEGER NOT NULL DEFAULT 0"
            )
            # прогресс старых целей берём из выполненных шагов
            conn.exec_driver_sql(
                """
                UPDATE goals SET progress = (
                    SELECT CAST(ROUND(100.0 * SUM(CASE WHEN m.is_done THEN 1 ELSE 0 END)
                                     / COUNT(m.id)) AS INTEGER)
                    FROM milestones m WHERE m.goal_id = goals.id
                ) WHERE id IN (SELECT goal_id FROM milestones)
                """
            )
            conn.exec_driver_sql(
                "UPDATE goals SET progress = 100 WHERE status = 'done'"
            )
        # сферы, выбранные в блоках итогов года
        review_cols = {
            row[1] for row in conn.exec_driver_sql("PRAGMA table_info(year_reviews)")
        }
        for col in ("achievement_area_id", "gratitude_area_id", "insights_area_id"):
            if col not in review_cols:
                conn.exec_driver_sql(
                    f"ALTER TABLE year_reviews ADD COLUMN {col} INTEGER"
                )
        # владелец данных (id пользователя MAX) у участников
        member_cols = {
            row[1] for row in conn.exec_driver_sql("PRAGMA table_info(members)")
        }
        if "owner_id" not in member_cols:
            conn.exec_driver_sql("ALTER TABLE members ADD COLUMN owner_id BIGINT")
            conn.exec_driver_sql(
                "CREATE INDEX IF NOT EXISTS ix_members_owner_id ON members (owner_id)"
            )


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    migrate()
    db = SessionLocal()
    try:
        seed(db)
    finally:
        db.close()
    yield


app = FastAPI(title="Планировщик целей 2027", lifespan=lifespan)


def get_or_404(db: Session, model, obj_id: int):
    obj = db.get(model, obj_id)
    if obj is None:
        raise HTTPException(status_code=404, detail="Не найдено")
    return obj


# ------------------------------------------------- изоляция по пользователям

def _parse_init_data(init_data: str) -> Optional[dict]:
    """Разбирает строку initData MAX в словарь (без проверки подписи)."""
    try:
        pairs = parse_qsl(init_data, keep_blank_values=True)
    except Exception:
        return None
    if len({k for k, _ in pairs}) != len(pairs):
        return None  # дубликаты ключей — невалидные данные
    return dict(pairs)


def _user_from_init_data(init_data: str) -> Optional[dict]:
    """Достаёт объект user из initData (без проверки подписи)."""
    params = _parse_init_data(init_data) or {}
    try:
        user = json.loads(params.get("user", "{}"))
    except Exception:
        return None
    return user if isinstance(user, dict) else None


def validate_init_data(init_data: str, bot_token: str) -> Optional[dict]:
    """Проверяет подпись initData (HMAC-SHA256, алгоритм из docs.max.ru).

    Возвращает объект user при валидной подписи, иначе None.
    """
    params = _parse_init_data(init_data)
    if not params:
        return None
    original_hash = params.pop("hash", None)
    if not original_hash:
        return None
    launch_params = "\n".join(f"{k}={params[k]}" for k in sorted(params))
    secret_key = hmac.new(
        b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256
    ).digest()
    calculated = hmac.new(
        secret_key, launch_params.encode("utf-8"), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(calculated, original_hash):
        return None
    return _user_from_init_data(init_data)


def get_owner(request: Request) -> Optional[int]:
    """Владелец данных — id пользователя MAX из заголовка X-Max-Init-Data.

    Без заголовка (обычный сайт / локальный запуск) возвращает None —
    «общий» владелец, как было до изоляции. Если задан MAX_BOT_TOKEN,
    подпись initData проверяется строго; без токена (dev-режим) id
    пользователя берётся из initData без проверки.
    """
    init_data = request.headers.get("X-Max-Init-Data", "").strip()
    if not init_data:
        return None
    if MAX_BOT_TOKEN:
        user = validate_init_data(init_data, MAX_BOT_TOKEN)
        if user is None:
            raise HTTPException(401, "Невалидные данные MAX")
    else:
        user = _user_from_init_data(init_data)
    uid = (user or {}).get("id")
    if uid is None:
        return None
    try:
        return int(uid)
    except (TypeError, ValueError):
        return None


def get_member(db: Session, member_id: int, owner: Optional[int]) -> models.Member:
    """Участник по id с проверкой, что он принадлежит текущему владельцу."""
    member = db.get(models.Member, member_id)
    if member is None or member.owner_id != owner:
        raise HTTPException(status_code=404, detail="Не найдено")
    return member


def _object_owner(obj) -> Optional[int]:
    """Владелец объекта с member_id (участник, цель, шаг, оценка и т.п.)."""
    if isinstance(obj, models.Member):
        return obj.owner_id
    if isinstance(obj, models.Milestone):
        return obj.goal.member.owner_id
    return obj.member.owner_id


def owned_or_404(db: Session, model, obj_id: int, owner: Optional[int]):
    """Объект по id, если он принадлежит текущему владельцу (иначе 404)."""
    obj = db.get(model, obj_id)
    if obj is None or _object_owner(obj) != owner:
        raise HTTPException(status_code=404, detail="Не найдено")
    return obj


def recalc_progress(goal: models.Goal) -> None:
    """Прогресс цели = доля выполненных шагов; 100% — статус «Готово»."""
    if not goal.milestones:
        return
    done = sum(1 for m in goal.milestones if m.is_done)
    goal.progress = round(done * 100 / len(goal.milestones))
    if goal.progress >= 100:
        goal.status = "done"
    elif goal.status == "done":
        goal.status = "in_progress"


# ---------------------------------------------------------------- участники

@app.post("/api/auth/session", response_model=List[schemas.MemberOut])
def max_session(
    owner: Optional[int] = Depends(get_owner), db: Session = Depends(get_db)
):
    """Вход в мини-приложение MAX: участники владельца.

    Для нового пользователя MAX создаётся его первый участник «Я».
    Без initData (обычный сайт) возвращает участников «общего» владельца.
    """
    members = (
        db.query(models.Member)
        .filter(models.Member.owner_id == owner)
        .order_by(models.Member.sort_order, models.Member.id)
        .all()
    )
    if owner is not None and not members:
        member = models.Member(
            name="Я", emoji="🙂", color="#7c6cff", sort_order=0, owner_id=owner
        )
        db.add(member)
        db.commit()
        db.refresh(member)
        members = [member]
    return members


@app.get("/api/members", response_model=List[schemas.MemberOut])
def list_members(
    owner: Optional[int] = Depends(get_owner), db: Session = Depends(get_db)
):
    return (
        db.query(models.Member)
        .filter(models.Member.owner_id == owner)
        .order_by(models.Member.sort_order, models.Member.id)
        .all()
    )


@app.post("/api/members", response_model=schemas.MemberOut, status_code=201)
def create_member(
    payload: schemas.MemberIn,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    member = models.Member(**payload.model_dump(), owner_id=owner)
    db.add(member)
    db.commit()
    db.refresh(member)
    return member


@app.put("/api/members/{member_id}", response_model=schemas.MemberOut)
def update_member(
    member_id: int,
    payload: schemas.MemberUpdate,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    member = owned_or_404(db, models.Member, member_id, owner)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(member, field, value)
    db.commit()
    db.refresh(member)
    return member


@app.delete("/api/members/{member_id}", status_code=204)
def delete_member(
    member_id: int,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    member = owned_or_404(db, models.Member, member_id, owner)
    db.delete(member)
    db.commit()


# ------------------------------------------------------------------- сферы

@app.get("/api/areas", response_model=List[schemas.AreaOut])
def list_areas(db: Session = Depends(get_db)):
    return db.query(models.Area).order_by(models.Area.sort_order).all()


# -------------------------------------------------------------------- цели

@app.get("/api/goals", response_model=List[schemas.GoalOut])
def list_goals(
    member_id: Optional[int] = None,
    year: Optional[int] = None,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    query = db.query(models.Goal).join(models.Member).filter(
        models.Member.owner_id == owner
    )
    if member_id is not None:
        get_member(db, member_id, owner)
        query = query.filter(models.Goal.member_id == member_id)
    if year is not None:
        query = query.filter(models.Goal.year == year)
    return query.order_by(models.Goal.id).all()


@app.post("/api/goals", response_model=schemas.GoalOut, status_code=201)
def create_goal(
    payload: schemas.GoalIn,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    if payload.status not in GOAL_STATUSES:
        raise HTTPException(422, "Неизвестный статус цели")
    get_member(db, payload.member_id, owner)
    get_or_404(db, models.Area, payload.area_id)
    goal = models.Goal(**payload.model_dump())
    db.add(goal)
    db.commit()
    db.refresh(goal)
    return goal


@app.put("/api/goals/{goal_id}", response_model=schemas.GoalOut)
def update_goal(
    goal_id: int,
    payload: schemas.GoalUpdate,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    goal = owned_or_404(db, models.Goal, goal_id, owner)
    data = payload.model_dump(exclude_unset=True)
    if data.get("status") is not None and data["status"] not in GOAL_STATUSES:
        raise HTTPException(422, "Неизвестный статус цели")
    if data.get("member_id") is not None:
        get_member(db, data["member_id"], owner)
    for field, value in data.items():
        setattr(goal, field, value)
    # прогресс и статус синхронны:
    # - задан progress: статус выводится из прогресса (100% — «Готово»)
    # - задан status «Готово» вручную: прогресс тоже 100%
    if "status" in data:
        if goal.status == "done":
            goal.progress = 100
    if "progress" in data:
        if goal.progress >= 100:
            goal.status = "done"
        elif goal.status == "done":
            goal.status = "in_progress"
    db.commit()
    db.refresh(goal)
    return goal


@app.delete("/api/goals/{goal_id}", status_code=204)
def delete_goal(
    goal_id: int,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    goal = owned_or_404(db, models.Goal, goal_id, owner)
    db.delete(goal)
    db.commit()


# -------------------------------------------------------------------- шаги

@app.post(
    "/api/goals/{goal_id}/milestones",
    response_model=schemas.MilestoneOut,
    status_code=201,
)
def create_milestone(
    goal_id: int,
    payload: schemas.MilestoneIn,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    goal = owned_or_404(db, models.Goal, goal_id, owner)
    milestone = models.Milestone(goal=goal, **payload.model_dump())
    db.add(milestone)
    db.flush()
    recalc_progress(goal)
    db.commit()
    db.refresh(milestone)
    return milestone


@app.put(
    "/api/milestones/{milestone_id}", response_model=schemas.MilestoneOut
)
def update_milestone(
    milestone_id: int,
    payload: schemas.MilestoneUpdate,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    milestone = owned_or_404(db, models.Milestone, milestone_id, owner)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(milestone, field, value)
    recalc_progress(milestone.goal)
    db.commit()
    db.refresh(milestone)
    return milestone


@app.delete("/api/milestones/{milestone_id}", status_code=204)
def delete_milestone(
    milestone_id: int,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    milestone = owned_or_404(db, models.Milestone, milestone_id, owner)
    goal = milestone.goal
    db.delete(milestone)
    db.flush()
    recalc_progress(goal)
    db.commit()


# ------------------------------------------------------- колесо баланса

@app.get("/api/ratings", response_model=List[schemas.RatingOut])
def list_ratings(
    member_id: int,
    year: int,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    get_member(db, member_id, owner)
    return (
        db.query(models.AreaRating)
        .filter(
            models.AreaRating.member_id == member_id,
            models.AreaRating.year == year,
        )
        .all()
    )


@app.put("/api/ratings", response_model=List[schemas.RatingOut])
def save_ratings(
    payload: schemas.RatingsBulk,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    get_member(db, payload.member_id, owner)
    result = []
    for item in payload.items:
        rating = (
            db.query(models.AreaRating)
            .filter_by(
                member_id=payload.member_id,
                area_id=item.area_id,
                year=payload.year,
            )
            .first()
        )
        if rating is None:
            rating = models.AreaRating(
                member_id=payload.member_id,
                area_id=item.area_id,
                year=payload.year,
            )
            db.add(rating)
        rating.value = item.value
        rating.note = item.note
        result.append(rating)
    db.commit()
    for rating in result:
        db.refresh(rating)
    return result


# ---------------------------------------------------------------- копилка

@app.get("/api/savings", response_model=List[schemas.SavingsOut])
def list_savings(
    member_id: int,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    get_member(db, member_id, owner)
    return (
        db.query(models.SavingsGoal)
        .filter_by(member_id=member_id)
        .order_by(models.SavingsGoal.id)
        .all()
    )


@app.post("/api/savings", response_model=schemas.SavingsOut, status_code=201)
def create_savings(
    payload: schemas.SavingsIn,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    get_member(db, payload.member_id, owner)
    goal = models.SavingsGoal(**payload.model_dump())
    db.add(goal)
    db.commit()
    db.refresh(goal)
    return goal


@app.put("/api/savings/{savings_id}", response_model=schemas.SavingsOut)
def update_savings(
    savings_id: int,
    payload: schemas.SavingsUpdate,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    goal = owned_or_404(db, models.SavingsGoal, savings_id, owner)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(goal, field, value)
    db.commit()
    db.refresh(goal)
    return goal


@app.delete("/api/savings/{savings_id}", status_code=204)
def delete_savings(
    savings_id: int,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    goal = owned_or_404(db, models.SavingsGoal, savings_id, owner)
    db.delete(goal)
    db.commit()


@app.post("/api/savings/{savings_id}/deposit", response_model=schemas.SavingsOut)
def deposit_savings(
    savings_id: int,
    payload: schemas.DepositIn,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    goal = owned_or_404(db, models.SavingsGoal, savings_id, owner)
    goal.saved_amount += payload.amount
    db.commit()
    db.refresh(goal)
    return goal


# --------------------------------------------------------------- вишлист

@app.get("/api/wishes", response_model=List[schemas.WishOut])
def list_wishes(
    member_id: int,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    get_member(db, member_id, owner)
    return (
        db.query(models.WishItem)
        .filter_by(member_id=member_id)
        .order_by(models.WishItem.is_bought, models.WishItem.id)
        .all()
    )


@app.post("/api/wishes", response_model=schemas.WishOut, status_code=201)
def create_wish(
    payload: schemas.WishIn,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    get_member(db, payload.member_id, owner)
    wish = models.WishItem(**payload.model_dump())
    db.add(wish)
    db.commit()
    db.refresh(wish)
    return wish


@app.put("/api/wishes/{wish_id}", response_model=schemas.WishOut)
def update_wish(
    wish_id: int,
    payload: schemas.WishUpdate,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    wish = owned_or_404(db, models.WishItem, wish_id, owner)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(wish, field, value)
    db.commit()
    db.refresh(wish)
    return wish


@app.delete("/api/wishes/{wish_id}", status_code=204)
def delete_wish(
    wish_id: int,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    wish = owned_or_404(db, models.WishItem, wish_id, owner)
    db.delete(wish)
    db.commit()


# ------------------------------------------------------------ итоги года

@app.get("/api/reviews", response_model=Optional[schemas.ReviewOut])
def get_review(
    member_id: int,
    year: int,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    get_member(db, member_id, owner)
    return (
        db.query(models.YearReview)
        .filter_by(member_id=member_id, year=year)
        .first()
    )


@app.put("/api/reviews", response_model=schemas.ReviewOut)
def save_review(
    payload: schemas.ReviewIn,
    owner: Optional[int] = Depends(get_owner),
    db: Session = Depends(get_db),
):
    get_member(db, payload.member_id, owner)
    review = (
        db.query(models.YearReview)
        .filter_by(member_id=payload.member_id, year=payload.year)
        .first()
    )
    if review is None:
        review = models.YearReview(
            member_id=payload.member_id, year=payload.year
        )
        db.add(review)
    review.achievements = payload.achievements
    review.gratitude = payload.gratitude
    review.insights = payload.insights
    for field in ("achievement_area_id", "gratitude_area_id", "insights_area_id"):
        area_id = getattr(payload, field)
        if area_id is not None:
            get_or_404(db, models.Area, area_id)
        setattr(review, field, area_id)
    db.commit()
    db.refresh(review)
    return review


@app.get("/api/health")
def health():
    return {"status": "ok", "planner_year": PLANNER_YEAR}


# Раздача фронтенда (регистрируется последней, чтобы не перехватывать /api)


class NoCacheStaticFiles(StaticFiles):
    """Статика без кэша: браузер всегда берёт свежие JS/CSS после деплоя."""

    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = "no-cache"
        return response


app.mount("/", NoCacheStaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")