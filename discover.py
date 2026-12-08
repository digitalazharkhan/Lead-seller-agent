#!/usr/bin/env python3
"""Discover named Lahore-area businesses from OpenStreetMap via Overpass."""

import argparse
import json
import os
import re
import sqlite3
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

import requests

from lead_quality import (
    check_public_email,
    check_website,
    lead_fingerprints,
    normalize_phone,
)

OVERPASS_URL = os.environ.get(
    "LEAD_SELLER_OVERPASS_URL", "https://overpass-api.de/api/interpreter"
)
HEADERS = {"User-Agent": "LeadSellerAgent/1.0 (educational project)"}
DEFAULT_CITY = "Lahore"
OUTPUT_FILE = "leads_all_lahore.json"
REQUEST_TIMEOUT = 120
MAX_ATTEMPTS = 4
REQUEST_DELAY_SECONDS = 2
RETRY_DELAY_SECONDS = 2
SEEN_INDEX_FILE = ".lead_seen_index.json"
LAHORE_AREAS = (
    "Gulberg", "DHA", "Johar Town", "Model Town", "Wapda Town",
    "Bahria Town", "Iqbal Town", "Township", "Cantt",
)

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


def build_query(city: str, key: str, value: str | None, area: str | None = None) -> str:
    searched_location = area or city
    escaped_location = searched_location.replace("\\", "\\\\").replace('"', '\\"')
    tag_filter = f'["{key}"]' if value is None else f'["{key}"="{value}"]'
    return (
        '[out:json][timeout:90];\n'
        f'area["name"="{escaped_location}"]->.searchArea;\n'
        f'nwr{tag_filter}(area.searchArea);\n'
        "out center tags;"
    )


def fetch_category(
    category: str,
    city: str,
    key: str,
    value: str | None,
    area: str | None = None,
) -> dict:
    query = build_query(city, key, value, area)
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
    area: str | None = None,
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
        location = tags.get("addr:suburb") or area or _location(tags, element, city)
        osm_type = element.get("type", "node")
        osm_id = element.get("id")
        source_url = f"https://www.openstreetmap.org/{osm_type}/{osm_id}" if osm_id else "https://www.openstreetmap.org/"
        email = (tags.get("email") or tags.get("contact:email") or "").strip().casefold()
        phone = (tags.get("phone") or tags.get("contact:phone") or "").strip()
        key = (name.casefold(), location.casefold())
        lead = {
            "name": name,
            "category": category,
            "city": city,
            "location": location,
            "website": website,
            "phone": normalize_phone(phone),
            "phone_status": "verified_source" if normalize_phone(phone) else "not_found",
            "phone_source": "OpenStreetMap" if normalize_phone(phone) else "",
            "phone_source_url": source_url if normalize_phone(phone) else "",
            "email": email,
            "email_status": "format_only" if email else "not_found",
            "email_source": "OpenStreetMap" if email else "",
            "email_source_url": source_url if email else "",
            "source_url": source_url,
            "address": (tags.get("addr:street") or "").strip(),
            "source": "OpenStreetMap",
            "date": date,
        }
        if not website:
            lead.update({
                "website_status": "not_found",
                "issue": "No website found",
                "website_issues": ["no_website"],
                "service_opportunity": "New website",
                "priority_score": 75,
            })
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


def _read_lead_file(path: Path) -> list[dict]:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    if isinstance(payload, list):
        return [lead for lead in payload if isinstance(lead, dict)]
    if isinstance(payload, dict):
        return next((value for value in payload.values() if isinstance(value, list)), [])
    return []


def _load_seen_index(root: Path) -> dict:
    path = root / SEEN_INDEX_FILE
    if not path.exists():
        return {"fingerprints": [], "searched_areas": [], "search_round": 0}
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise RuntimeError(f"Could not read persistent lead index {path.name}: {error}") from error
    if not isinstance(value, dict):
        raise RuntimeError("Persistent lead index must contain a JSON object.")
    value.setdefault("fingerprints", [])
    value.setdefault("searched_areas", [])
    value.setdefault("search_round", 0)
    return value


def _write_json_atomic(path: Path, payload: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            json.dump(payload, file, indent=2, ensure_ascii=False)
            file.flush()
            os.fsync(file.fileno())
        os.replace(temporary_name, path)
    except Exception:
        try:
            os.unlink(temporary_name)
        except OSError:
            pass
        raise


def _choose_area(city: str, requested_area: str | None, index: dict) -> str | None:
    if requested_area:
        if not re.fullmatch(r"[\w][\w .,'-]{0,119}", requested_area, re.UNICODE):
            raise ValueError("Area must contain 1 to 120 characters.")
        return requested_area.strip()
    if city.casefold() != DEFAULT_CITY.casefold():
        return None
    searched = set(index["searched_areas"])
    for area in LAHORE_AREAS:
        if f"{city.casefold()}::{area.casefold()}" not in searched:
            return area
    index["search_round"] = int(index["search_round"]) + 1
    index["searched_areas"] = [
        key for key in index["searched_areas"]
        if not key.startswith(f"{city.casefold()}::")
    ]
    return LAHORE_AREAS[0]


def _existing_fingerprints(root: Path, database_path: Path | None) -> set[str]:
    fingerprints: set[str] = set()
    for path in root.glob("leads*.json"):
        for lead in _read_lead_file(path):
            fingerprints.update(lead_fingerprints(lead))
    if database_path is None or not database_path.exists():
        return fingerprints
    try:
        connection = sqlite3.connect(database_path, timeout=5)
        try:
            columns = {row[1] for row in connection.execute("PRAGMA table_info(prospects)")}
            if columns:
                rows = connection.execute(
                    "SELECT name, city, phone, website_url FROM prospects"
                ).fetchall()
                for name, city, phone, website in rows:
                    fingerprints.update(lead_fingerprints({
                        "name": name, "city": city, "phone": phone, "website_url": website,
                    }))
        finally:
            connection.close()
    except sqlite3.Error as error:
        raise RuntimeError(f"Could not check existing SQLite prospects: {error}") from error
    return fingerprints


def _enrich_lead(lead: dict) -> dict:
    website = lead.get("website", "")
    if website:
        lead.update(check_website(website))
    else:
        lead.update({
            "website_status": "not_found",
            "issue": "No website found",
            "website_issues": ["no_website"],
            "service_opportunity": "New website",
            "priority_score": 75,
        })
    phone = normalize_phone(lead.get("phone"))
    lead["phone"] = phone
    lead["phone_status"] = "verified_source" if phone and lead.get("phone_source_url") else "not_found"
    if not lead["phone_status"]:
        lead["phone_source"] = ""
        lead["phone_source_url"] = ""
    email = str(lead.get("email") or "").strip()
    source_url = str(lead.get("email_source_url") or "")
    if email and source_url:
        lead["email"], lead["email_status"] = check_public_email(email, source_url)
    else:
        lead["email"], lead["email_status"] = "", "not_found"
    if not lead["email"]:
        lead["email_source"] = ""
        lead["email_source_url"] = ""
    return lead


def discover(
    city: str = DEFAULT_CITY,
    destination: Path | None = None,
    category: str | None = None,
    area: str | None = None,
    database_path: Path | None = None,
) -> list[dict]:
    city = city.strip()
    if not re.fullmatch(r"[\w][\w .,'-]{0,119}", city, re.UNICODE):
        raise ValueError("City must contain 1 to 120 characters.")
    if category is not None and category not in CATEGORY_NAMES:
        raise ValueError("Category is not supported.")

    output = destination.resolve() if destination is not None else None
    root = output.parent if output is not None else Path.cwd()
    index = _load_seen_index(root)
    area = _choose_area(city, area, index)

    leads_by_location: dict[tuple[str, str], dict] = {}
    selected_categories = (
        CATEGORY_GROUPS.get(category, {category}) if category else None
    )
    categories = [
        item for item in CATEGORIES
        if selected_categories is None or item[0] in selected_categories
    ]
    for category_index, (category_name, key, value) in enumerate(categories):
        print(f"Overpass: discovering {category_name} in {city}.")
        data = fetch_category(category_name, city, key, value, area)
        for lead in extract_leads(data.get("elements", []), category_name, city, area=area):
            unique_key = (lead["name"].casefold(), lead["location"].casefold())
            existing = leads_by_location.get(unique_key)
            if existing is None:
                leads_by_location[unique_key] = lead
            else:
                for field in ("website", "phone", "address"):
                    if not existing[field] and lead[field]:
                        existing[field] = lead[field]
        if category_index + 1 < len(categories):
            time.sleep(REQUEST_DELAY_SECONDS)

    all_known = _existing_fingerprints(root, database_path)
    all_known.update(value for value in index["fingerprints"] if isinstance(value, str))
    new_leads: list[dict] = []
    skipped = 0
    for lead in leads_by_location.values():
        identities = lead_fingerprints(lead)
        if identities.intersection(all_known):
            skipped += 1
            continue
        lead = _enrich_lead(lead)
        new_leads.append(lead)
        all_known.update(identities)

    output = output or (root / output_path(city))
    old_output = _read_lead_file(output)
    merged = old_output + new_leads
    _write_json_atomic(output, merged)
    index["fingerprints"] = sorted(all_known)
    area_key = f"{city.casefold()}::{(area or city).casefold()}"
    if area_key not in index["searched_areas"]:
        index["searched_areas"].append(area_key)
    _write_json_atomic(root / SEEN_INDEX_FILE, index)
    print(
        f"{len(new_leads)} new, {skipped} skipped as already known. "
        f"Saved {len(merged)} total records to {output.name} (area: {area or city})."
    )
    return new_leads


def main() -> None:
    parser = argparse.ArgumentParser(description="Discover businesses using OpenStreetMap.")
    parser.add_argument("city", nargs="?", default=DEFAULT_CITY, help="City name (default: Lahore).")
    parser.add_argument("--category", choices=CATEGORY_NAMES, help="Discover one category only.")
    parser.add_argument("--area", help="Search a specific area; Lahore chooses an unsearched zone by default.")
    parser.add_argument("--db", type=Path, help="SQLite database to check for existing prospects.")
    args = parser.parse_args()
    discover(args.city, category=args.category, area=args.area, database_path=args.db)


if __name__ == "__main__":
    main()
