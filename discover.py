#!/usr/bin/env python3
"""Discover named Lahore-area businesses from OpenStreetMap via Overpass."""

import argparse
import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path

import requests

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
HEADERS = {"User-Agent": "LeadSellerAgent/1.0 (educational project)"}
DEFAULT_CITY = "Lahore"
OUTPUT_FILE = "leads_all_lahore.json"
REQUEST_TIMEOUT = 120
MAX_ATTEMPTS = 4
REQUEST_DELAY_SECONDS = 2
RETRY_DELAY_SECONDS = 2

CATEGORIES = [
    ("restaurant", "amenity", "restaurant"),
    ("cafe", "amenity", "cafe"),
    ("fast_food", "amenity", "fast_food"),
    ("hotel", "tourism", "hotel"),
    ("clinic", "amenity", "clinic"),
    ("doctors", "amenity", "doctors"),
    ("dentist", "amenity", "dentist"),
    ("pharmacy", "amenity", "pharmacy"),
    ("hospital", "amenity", "hospital"),
    ("school", "amenity", "school"),
    ("college", "amenity", "college"),
    ("gym", "leisure", "fitness_centre"),
    ("beauty_salon", "shop", "beauty"),
    ("hairdresser", "shop", "hairdresser"),
    ("supermarket", "shop", "supermarket"),
    ("shop", "shop", None),
    ("bakery", "shop", "bakery"),
    ("estate_agent", "office", "estate_agent"),
    ("car_repair", "shop", "car_repair"),
    ("lawyer", "office", "lawyer"),
    ("office", "office", None),
    ("bank", "amenity", "bank"),
    ("travel_agency", "shop", "travel_agency"),
    ("travel_agency", "office", "travel_agent"),
]
CATEGORY_NAMES = tuple(dict.fromkeys(category for category, _, _ in CATEGORIES))
CATEGORY_GROUPS = {
    "clinic": {"clinic", "doctors", "dentist"},
}


def build_query(city: str, key: str, value: str | None) -> str:
    escaped_city = city.replace("\\", "\\\\").replace('"', '\\"')
    tag_filter = f'["{key}"]' if value is None else f'["{key}"="{value}"]'
    return (
        '[out:json][timeout:90];\n'
        f'area["name"="{escaped_city}"]["boundary"="administrative"]->.searchArea;\n'
        f'nwr{tag_filter}(area.searchArea);\n'
        "out center tags;"
    )


def fetch_category(category: str, city: str, key: str, value: str | None) -> dict:
    query = build_query(city, key, value)
    for attempt in range(MAX_ATTEMPTS):
        try:
            response = requests.post(
                OVERPASS_URL,
                data={"data": query},
                headers=HEADERS,
                timeout=REQUEST_TIMEOUT,
            )
            if response.status_code == 200:
                return response.json()
            status = response.status_code
            retry_after = response.headers.get("Retry-After")
            delay = RETRY_DELAY_SECONDS * (2**attempt)
            if status == 429 and retry_after:
                try:
                    delay = max(delay, float(retry_after))
                except ValueError:
                    pass
        except requests.Timeout:
            status = "timeout"
            delay = RETRY_DELAY_SECONDS * (2**attempt)
        except requests.RequestException as error:
            status = error.__class__.__name__
            delay = RETRY_DELAY_SECONDS * (2**attempt)

        if attempt + 1 < MAX_ATTEMPTS:
            print(f"Overpass {category} for {city} returned {status}; retrying.")
            time.sleep(delay)

    raise RuntimeError(f"Overpass request failed for category {category} in {city} ({status}).")


def _location(tags: dict, element: dict, city: str) -> str:
    full_address = (tags.get("addr:full") or "").strip()
    if full_address:
        return full_address

    address_parts = [
        tags.get("addr:housenumber"),
        tags.get("addr:street"),
        tags.get("addr:suburb"),
        tags.get("addr:postcode"),
    ]
    address = ", ".join(part.strip() for part in address_parts if isinstance(part, str) and part.strip())
    if address:
        return address

    coordinates = element.get("center", element)
    latitude = coordinates.get("lat")
    longitude = coordinates.get("lon")
    if isinstance(latitude, (int, float)) and isinstance(longitude, (int, float)):
        return f"{latitude:.5f},{longitude:.5f}"
    return city


def extract_leads(
    elements: list[dict],
    category: str,
    city: str = DEFAULT_CITY,
    discovered_on: str | None = None,
) -> list[dict]:
    date = discovered_on or datetime.now(timezone.utc).date().isoformat()
    unique: dict[tuple[str, str], dict] = {}
    for element in elements:
        tags = element.get("tags") or {}
        name = (tags.get("name") or "").strip()
        if not name:
            continue

        website = (tags.get("website") or tags.get("contact:website") or "").strip()
        if website and not re.match(r"^https?://", website, re.IGNORECASE):
            website = f"https://{website}"
        location = _location(tags, element, city)
        key = (name.casefold(), location.casefold())
        lead = {
            "name": name,
            "category": category,
            "city": city,
            "location": location,
            "website": website,
            "phone": (tags.get("phone") or tags.get("contact:phone") or "").strip(),
            "address": (tags.get("addr:street") or "").strip(),
            "source": "OpenStreetMap",
            "date": date,
        }
        existing = unique.get(key)
        if existing is None:
            unique[key] = lead
        else:
            for field in ("website", "phone", "address"):
                if not existing[field] and lead[field]:
                    existing[field] = lead[field]
    return list(unique.values())


def output_path(city: str) -> Path:
    if city.casefold() == DEFAULT_CITY.casefold():
        return Path(OUTPUT_FILE)
    city_slug = re.sub(r"[^a-z0-9]+", "_", city.casefold()).strip("_") or "city"
    return Path(f"leads_all_{city_slug}.json")


def discover(
    city: str = DEFAULT_CITY,
    destination: Path | None = None,
    category: str | None = None,
) -> list[dict]:
    city = city.strip()
    if not re.fullmatch(r"[\w][\w .,'-]{0,119}", city, re.UNICODE):
        raise ValueError("City must contain 1 to 120 characters.")
    if category is not None and category not in CATEGORY_NAMES:
        raise ValueError("Category is not supported.")

    leads_by_location: dict[tuple[str, str], dict] = {}
    selected_categories = (
        CATEGORY_GROUPS.get(category, {category}) if category else None
    )
    categories = [
        item for item in CATEGORIES
        if selected_categories is None or item[0] in selected_categories
    ]
    for index, (category_name, key, value) in enumerate(categories):
        print(f"Overpass: discovering {category_name} in {city}.")
        data = fetch_category(category_name, city, key, value)
        for lead in extract_leads(data.get("elements", []), category_name, city):
            unique_key = (lead["name"].casefold(), lead["location"].casefold())
            existing = leads_by_location.get(unique_key)
            if existing is None:
                leads_by_location[unique_key] = lead
            else:
                for field in ("website", "phone", "address"):
                    if not existing[field] and lead[field]:
                        existing[field] = lead[field]
        if index + 1 < len(categories):
            time.sleep(REQUEST_DELAY_SECONDS)

    leads = list(leads_by_location.values())
    output = destination or output_path(city)
    output.write_text(json.dumps(leads, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Saved {len(leads)} unique businesses to {output}.")
    return leads


def main() -> None:
    parser = argparse.ArgumentParser(description="Discover businesses using OpenStreetMap.")
    parser.add_argument("city", nargs="?", default=DEFAULT_CITY, help="City name (default: Lahore).")
    parser.add_argument("--category", choices=CATEGORY_NAMES, help="Discover one category only.")
    args = parser.parse_args()
    discover(args.city, category=args.category)


if __name__ == "__main__":
    main()
