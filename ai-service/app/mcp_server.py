import os
from datetime import date
from typing import Annotated, TypedDict

import httpx
from mcp.server.fastmcp import FastMCP
from pydantic import Field

mcp = FastMCP("Tripora Travel")
Place = Annotated[str, Field(min_length=1, max_length=100)]
People = Annotated[int, Field(ge=1, le=9)]
Money = Annotated[int, Field(ge=0, le=10_000_000)]


class BudgetResult(TypedDict):
    total_inr: int
    remaining_inr: int
    fits_budget: bool


class SearchResult(TypedDict):
    items: list[dict]
    mode: str
    page: int
    error: str
    status: int


def search_result(payload: dict) -> SearchResult:
    return {
        "items": payload.get("items", []),
        "mode": payload.get("mode", ""),
        "page": payload.get("page", 1),
        "error": payload.get("error", ""),
        "status": payload.get("status", 200 if not payload.get("error") else 503),
    }


async def tripora(path: str, *, params=None, payload=None) -> dict:
    base = os.getenv("TRIPORA_API_URL", "http://localhost:5000/api").rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            if payload is None:
                response = await client.get(f"{base}{path}", params=params)
            else:
                response = await client.post(f"{base}{path}", json=payload)
            response.raise_for_status()
            return response.json()
    except httpx.HTTPStatusError as error:
        return {"error": "Tripora could not complete the search.", "status": error.response.status_code}
    except (httpx.RequestError, ValueError):
        return {"error": "Tripora travel data is temporarily unavailable."}


async def search_inventory(category: str, origin: str, destination: str, start: date,
                           people: int, end: date | None = None, travel_class: str = "") -> dict:
    result = await tripora(f"/travel/search/{category}", payload={
        "origin": origin, "destination": destination, "start": start.isoformat(),
        "people": people, "end": end.isoformat() if end else "", "travelClass": travel_class,
    })
    for item in result.get("items", []):
        item.pop("quote", None)
    return search_result(result)


@mcp.tool()
async def search_destinations(query: Annotated[str, Field(max_length=100)] = "",
                              page: Annotated[int, Field(ge=1, le=20)] = 1) -> SearchResult:
    """Find Tripora catalog destinations and their seasonal and cost estimates."""
    return search_result(await tripora("/travel/destinations", params={"q": query, "page": page}))


@mcp.tool()
async def search_attractions(destination: Place) -> SearchResult:
    """Find attractions and nearby places in the Tripora catalog."""
    result = await search_destinations(destination)
    if result["error"]:
        return result
    return search_result({"items": [{"destination": item["name"], "attractions": item["attractions"], "nearby": item["nearby"]}
                                   for item in result["items"]]})


@mcp.tool()
async def search_flights(origin: Place, destination: Place, departure: date,
                         people: People = 1, return_date: date | None = None) -> SearchResult:
    """Compare clearly labelled sandbox flight examples for future dates."""
    return await search_inventory("flight", origin, destination, departure, people, return_date)


@mcp.tool()
async def search_trains(origin: Place, destination: Place, departure: date,
                        people: People = 1, travel_class: str = "") -> SearchResult:
    """Compare clearly labelled sandbox train examples for future dates."""
    return await search_inventory("train", origin, destination, departure, people, travel_class=travel_class)


@mcp.tool()
async def search_buses(origin: Place, destination: Place, departure: date, people: People = 1) -> SearchResult:
    """Compare clearly labelled sandbox bus examples for future dates."""
    return await search_inventory("bus", origin, destination, departure, people)


@mcp.tool()
async def search_hotels(destination: Place, check_in: date, check_out: date, people: People = 1) -> SearchResult:
    """Compare clearly labelled sandbox hotel examples for a date range."""
    return await search_inventory("hotel", "", destination, check_in, people, check_out)


@mcp.tool()
async def get_hotel_details(name: Place, destination: Place, check_in: date,
                            check_out: date, people: People = 1) -> SearchResult:
    """Look up a named demo hotel from a sandbox search for the requested dates."""
    result = await search_hotels(destination, check_in, check_out, people)
    if not result["error"]:
        result["items"] = [item for item in result["items"] if item["label"].casefold() == name.strip().casefold()]
    return result


class WeatherResult(TypedDict):
    location: str
    current: dict
    units: dict
    error: str


@mcp.tool()
async def get_weather(city: Place) -> WeatherResult:
    """Get a current Open-Meteo weather estimate for an Indian city."""
    try:
        async with httpx.AsyncClient(timeout=7) as client:
            places = await client.get("https://geocoding-api.open-meteo.com/v1/search", params={
                "name": city, "count": 8, "countryCode": "IN",
            })
            places.raise_for_status()
            match = next((item for item in places.json().get("results", []) if item.get("country_code") == "IN"), None)
            if match is None:
                return {"location": "", "current": {}, "units": {}, "error": "Indian city not found."}
            response = await client.get("https://api.open-meteo.com/v1/forecast", params={
                "latitude": match["latitude"], "longitude": match["longitude"],
                "current": "temperature_2m,precipitation,weather_code", "timezone": "Asia/Kolkata",
            })
            response.raise_for_status()
            data = response.json()
            return {"location": match["name"], "current": data["current"], "units": data["current_units"], "error": ""}
    except (httpx.HTTPError, ValueError, KeyError):
        return {"location": "", "current": {}, "units": {}, "error": "Weather data is temporarily unavailable."}


class BookingStatus(TypedDict):
    reference: str
    status: str
    mode: str
    error: str


@mcp.tool()
def get_booking_status(reference: Annotated[str, Field(min_length=1, max_length=50)]) -> BookingStatus:
    """Get the status for the demo booking explicitly shared in this request."""
    shared = os.getenv("TRIPORA_BOOKING_REFERENCE")
    status = os.getenv("TRIPORA_BOOKING_STATUS")
    if not shared or not status or shared != reference.strip().upper():
        return {"reference": "", "status": "", "mode": "", "error": "This booking was not shared in the current conversation."}
    return {"reference": shared, "status": status, "mode": "demo", "error": ""}


@mcp.tool()
def calculate_trip_budget(transport_inr: Money, lodging_inr: Money, food_inr: Money,
                          activities_inr: Money, budget_inr: Money) -> BudgetResult:
    """Add whole-trip INR estimates and compare against a whole-trip budget."""
    total = transport_inr + lodging_inr + food_inr + activities_inr
    return {"total_inr": total, "remaining_inr": budget_inr - total, "fits_budget": total <= budget_inr}


if __name__ == "__main__":
    mcp.run(transport="stdio")
