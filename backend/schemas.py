"""Pydantic-схемы запросов и ответов API."""
from datetime import date, datetime
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field


class MemberIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    emoji: str = "🙂"
    color: str = "#7c6cff"


class MemberUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    emoji: Optional[str] = None
    color: Optional[str] = None


class SavingsOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    member_id: int
    title: str
    emoji: str
    target_amount: int
    saved_amount: int
    progress: int
    remaining: int


class SavingsIn(BaseModel):
    member_id: int
    title: str = Field(min_length=1, max_length=200)
    emoji: str = "🫙"
    target_amount: int = Field(ge=1)
    saved_amount: int = Field(default=0, ge=0)


class SavingsUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    emoji: Optional[str] = None
    target_amount: Optional[int] = Field(default=None, ge=1)
    saved_amount: Optional[int] = Field(default=None, ge=0)


class DepositIn(BaseModel):
    amount: int = Field(ge=1)


class WishIn(BaseModel):
    member_id: int
    title: str = Field(min_length=1, max_length=200)
    emoji: str = "🎁"
    link: str = ""
    price: int = Field(default=0, ge=0)
    note: str = ""


class WishUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    emoji: Optional[str] = None
    link: Optional[str] = None
    price: Optional[int] = Field(default=None, ge=0)
    note: Optional[str] = None
    is_bought: Optional[bool] = None


class WishOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    member_id: int
    title: str
    emoji: str
    link: str
    price: int
    note: str
    is_bought: bool


class MemberOut(MemberIn):
    model_config = ConfigDict(from_attributes=True)
    id: int


class AreaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    icon: str
    color: str
    sort_order: int


class MilestoneOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    due_date: Optional[date] = None
    is_done: bool


class GoalOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    member_id: int
    area_id: int
    title: str
    description: str
    year: int
    weight: int
    status: str
    progress: int
    milestones: List[MilestoneOut]


class GoalIn(BaseModel):
    member_id: int
    area_id: int
    title: str = Field(min_length=1, max_length=200)
    description: str = ""
    year: int = 2027
    status: str = "planned"
    weight: int = Field(default=2, ge=1, le=5)
    progress: int = Field(default=0, ge=0, le=100)


class GoalUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    description: Optional[str] = None
    area_id: Optional[int] = None
    member_id: Optional[int] = None
    year: Optional[int] = None
    status: Optional[str] = None
    weight: Optional[int] = Field(default=None, ge=1, le=5)
    progress: Optional[int] = Field(default=None, ge=0, le=100)


class MilestoneIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    due_date: Optional[date] = None


class MilestoneUpdate(BaseModel):
    title: Optional[str] = None
    due_date: Optional[date] = None
    is_done: Optional[bool] = None


class RatingItem(BaseModel):
    area_id: int
    value: int = Field(ge=1, le=10)
    note: str = ""


class RatingsBulk(BaseModel):
    member_id: int
    year: int
    items: List[RatingItem]


class RatingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    area_id: int
    value: int
    note: str


class ReviewIn(BaseModel):
    member_id: int
    year: int
    achievements: str = ""
    gratitude: str = ""
    insights: str = ""
    achievement_area_id: Optional[int] = None
    gratitude_area_id: Optional[int] = None
    insights_area_id: Optional[int] = None


class ReviewOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    year: int
    achievements: str
    gratitude: str
    insights: str
    achievement_area_id: Optional[int] = None
    gratitude_area_id: Optional[int] = None
    insights_area_id: Optional[int] = None