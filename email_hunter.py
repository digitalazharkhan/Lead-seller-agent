#!/usr/bin/env python3
"""Find and validate publicly listed business email addresses."""

import json
import re
from pathlib import Path
from urllib.parse import urlsplit

from lead_quality import (
    PageParser,
    check_public_email,
    normalize_phone,
    robots_allows,
    safe_fetch,
    validate_email,
)

FILE_NAME = "leads_restaurant_lahore.json"
EMAIL_PATTERN = re.compile(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.I)


def public_email_sources(website: str) -> dict[str, str]:
    if not website:
        return {}
    target = website if urlsplit(website).scheme else f"https://{website}"
    try:
        if not robots_allows(target):
            return {}
        response = safe_fetch(target)
    except Exception:
        return {}
    if response.status_code != 200:
        return {}

    parser = PageParser()
    parser.feed(response.text)
    pages = [(response.url, response.text)]
    for href, label in parser.links:
        if "contact" not in f"{href} {label}".casefold():
            continue
        from urllib.parse import urljoin

        contact_url = urljoin(response.url, href)
        if urlsplit(contact_url).hostname != urlsplit(response.url).hostname:
            continue
        try:
            if not robots_allows(contact_url):
                continue
            contact_response = safe_fetch(contact_url)
        except Exception:
            continue
        if contact_response.status_code == 200:
            pages.append((contact_response.url, contact_response.text))
        break

    found: dict[str, str] = {}
    for source_url, content in pages:
        for candidate in EMAIL_PATTERN.findall(content):
            email, status = validate_email(candidate, source_url)
            if status == "verified_source" and email:
                found.setdefault(email, source_url)
    return found


def hunt_emails(file_path: Path | str = FILE_NAME) -> dict[str, int]:
    path = Path(file_path)
    with path.open(encoding="utf-8") as file:
        leads = json.load(file)
    if isinstance(leads, dict):
        leads = next((value for value in leads.values() if isinstance(value, list)), [])
    if not isinstance(leads, list):
        raise ValueError(f"{path.name} must contain a list of lead records.")

    found_count = 0
    scanned_count = 0
    for lead in leads:
        if not isinstance(lead, dict):
            continue
        scanned_count += 1
        existing_email = str(lead.get("email") or "").strip().casefold()
        existing_source = str(lead.get("email_source_url") or "").strip()
        verified_email = ""
        if existing_email and existing_source:
            verified_email, status = check_public_email(existing_email, existing_source)
            if status == "verified_source":
                lead["email"] = verified_email
                lead["email_status"] = status
                lead.setdefault("email_source", "OpenStreetMap" if "openstreetmap.org" in existing_source else "Website")
                lead["email_sources"] = [{"email": verified_email, "source_url": existing_source}]
                found_count += 1
                continue
            lead["email_candidate"] = existing_email
            lead["email"] = ""
        elif existing_email:
            candidate, status = validate_email(existing_email)
            if status == "format_only":
                lead["email"] = candidate
                lead["email_status"] = "format_only"
            else:
                lead["email_candidate"] = existing_email
                lead["email"] = ""

        sources = public_email_sources(str(lead.get("website") or ""))
        if sources:
            lead["all_emails"] = sorted(sources)
            lead["email"] = sorted(sources)[0]
            lead["email_source"] = "Website"
            lead["email_source_url"] = sources[lead["email"]]
            lead["email_sources"] = [
                {"email": email, "source_url": source_url}
                for email, source_url in sorted(sources.items())
            ]
            lead["email_status"] = "verified_source"
            found_count += 1
        elif not lead.get("email"):
            lead["email"] = ""
            lead["email_status"] = "not_found"
            lead["email_source"] = ""
            lead["email_source_url"] = ""
            lead["email_sources"] = []

        raw_phone = lead.get("phone")
        normalized = normalize_phone(raw_phone)
        if normalized and lead.get("phone_source_url"):
            lead["phone"] = normalized
            lead["phone_status"] = "verified_source"
        elif not raw_phone:
            lead["phone"] = ""
            lead["phone_status"] = "not_found"
        print(f"{lead.get('name') or 'Unknown'}: {lead.get('email') or 'not found'}")

    path.write_text(json.dumps(leads, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"{found_count} leads with sourced email, {scanned_count} leads checked.")
    return {"found": found_count, "scanned": scanned_count}


if __name__ == "__main__":
    hunt_emails()
