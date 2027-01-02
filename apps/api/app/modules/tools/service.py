"""The weather, the air and the names of places, from Open-Meteo and OpenStreetMap.

Asked for by the server, so that the services see neither the person's browser nor who is
asking, and one answer does for everybody in the same place. Nothing is stored with the account.

Both are free on conditions. Open-Meteo: no commercial use, and fewer than 10,000 requests a day.
OpenStreetMap's Nominatim: one request a second from all of Bella together, an honest User-Agent,
answers kept, and no suggestions while somebody types. Both want to be named where their data is
shown.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
from collections.abc import Callable
from statistics import fmean
from typing import Any

import httpx

from app.core.config import Settings
from app.core.errors import NotFoundError, ProviderError
from app.core.logging import get_logger
from app.core.redis import get_redis
from app.modules.tools.schemas import (
    AirResponse,
    Day,
    Hour,
    Place,
    PlaceName,
    Spot,
    WeatherResponse,
)

logger = get_logger(__name__)

# Fixed addresses: nothing a person types can choose where a request goes.
WEATHER_URL = "https://api.open-meteo.com/v1/forecast"
AIR_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
SEARCH_URL = "https://geocoding-api.open-meteo.com/v1/search"
NAME_URL = "https://nominatim.openstreetmap.org/reverse"

TIMEOUT_SECONDS = 8.0
WEATHER_SECONDS = 15 * 60
PLACE_SECONDS = 7 * 24 * 60 * 60

CACHE_PREFIX = "tools"


def _round(degrees: float) -> float:
    return round(degrees, 2)


async def _ask[T](
    settings: Settings,
    url: str,
    params: dict[str, Any],
    read: Callable[[Any], T],
    keep_seconds: int,
) -> T:
    """What `read` makes of the JSON at `url`, or of the copy that was kept of it."""
    redis = get_redis()
    # Hashed, so that a list of the keys is not a list of places.
    digest = hashlib.sha256(f"{url} {json.dumps(params, sort_keys=True)}".encode()).hexdigest()
    key = f"{CACHE_PREFIX}:{digest}"

    for _ in range(5):
        if kept := await redis.get(key):
            return read(json.loads(kept))
        if url != NAME_URL or await redis.set(f"{CACHE_PREFIX}:turn", "1", nx=True, px=1000):
            break
        await asyncio.sleep(1)
    else:
        raise ProviderError("The name of that place could not be looked up.", code="tools_busy")

    try:
        async with httpx.AsyncClient(
            timeout=TIMEOUT_SECONDS,
            headers={"User-Agent": f"{settings.service_name}/{settings.version}"},
        ) as client:
            response = await client.get(url, params=params)
            response.raise_for_status()
            answer = response.json()
        result = read(answer)
    except (httpx.HTTPError, AttributeError, KeyError, TypeError, ValueError) as exc:
        # Not the exception itself: its text has the address in it, and so the place.
        logger.warning("tools_request_failed", url=url, error=type(exc).__name__)
        raise ProviderError("That service gives no answer now. Try again later.") from None

    # Only now, because an answer that cannot be read is not worth keeping.
    await redis.set(key, json.dumps(answer), ex=keep_seconds)
    return result


async def read_weather(settings: Settings, spot: Spot) -> WeatherResponse:
    return await _ask(
        settings,
        WEATHER_URL,
        {
            "latitude": _round(spot.latitude),
            "longitude": _round(spot.longitude),
            "current": "temperature_2m,apparent_temperature,relative_humidity_2m,"
            "wind_speed_10m,weather_code,is_day",
            "hourly": "temperature_2m,weather_code,is_day,precipitation_probability",
            "daily": "temperature_2m_max,temperature_2m_min,weather_code,"
            "precipitation_probability_max,sunrise,sunset",
            "timezone": "auto",
            "forecast_days": 7,
        },
        _weather,
        WEATHER_SECONDS,
    )


def _rows(table: dict[str, list[Any]]) -> list[dict[str, Any]]:
    """Open-Meteo sends a list for each column."""
    return [dict(zip(table, row, strict=True)) for row in zip(*table.values(), strict=True)]


def _sun(time: str) -> str | None:
    """Midnight is how Open-Meteo says that the sun does not rise, or does not set."""
    return None if time.endswith("T00:00") else time


def _weather(answer: dict[str, Any]) -> WeatherResponse:
    now = answer["current"]
    hours = [
        Hour(
            time=row["time"],
            temperature=row["temperature_2m"],
            code=row["weather_code"],
            is_day=row["is_day"],
            rain_chance=row["precipitation_probability"],
        )
        for row in _rows(answer["hourly"])
    ]
    return WeatherResponse(
        time=now["time"],
        temperature=now["temperature_2m"],
        feels_like=now["apparent_temperature"],
        humidity=now["relative_humidity_2m"],
        wind_speed=now["wind_speed_10m"],
        code=now["weather_code"],
        is_day=now["is_day"],
        days=[
            Day(
                date=row["time"],
                high=row["temperature_2m_max"],
                low=row["temperature_2m_min"],
                code=row["weather_code"],
                rain_chance=row["precipitation_probability_max"],
                sunrise=_sun(row["sunrise"]),
                sunset=_sun(row["sunset"]),
                hours=[hour for hour in hours if hour.time.startswith(row["time"])],
            )
            for row in _rows(answer["daily"])
        ],
    )


async def read_air(settings: Settings, spot: Spot) -> AirResponse:
    """Particles only. Open-Meteo has an index of its own that counts ozone too, but the worldwide
    model puts so much of that over Indian cities that it would cry wolf.
    """
    return await _ask(
        settings,
        AIR_URL,
        {
            "latitude": _round(spot.latitude),
            "longitude": _round(spot.longitude),
            "hourly": "pm2_5,pm10",
            "past_hours": 24,
            "forecast_hours": 1,
        },
        _air,
        WEATHER_SECONDS,
    )


def _air(answer: dict[str, Any]) -> AirResponse:
    def average(name: str) -> float:
        # Without a single reading this fails, and that is an answer which cannot be read.
        return round(fmean(value for value in answer["hourly"][name] if value is not None), 1)

    return AirResponse(pm2_5=average("pm2_5"), pm10=average("pm10"))


async def name_place(settings: Settings, spot: Spot) -> PlaceName:
    return await _ask(
        settings,
        NAME_URL,
        {
            "lat": _round(spot.latitude),
            "lon": _round(spot.longitude),
            "format": "jsonv2",
            # A suburb or village. Anything smaller is a guess after the rounding.
            "zoom": 13,
            "accept-language": "en",
        },
        _place_name,
        PLACE_SECONDS,
    )


def _place_name(answer: dict[str, Any]) -> PlaceName:
    address: dict[str, str] = answer.get("address", {})

    def first(*kinds: str) -> str:
        return next((address[kind] for kind in kinds if kind in address), "")

    area = first("suburb", "village", "hamlet", "city_district")
    city = first("city", "town", "municipality", "county", "state_district", "state")
    country = first("country")
    name = area or city or country
    if not name:
        # The sea, most likely.
        raise NotFoundError("That place has no name.", code="place_not_found")
    return PlaceName(name=name, region=_line(name, city, country))


async def find_places(settings: Settings, query: str) -> list[Place]:
    return await _ask(
        settings,
        SEARCH_URL,
        {"name": query.casefold(), "count": 6, "language": "en", "format": "json"},
        _places,
        PLACE_SECONDS,
    )


def _places(answer: dict[str, Any]) -> list[Place]:
    return [
        Place(
            name=found["name"],
            region=_line(found["name"], found.get("admin1", ""), found.get("country", "")),
            latitude=found["latitude"],
            longitude=found["longitude"],
        )
        for found in answer.get("results", [])
    ]


def _line(name: str, *parts: str) -> str:
    """What comes after the name, without saying it twice."""
    return ", ".join(part for part in parts if part and part != name)
