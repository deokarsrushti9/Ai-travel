from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, model_validator


class Preferences(BaseModel):
    origin: str = Field(min_length=1, max_length=100)
    destination: str = Field(min_length=1, max_length=100)
    start_date: date | None = None
    days: int = Field(ge=1, le=10)
    travelers: int = Field(ge=1, le=9)
    budget: str = Field(max_length=100)
    style: str = Field(max_length=100)
    interests: list[str] = Field(max_length=12)
    transport: Literal["any", "flight", "train", "bus"] = "any"


class Day(BaseModel):
    day: int = Field(ge=1, le=10)
    title: str = Field(max_length=140)
    activities: list[str] = Field(min_length=1, max_length=8)
    estimate_inr: int = Field(ge=0, le=10_000_000)


class Itinerary(BaseModel):
    days: list[Day] = Field(min_length=1, max_length=10)
    accommodation: str = Field(max_length=500)
    transport: str = Field(max_length=500)
    notes: str = Field(max_length=1000)


class PlanRequest(BaseModel):
    preferences: Preferences
    existing_plan: Itinerary | None = None
    revision: str | None = Field(default=None, min_length=1, max_length=2000)
    regenerate_day: int | None = Field(default=None, ge=1, le=10)

    @model_validator(mode="after")
    def validate_regeneration(self):
        if self.revision and (not self.existing_plan or self.regenerate_day is not None):
            raise ValueError("A revision requires an existing itinerary and no day selection.")
        if self.regenerate_day is not None and (
            self.existing_plan is None
            or len(self.existing_plan.days) != self.preferences.days
            or self.regenerate_day > self.preferences.days
        ):
            raise ValueError("Choose a day in the current itinerary.")
        return self


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=16000)


class BookingContext(BaseModel):
    reference: str = Field(pattern=r"^TP-[A-F0-9-]{36}$")
    status: Literal["pending", "payment_pending", "confirmed", "failed", "cancelled", "refund_pending", "refunded"]


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    history: list[Turn] = Field(default_factory=list, max_length=12)
    trip_context: str = Field(default="", max_length=12000)
    booking_context: BookingContext | None = None
