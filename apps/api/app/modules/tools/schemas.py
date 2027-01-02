"""Contracts for `/tools`."""

from __future__ import annotations

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field


class Spot(BaseModel):
    """A point on the map, rounded to about a kilometre before it goes anywhere else."""

    model_config = ConfigDict(extra="forbid")

    latitude: Annotated[float, Field(ge=-90, le=90)]
    longitude: Annotated[float, Field(ge=-180, le=180)]


class PlaceSearch(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    query: Annotated[str, Field(min_length=2, max_length=100)]


class PlaceName(BaseModel):
    name: str
    region: str


class Place(PlaceName):
    latitude: float
    longitude: float


class PlaceList(BaseModel):
    items: list[Place]


class Hour(BaseModel):
    """`code` is a WMO weather code. Times are the clock of the place itself, without a zone."""

    time: str
    temperature: float | None
    code: int | None
    is_day: bool
    rain_chance: int | None


class Day(BaseModel):
    date: str
    high: float | None
    low: float | None
    code: int | None
    rain_chance: int | None
    # Null where the sun does not rise or set that day.
    sunrise: str | None
    sunset: str | None
    hours: list[Hour]


class AirResponse(BaseModel):
    """Micrograms in a cubic metre of air, on average over the last 24 hours."""

    pm2_5: float
    pm10: float


class WeatherResponse(BaseModel):
    """Degrees Celsius and kilometres an hour."""

    time: str
    temperature: float
    feels_like: float | None
    humidity: int | None
    wind_speed: float | None
    code: int | None
    is_day: bool
    days: list[Day]
