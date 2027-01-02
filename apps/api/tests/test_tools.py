"""The weather and the names of places. The outside services are played by `Outside`."""

from __future__ import annotations

import logging
import time
import uuid
from typing import Any

import httpx
import pytest
from httpx import AsyncClient, Response

from app.core.config import Settings
from app.core.logging import configure_logging
from app.modules.tools import service
from tests.test_auth import bearer
from tests.test_me import token_for

pytestmark = [pytest.mark.integration]

WEATHER_URL = "/v1/tools/weather"
AIR_URL = "/v1/tools/air"
NAME_URL = "/v1/tools/geocode"
SEARCH_URL = "/v1/tools/places"

HERE = {"latitude": 22.571234, "longitude": 88.364321}

WEATHER: dict[str, Any] = {
    "current": {
        "time": "2027-01-02T14:30",
        "temperature_2m": 24.2,
        "apparent_temperature": 25.1,
        "relative_humidity_2m": 48,
        "wind_speed_10m": 6.8,
        "weather_code": 45,
        "is_day": 1,
    },
    "hourly": {
        "time": ["2027-01-02T23:00", "2027-01-03T00:00"],
        "temperature_2m": [18.0, 17.5],
        "weather_code": [0, 61],
        "is_day": [0, 0],
        "precipitation_probability": [0, None],
    },
    "daily": {
        "time": ["2027-01-02", "2027-01-03"],
        "temperature_2m_max": [25.3, 24.0],
        "temperature_2m_min": [14.1, 13.0],
        "weather_code": [45, 61],
        "precipitation_probability_max": [0, 40],
        "sunrise": ["2027-01-02T06:17", "2027-01-03T00:00"],
        "sunset": ["2027-01-02T17:04", "2027-01-03T00:00"],
    },
}


class Outside:
    """Answers in place of every outside service, and keeps what was asked."""

    def __init__(self) -> None:
        self.asked: list[httpx.Request] = []
        self.answer: Any = {}
        self.status = 200

    async def handle(self, _: httpx.AsyncHTTPTransport, request: httpx.Request) -> Response:
        self.asked.append(request)
        return Response(self.status, json=self.answer, request=request)


@pytest.fixture
def outside(monkeypatch: pytest.MonkeyPatch) -> Outside:
    services = Outside()

    async def handle(transport: httpx.AsyncHTTPTransport, request: httpx.Request) -> Response:
        return await services.handle(transport, request)

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", handle)
    # The tests share Redis with the app that runs on this computer.
    monkeypatch.setattr(service, "CACHE_PREFIX", f"test-tools:{uuid.uuid4()}")
    return services


@pytest.fixture
async def headers(app_client: AsyncClient, clean_db: None, outside: Outside) -> dict[str, str]:
    return bearer(await token_for(app_client, "fb_tools"))


@pytest.mark.parametrize("url", [WEATHER_URL, AIR_URL, NAME_URL, SEARCH_URL])
async def test_only_for_people_who_are_signed_in(
    app_client: AsyncClient, outside: Outside, url: str
) -> None:
    response = await app_client.post(url, json=HERE)

    assert response.status_code == 401
    assert outside.asked == []


async def test_the_weather_now_and_by_day(
    app_client: AsyncClient, outside: Outside, headers: dict[str, str]
) -> None:
    outside.answer = WEATHER

    response = await app_client.post(WEATHER_URL, headers=headers, json=HERE)

    assert response.status_code == 200
    body = response.json()
    days = body.pop("days")
    assert body == {
        "time": "2027-01-02T14:30",
        "temperature": 24.2,
        "feels_like": 25.1,
        "humidity": 48,
        "wind_speed": 6.8,
        "code": 45,
        "is_day": True,
    }
    assert [(day["date"], day["high"], day["low"], day["rain_chance"]) for day in days] == [
        ("2027-01-02", 25.3, 14.1, 0),
        ("2027-01-03", 24.0, 13.0, 40),
    ]
    assert days[0]["hours"] == [
        {
            "time": "2027-01-02T23:00",
            "temperature": 18.0,
            "code": 0,
            "is_day": False,
            "rain_chance": 0,
        }
    ]
    assert [hour["time"] for hour in days[1]["hours"]] == ["2027-01-03T00:00"]
    assert (days[0]["sunrise"], days[0]["sunset"]) == ("2027-01-02T06:17", "2027-01-02T17:04")
    # A day on which the sun does not rise.
    assert (days[1]["sunrise"], days[1]["sunset"]) == (None, None)


async def test_the_air_over_the_last_day(
    app_client: AsyncClient, outside: Outside, headers: dict[str, str]
) -> None:
    outside.answer = {"hourly": {"pm2_5": [100.0, None, 81.5], "pm10": [103.0, 110.0, 120.0]}}

    response = await app_client.post(AIR_URL, headers=headers, json=HERE)

    assert response.json() == {"pm2_5": 90.8, "pm10": 111.0}
    assert outside.asked[0].url.params["latitude"] == "22.57"


async def test_air_nobody_measured_is_not_clean_air(
    app_client: AsyncClient, outside: Outside, headers: dict[str, str]
) -> None:
    outside.answer = {"hourly": {"pm2_5": [None], "pm10": [None]}}

    response = await app_client.post(AIR_URL, headers=headers, json=HERE)

    assert response.status_code == 502


async def test_neither_the_exact_place_nor_the_person_leaves_bella(
    app_client: AsyncClient, outside: Outside, headers: dict[str, str], settings: Settings
) -> None:
    outside.answer = WEATHER | {"address": {"city": "Kolkata"}}

    await app_client.post(WEATHER_URL, headers=headers, json=HERE)
    await app_client.post(NAME_URL, headers=headers, json=HERE)

    weather, name = outside.asked
    assert (weather.url.params["latitude"], weather.url.params["longitude"]) == ("22.57", "88.36")
    assert (name.url.params["lat"], name.url.params["lon"]) == ("22.57", "88.36")
    for request in outside.asked:
        assert "authorization" not in request.headers
        assert request.headers["user-agent"] == f"{settings.service_name}/{settings.version}"


async def test_one_answer_does_for_everybody_nearby(
    app_client: AsyncClient, outside: Outside, headers: dict[str, str]
) -> None:
    outside.answer = WEATHER
    first = await app_client.post(WEATHER_URL, headers=headers, json=HERE)

    nearby = {"latitude": 22.5699, "longitude": 88.3601}
    second = await app_client.post(WEATHER_URL, headers=headers, json=nearby)
    assert second.json() == first.json()
    assert len(outside.asked) == 1

    await app_client.post(WEATHER_URL, headers=headers, json={"latitude": 1, "longitude": 1})
    assert len(outside.asked) == 2


@pytest.mark.parametrize(
    ("address", "name", "region"),
    [
        (
            {"suburb": "Bowbazar", "city": "Kolkata", "country": "India"},
            "Bowbazar",
            "Kolkata, India",
        ),
        ({"city": "Kolkata", "country": "India"}, "Kolkata", "India"),
        (
            {"village": "Giethoorn", "municipality": "Steenwijkerland", "country": "Netherlands"},
            "Giethoorn",
            "Steenwijkerland, Netherlands",
        ),
        ({"city": "Singapore", "country": "Singapore"}, "Singapore", ""),
    ],
)
async def test_what_a_place_is_called(
    app_client: AsyncClient,
    outside: Outside,
    headers: dict[str, str],
    address: dict[str, str],
    name: str,
    region: str,
) -> None:
    outside.answer = {"address": address}

    response = await app_client.post(NAME_URL, headers=headers, json=HERE)

    assert response.json() == {"name": name, "region": region}


async def test_the_sea_has_no_name(
    app_client: AsyncClient, outside: Outside, headers: dict[str, str]
) -> None:
    outside.answer = {"error": "Unable to geocode"}

    response = await app_client.post(NAME_URL, headers=headers, json=HERE)

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "place_not_found"


async def test_names_are_asked_for_one_a_second(
    app_client: AsyncClient, outside: Outside, headers: dict[str, str]
) -> None:
    """The condition on which OpenStreetMap's server may be used."""
    outside.answer = {"address": {"city": "Kolkata"}}

    started = time.monotonic()
    for latitude in (10, 20):
        spot = {"latitude": latitude, "longitude": 1}
        assert (await app_client.post(NAME_URL, headers=headers, json=spot)).status_code == 200

    assert time.monotonic() - started >= 1
    assert len(outside.asked) == 2


async def test_finding_a_place_by_name(
    app_client: AsyncClient, outside: Outside, headers: dict[str, str]
) -> None:
    outside.answer = {
        "results": [
            {
                "name": "Birmingham",
                "admin1": "England",
                "country": "United Kingdom",
                "latitude": 52.48142,
                "longitude": -1.89983,
            },
            {"name": "Singapore", "country": "Singapore", "latitude": 1.3, "longitude": 103.9},
        ]
    }

    response = await app_client.post(SEARCH_URL, headers=headers, json={"query": " Birmingham "})

    assert response.json()["items"] == [
        {
            "name": "Birmingham",
            "region": "England, United Kingdom",
            "latitude": 52.48142,
            "longitude": -1.89983,
        },
        {"name": "Singapore", "region": "", "latitude": 1.3, "longitude": 103.9},
    ]
    assert outside.asked[0].url.params["name"] == "birmingham"


async def test_no_place_with_that_name(
    app_client: AsyncClient, outside: Outside, headers: dict[str, str]
) -> None:
    # Open-Meteo leaves the list out.
    outside.answer = {"generationtime_ms": 0.09}

    response = await app_client.post(SEARCH_URL, headers=headers, json={"query": "zzqqxx"})

    assert response.json() == {"items": []}


@pytest.mark.parametrize(
    ("status", "answer"),
    [(503, {}), (429, {"error": True}), (200, {"current": {}}), (200, {"current": None})],
)
async def test_a_service_that_fails_is_asked_again_next_time(
    app_client: AsyncClient,
    outside: Outside,
    headers: dict[str, str],
    status: int,
    answer: dict[str, Any],
) -> None:
    outside.status, outside.answer = status, answer

    response = await app_client.post(WEATHER_URL, headers=headers, json=HERE)
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "provider_error"

    outside.status, outside.answer = 200, WEATHER
    assert (await app_client.post(WEATHER_URL, headers=headers, json=HERE)).status_code == 200


@pytest.mark.parametrize(
    ("url", "body"),
    [
        (WEATHER_URL, {"latitude": 91, "longitude": 0}),
        (WEATHER_URL, {"latitude": 0}),
        (NAME_URL, {"latitude": 0, "longitude": 181}),
        (SEARCH_URL, {"query": " a "}),
        (SEARCH_URL, {"query": "a" * 101}),
    ],
)
async def test_what_cannot_be_a_place_is_refused(
    app_client: AsyncClient,
    outside: Outside,
    headers: dict[str, str],
    url: str,
    body: dict[str, Any],
) -> None:
    assert (await app_client.post(url, headers=headers, json=body)).status_code == 422
    assert outside.asked == []


async def test_places_stay_out_of_the_logs(
    app_client: AsyncClient,
    outside: Outside,
    headers: dict[str, str],
    settings: Settings,
    capsys: pytest.CaptureFixture[str],
) -> None:
    root = logging.getLogger()
    handlers, level = root.handlers, root.level
    configure_logging(settings)
    try:
        outside.answer = WEATHER
        await app_client.post(WEATHER_URL, headers=headers, json=HERE)
        outside.status = 503
        await app_client.post(NAME_URL, headers=headers, json=HERE)
        await app_client.post(SEARCH_URL, headers=headers, json={"query": "Birmingham"})
    finally:
        root.handlers, root.level = handlers, level

    written = capsys.readouterr().out
    assert "tools_request_failed" in written
    for trace in ("22.5", "88.3", "irmingham"):
        assert trace not in written
