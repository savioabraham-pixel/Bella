"""`/tools`: the weather, and the names of places.

POST, although nothing changes: an address with a place in it would end up in the access logs of
everything on the way.
"""

from __future__ import annotations

from fastapi import APIRouter

from app.core.deps import CurrentUser, SettingsDep
from app.modules.tools import service
from app.modules.tools.schemas import (
    AirResponse,
    PlaceList,
    PlaceName,
    PlaceSearch,
    Spot,
    WeatherResponse,
)

router = APIRouter()


@router.post("/weather", response_model=WeatherResponse, summary="The weather, now and this week")
async def read_weather(body: Spot, _: CurrentUser, settings: SettingsDep) -> WeatherResponse:
    return await service.read_weather(settings, body)


@router.post("/air", response_model=AirResponse, summary="Particles in the air")
async def read_air(body: Spot, _: CurrentUser, settings: SettingsDep) -> AirResponse:
    return await service.read_air(settings, body)


@router.post("/geocode", response_model=PlaceName, summary="What a place is called")
async def name_place(body: Spot, _: CurrentUser, settings: SettingsDep) -> PlaceName:
    return await service.name_place(settings, body)


@router.post("/places", response_model=PlaceList, summary="Places with this name")
async def find_places(body: PlaceSearch, _: CurrentUser, settings: SettingsDep) -> PlaceList:
    return PlaceList(items=await service.find_places(settings, body.query))
