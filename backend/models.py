"""ORM-модели планера целей."""
from datetime import date, datetime, timezone
from typing import List, Optional

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Member(Base):
    """Участник: член семьи или «Я»."""

    __tablename__ = "members"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    emoji: Mapped[str] = mapped_column(String(16), default="🙂")
    color: Mapped[str] = mapped_column(String(9), default="#7c6cff")
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    # id пользователя MAX, которому принадлежат данные участника.
    # NULL — «общий» режим (обычный сайт / данные до изоляции).
    owner_id: Mapped[Optional[int]] = mapped_column(
        BigInteger, nullable=True, index=True
    )

    goals: Mapped[List["Goal"]] = relationship(
        back_populates="member", cascade="all, delete-orphan"
    )
    ratings: Mapped[List["AreaRating"]] = relationship(
        back_populates="member", cascade="all, delete-orphan"
    )
    reviews: Mapped[List["YearReview"]] = relationship(
        back_populates="member", cascade="all, delete-orphan"
    )
    savings: Mapped[List["SavingsGoal"]] = relationship(
        back_populates="member", cascade="all, delete-orphan"
    )
    wishes: Mapped[List["WishItem"]] = relationship(
        back_populates="member", cascade="all, delete-orphan"
    )


class Area(Base):
    """Сфера жизни для колеса баланса."""

    __tablename__ = "areas"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    icon: Mapped[str] = mapped_column(String(16), default="✨")
    color: Mapped[str] = mapped_column(String(9), default="#7c6cff")
    sort_order: Mapped[int] = mapped_column(Integer, default=0)

    goals: Mapped[List["Goal"]] = relationship(back_populates="area")
    ratings: Mapped[List["AreaRating"]] = relationship(back_populates="area")


class Goal(Base):
    """Цель на год."""

    __tablename__ = "goals"

    id: Mapped[int] = mapped_column(primary_key=True)
    member_id: Mapped[int] = mapped_column(
        ForeignKey("members.id", ondelete="CASCADE")
    )
    area_id: Mapped[int] = mapped_column(ForeignKey("areas.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    year: Mapped[int] = mapped_column(Integer, default=2027)
    # planned | in_progress | done
    status: Mapped[str] = mapped_column(String(20), default="planned")
    # вес цели в колесе баланса (1–5) и прогресс выполнения (0–100)
    weight: Mapped[int] = mapped_column(Integer, default=2)
    progress: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow
    )

    member: Mapped["Member"] = relationship(back_populates="goals")
    area: Mapped["Area"] = relationship(back_populates="goals")
    milestones: Mapped[List["Milestone"]] = relationship(
        back_populates="goal", cascade="all, delete-orphan", order_by="Milestone.id"
    )


class WishItem(Base):
    """Желание из вишлиста: товар со ссылкой и стоимостью."""

    __tablename__ = "wishlist"

    id: Mapped[int] = mapped_column(primary_key=True)
    member_id: Mapped[int] = mapped_column(
        ForeignKey("members.id", ondelete="CASCADE")
    )
    title: Mapped[str] = mapped_column(String(200))
    emoji: Mapped[str] = mapped_column(String(16), default="🎁")
    link: Mapped[str] = mapped_column(Text, default="")
    price: Mapped[int] = mapped_column(Integer, default=0)
    note: Mapped[str] = mapped_column(Text, default="")
    is_bought: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow
    )

    member: Mapped["Member"] = relationship(back_populates="wishes")


class SavingsGoal(Base):
    """Цель накопления в копилке."""

    __tablename__ = "savings_goals"

    id: Mapped[int] = mapped_column(primary_key=True)
    member_id: Mapped[int] = mapped_column(
        ForeignKey("members.id", ondelete="CASCADE")
    )
    title: Mapped[str] = mapped_column(String(200))
    emoji: Mapped[str] = mapped_column(String(16), default="🫙")
    target_amount: Mapped[int] = mapped_column(Integer, default=0)
    saved_amount: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow
    )

    member: Mapped["Member"] = relationship(back_populates="savings")

    @property
    def progress(self) -> int:
        """Процент накопленного от цели."""
        if self.target_amount <= 0:
            return 0
        return min(100, round(self.saved_amount * 100 / self.target_amount))

    @property
    def remaining(self) -> int:
        """Сколько осталось накопить."""
        return max(0, self.target_amount - self.saved_amount)


class Milestone(Base):
    """Шаг (подцель) внутри цели."""

    __tablename__ = "milestones"

    id: Mapped[int] = mapped_column(primary_key=True)
    goal_id: Mapped[int] = mapped_column(
        ForeignKey("goals.id", ondelete="CASCADE")
    )
    title: Mapped[str] = mapped_column(String(200))
    due_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    is_done: Mapped[bool] = mapped_column(Boolean, default=False)

    goal: Mapped["Goal"] = relationship(back_populates="milestones")


class AreaRating(Base):
    """Оценка сферы в колесе баланса за год."""

    __tablename__ = "area_ratings"
    __table_args__ = (
        UniqueConstraint("member_id", "area_id", "year", name="uq_area_rating"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    member_id: Mapped[int] = mapped_column(
        ForeignKey("members.id", ondelete="CASCADE")
    )
    area_id: Mapped[int] = mapped_column(
        ForeignKey("areas.id", ondelete="CASCADE")
    )
    year: Mapped[int] = mapped_column(Integer)
    value: Mapped[int] = mapped_column(Integer, default=5)
    note: Mapped[str] = mapped_column(Text, default="")

    member: Mapped["Member"] = relationship(back_populates="ratings")
    area: Mapped["Area"] = relationship(back_populates="ratings")


class YearReview(Base):
    """Итоги года: достижения, благодарность, выводы."""

    __tablename__ = "year_reviews"
    __table_args__ = (
        UniqueConstraint("member_id", "year", name="uq_year_review"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    member_id: Mapped[int] = mapped_column(
        ForeignKey("members.id", ondelete="CASCADE")
    )
    year: Mapped[int] = mapped_column(Integer)
    achievements: Mapped[str] = mapped_column(Text, default="")
    gratitude: Mapped[str] = mapped_column(Text, default="")
    insights: Mapped[str] = mapped_column(Text, default="")
    # сферы колеса баланса, выбранные в каждом блоке итогов
    achievement_area_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("areas.id", ondelete="SET NULL"), nullable=True
    )
    gratitude_area_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("areas.id", ondelete="SET NULL"), nullable=True
    )
    insights_area_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("areas.id", ondelete="SET NULL"), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )

    member: Mapped["Member"] = relationship(back_populates="reviews")