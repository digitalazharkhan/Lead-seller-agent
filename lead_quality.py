"""Lead identity, public contact validation, and safe website health checks."""

from __future__ import annotations

import http.client
import ipaddress
import re
import socket
import ssl
import time
import urllib.parse
import urllib.robotparser
from dataclasses import dataclass
from datetime import datetime, timezone
from functools import lru_cache
from html.parser import HTMLParser
from typing import Callable

import requests

USER_AGENT = "LeadSellerAgent/1.0 (+public business contact research)"
MAX_PAGE_BYTES = 1_048_576
MAX_ROBOTS_BYTES = 262_144
MAX_REDIRECTS = 3
EMAIL_PATTERN = re.compile(r"^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$", re.I)
PLACEHOLDER_DOMAINS = {
    "example.com", "example.net", "example.org", "invalid", "localhost",
    "mailinator.com", "10minutemail.com", "tempmail.com", "guerrillamail.com",
}


@dataclass
class SafeResponse:
    url: str
    status_code: int
    headers: dict[str, str]
    content: bytes

    @property
    def text(self) -> str:
        charset_match = re.search(r"charset=([\w-]+)", self.headers.get("content-type", ""), re.I)
        encoding = charset_match.group(1) if charset_match else "utf-8"
        try:
            return self.content.decode(encoding, errors="replace")
        except LookupError:
            return self.content.decode("utf-8", errors="replace")


class PageParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title = ""
        self.description = ""
        self.viewport = False
        self.text_parts: list[str] = []
        self.links: list[tuple[str, str]] = []
        self._in_title = False
        self._hidden_depth = 0
        self._anchor_href: str | None = None
        self._anchor_text: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = {key.lower(): value or "" for key, value in attrs}
        if tag in {"script", "style", "noscript", "svg"}:
            self._hidden_depth += 1
        if tag == "title":
            self._in_title = True
        if tag == "meta":
            name = values.get("name", "").casefold()
            if name == "viewport":
                self.viewport = bool(values.get("content", "").strip())
            if name == "description" and values.get("content", "").strip():
                self.description = values["content"].strip()
        if tag == "a":
            self._anchor_href = values.get("href") or None
            self._anchor_text = []

    def handle_endtag(self, tag: str) -> None:
        if tag in {"script", "style", "noscript", "svg"} and self._hidden_depth:
            self._hidden_depth -= 1
        if tag == "title":
            self._in_title = False
        if tag == "a" and self._anchor_href:
            self.links.append((self._anchor_href, " ".join(self._anchor_text).strip()))
            self._anchor_href = None
            self._anchor_text = []

    def handle_data(self, data: str) -> None:
        text = " ".join(data.split())
        if not text:
            return
        if self._in_title:
            self.title = f"{self.title} {text}".strip()
        if not self._hidden_depth:
            self.text_parts.append(text)
            if self._anchor_href:
                self._anchor_text.append(text)


def normalize_text(value: object) -> str:
    return " ".join(str(value or "").casefold().split())


def website_domain(value: object) -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    parsed = urllib.parse.urlsplit(text if "://" in text else f"https://{text}")
    host = (parsed.hostname or "").casefold().strip(".")
    return host[4:] if host.startswith("www.") else host


def normalize_phone(value: object, country_code: str = "PK") -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    digits = re.sub(r"\D", "", text)
    if text.startswith("+") and digits.startswith("92"):
        national = digits[2:]
    elif digits.startswith("0092"):
        national = digits[4:]
    elif digits.startswith("92"):
        national = digits[2:]
    elif digits.startswith("0"):
        national = digits[1:]
    elif country_code == "PK":
        national = digits
    else:
        return ""
    if not 9 <= len(national) <= 10:
        return ""
    return f"+92{national}"


def validate_email_format(email: object) -> bool:
    value = str(email or "").strip()
    if len(value) > 254 or not EMAIL_PATTERN.fullmatch(value):
        return False
    domain = value.rsplit("@", 1)[-1].casefold().rstrip(".")
    return not (
        domain in PLACEHOLDER_DOMAINS
        or domain.endswith((".example", ".invalid", ".test", ".localhost"))
        or any(marker in value.casefold() for marker in ("your-email", "example", "domain.com"))
    )


@lru_cache(maxsize=256)
def has_mx_record(domain: str, timeout: float = 4) -> bool:
    """Use a DNS MX lookup; fall back to Google's JSON DNS endpoint if dnspython is absent."""
    try:
        import dns.resolver  # type: ignore[import-not-found]

        answers = dns.resolver.resolve(domain, "MX", lifetime=timeout)
        return bool(answers)
    except ImportError:
        try:
            response = requests.get(
                "https://dns.google/resolve",
                params={"name": domain, "type": "MX"},
                headers={"Accept": "application/dns-json", "User-Agent": USER_AGENT},
                timeout=timeout,
            )
            if response.status_code != 200:
                return False
            payload = response.json()
            return payload.get("Status") == 0 and any(
                record.get("type") == 15 for record in payload.get("Answer", [])
            )
        except (requests.RequestException, ValueError, TypeError):
            return False
    except Exception:
        return False


def validate_email(email: object, source_url: str = "") -> tuple[str, str]:
    value = str(email or "").strip().casefold()
    if not value:
        return "", "not_found"
    if not validate_email_format(value):
        return "", "not_found"
    if not source_url:
        return value, "format_only"
    domain = value.rsplit("@", 1)[-1]
    return value, "verified_source" if has_mx_record(domain) else "not_found"


def _resolve_public(host: str, port: int) -> list[str]:
    try:
        literal = ipaddress.ip_address(host)
        addresses = [str(literal)]
    except ValueError:
        try:
            addresses = list(dict.fromkeys(
                result[4][0]
                for result in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
            ))
        except OSError as error:
            raise socket.gaierror(f"DNS lookup failed for {host}.") from error
    if not addresses:
        raise socket.gaierror(f"DNS lookup failed for {host}.")
    for value in addresses:
        address = ipaddress.ip_address(value)
        if not address.is_global:
            raise ValueError(f"Blocked non-public destination: {host}.")
    return addresses


def _safe_url(value: str) -> tuple[str, str, int, str]:
    if any(ord(char) < 32 for char in value):
        raise ValueError("URL contains invalid control characters.")
    parsed = urllib.parse.urlsplit(value)
    if parsed.scheme.casefold() not in {"http", "https"} or not parsed.hostname:
        raise ValueError("Only public HTTP and HTTPS websites can be checked.")
    if parsed.username or parsed.password:
        raise ValueError("Website URL must not contain credentials.")
    port = parsed.port or (443 if parsed.scheme.casefold() == "https" else 80)
    if port not in {80, 443} or (parsed.scheme.casefold() == "http" and port != 80):
        raise ValueError("Website uses a non-standard port and was not checked.")
    host = parsed.hostname.encode("idna").decode("ascii").casefold()
    path = urllib.parse.quote(parsed.path or "/", safe="/%:@!$&'()*+,;=-._~")
    query = urllib.parse.quote(parsed.query, safe="=&?/:;+,%@!$'()*-._~")
    request_target = path + (f"?{query}" if query else "")
    return parsed.scheme.casefold(), host, port, request_target


def safe_fetch(url: str, max_bytes: int = MAX_PAGE_BYTES) -> SafeResponse:
    current = url
    for redirect_number in range(MAX_REDIRECTS + 1):
        scheme, host, port, target = _safe_url(current)
        addresses = _resolve_public(host, port)
        last_error: OSError | None = None
        response: http.client.HTTPResponse | None = None
        connection: socket.socket | None = None
        for address in addresses:
            try:
                connection = socket.create_connection((address, port), timeout=3)
                connection.settimeout(7)
                if scheme == "https":
                    connection = ssl.create_default_context().wrap_socket(
                        connection, server_hostname=host
                    )
                host_header = host if port in {80, 443} else f"{host}:{port}"
                request = (
                    f"GET {target} HTTP/1.1\r\n"
                    f"Host: {host_header}\r\n"
                    f"User-Agent: {USER_AGENT}\r\n"
                    "Accept: text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.5\r\n"
                    "Accept-Encoding: identity\r\n"
                    "Connection: close\r\n\r\n"
                ).encode("ascii")
                connection.sendall(request)
                response = http.client.HTTPResponse(connection)
                response.begin()
                break
            except OSError as error:
                last_error = error
                if connection is not None:
                    connection.close()
                connection = None
        if response is None or connection is None:
            if last_error:
                raise last_error
            raise OSError("Could not connect to website.")
        headers = {key.casefold(): value for key, value in response.getheaders()}
        status = response.status
        body = response.read(max_bytes + 1)[:max_bytes]
        response.close()
        connection.close()
        if status in {301, 302, 303, 307, 308} and headers.get("location"):
            if redirect_number >= MAX_REDIRECTS:
                raise requests.TooManyRedirects("Website exceeded the redirect limit.")
            current = urllib.parse.urljoin(current, headers["location"])
            continue
        return SafeResponse(current, status, headers, body)
    raise requests.TooManyRedirects("Website exceeded the redirect limit.")


def robots_allows(url: str, fetcher: Callable[..., SafeResponse] = safe_fetch) -> bool:
    scheme, host, port, _ = _safe_url(url)
    origin = f"{scheme}://{host}" + (f":{port}" if port not in {80, 443} else "")
    try:
        response = fetcher(f"{origin}/robots.txt", max_bytes=MAX_ROBOTS_BYTES)
    except (OSError, requests.RequestException, ValueError):
        return False
    if response.status_code == 404:
        return True
    if response.status_code != 200:
        return 400 <= response.status_code < 500
    parser = urllib.robotparser.RobotFileParser()
    parser.parse(response.text.splitlines())
    return parser.can_fetch("LeadSellerAgent", url)


def _contact_url(base_url: str, page: PageParser) -> str | None:
    origin = urllib.parse.urlsplit(base_url)
    for href, label in page.links:
        candidate = urllib.parse.urljoin(base_url, href)
        parsed = urllib.parse.urlsplit(candidate)
        if parsed.scheme not in {"http", "https"} or parsed.hostname != origin.hostname:
            continue
        if "contact" in f"{href} {label}".casefold():
            return candidate
    return None


def _issue_result(statuses: list[str], details: dict[str, str], elapsed: float) -> dict:
    priorities = {
        "not_loading": 100, "ssl_error": 98, "http_error": 95,
        "parked_or_placeholder": 90, "broken_contact_page": 86,
        "blank_or_thin_content": 82, "slow": 74,
        "no_title_or_meta": 68, "not_mobile_friendly": 62, "outdated": 55,
    }
    status = max(statuses, key=lambda value: priorities.get(value, 0), default="ok")
    opportunities = {
        "not_loading": "Website repair and uptime recovery",
        "ssl_error": "SSL certificate repair",
        "http_error": "Website error repair",
        "parked_or_placeholder": "Replace the parked or placeholder website",
        "broken_contact_page": "Repair the contact page and lead capture",
        "blank_or_thin_content": "Website redesign and content development",
        "slow": "Website speed optimization",
        "no_title_or_meta": "On-page SEO and metadata setup",
        "not_mobile_friendly": "Mobile-responsive website improvements",
        "outdated": "HTTPS and website content updates",
    }
    ordered_details = [details[key] for key in priorities if key in details]
    issue = "; ".join(ordered_details) if ordered_details else "No problems found"
    return {
        "website_status": status,
        "website_issues": statuses,
        "issue": issue,
        "service_opportunity": opportunities.get(status, "No immediate website service identified"),
        "priority_score": priorities.get(status, 0),
        "website_checked_at": datetime.now(timezone.utc).isoformat(),
        "website_load_seconds": round(elapsed, 2),
    }


def check_website(
    url: str,
    *,
    fetcher: Callable[..., SafeResponse] | None = None,
    robots_checker: Callable[[str], bool] | None = None,
    now_year: int | None = None,
) -> dict:
    fetch = fetcher or safe_fetch
    allows = robots_checker or (lambda target: robots_allows(target, fetch))
    started = time.monotonic()
    try:
        if not allows(url):
            return _issue_result(["not_loading"], {"not_loading": "Website check skipped because robots.txt did not allow access."}, time.monotonic() - started)
        response = fetch(url, max_bytes=MAX_PAGE_BYTES)
    except ssl.SSLCertVerificationError:
        return _issue_result(["ssl_error"], {"ssl_error": "Website SSL certificate could not be verified."}, time.monotonic() - started)
    except ssl.SSLError:
        return _issue_result(["ssl_error"], {"ssl_error": "Website SSL connection failed."}, time.monotonic() - started)
    except (socket.gaierror, TimeoutError, ConnectionError, OSError, requests.RequestException, ValueError) as error:
        if isinstance(error, (TimeoutError, socket.timeout, requests.Timeout)):
            detail = "Site did not load (timeout after 10s)"
        elif isinstance(error, socket.gaierror):
            detail = "Site did not load (DNS lookup failed)"
        elif isinstance(error, ValueError) and "Blocked non-public" in str(error):
            detail = "Website check blocked because the address is not public"
        else:
            detail = f"Site did not load ({error.__class__.__name__})"
        return _issue_result(["not_loading"], {"not_loading": detail}, time.monotonic() - started)

    elapsed = time.monotonic() - started
    statuses: list[str] = []
    details: dict[str, str] = {}
    if response.status_code >= 400:
        statuses.append("http_error")
        details["http_error"] = f"Website returned HTTP {response.status_code}"
        return _issue_result(statuses, details, elapsed)

    content_type = response.headers.get("content-type", "").casefold()
    if content_type and not any(kind in content_type for kind in ("html", "text", "xhtml")):
        parser = PageParser()
    else:
        parser = PageParser()
    parser.feed(response.text)
    visible_text = " ".join(parser.text_parts)
    low_text = visible_text.casefold()
    placeholder_terms = ("domain for sale", "website coming soon", "under construction", "parked free", "buy this domain")
    if any(term in low_text for term in placeholder_terms):
        statuses.append("parked_or_placeholder")
        details["parked_or_placeholder"] = "Homepage contains parked or placeholder wording"
    if len(visible_text.strip()) < 80:
        statuses.append("blank_or_thin_content")
        details["blank_or_thin_content"] = "Home page has almost no content"
    if not parser.title.strip() and not parser.description.strip():
        statuses.append("no_title_or_meta")
        details["no_title_or_meta"] = "Home page has no title or meta description"
    if not parser.viewport:
        statuses.append("not_mobile_friendly")
        details["not_mobile_friendly"] = "No mobile viewport tag"
    if urllib.parse.urlsplit(response.url).scheme != "https":
        statuses.append("outdated")
        details["outdated"] = "Website does not use HTTPS"
    current_year = now_year or datetime.now(timezone.utc).year
    years = [int(year) for year in re.findall(r"(?:copyright|©)[^0-9]{0,20}(20\d{2})", visible_text, re.I)]
    if years and min(years) <= current_year - 5 and "outdated" not in statuses:
        statuses.append("outdated")
        details["outdated"] = f"Copyright notice is outdated ({min(years)})"
    if elapsed > 5:
        statuses.append("slow")
        details["slow"] = f"Home page took {elapsed:.1f}s to load (over 5s)"

    contact = _contact_url(response.url, parser)
    if contact and allows(contact):
        try:
            contact_response = fetch(contact, max_bytes=MAX_PAGE_BYTES)
            if contact_response.status_code >= 400:
                statuses.append("broken_contact_page")
                details["broken_contact_page"] = f"Contact page returned HTTP {contact_response.status_code}"
        except (OSError, requests.RequestException, ValueError):
            statuses.append("broken_contact_page")
            details["broken_contact_page"] = "Contact page could not be loaded"
    return _issue_result(statuses, details, elapsed)


def check_public_email(email: str, source_url: str) -> tuple[str, str]:
    """Require both a public source and a working MX record for verified_source."""
    if not source_url:
        return "", "not_found"
    return validate_email(email, source_url)


def lead_fingerprints(lead: dict) -> set[str]:
    name = normalize_text(lead.get("name") or lead.get("restaurant") or lead.get("title"))
    location = normalize_text(lead.get("location") or lead.get("address") or lead.get("city"))
    keys: set[str] = set()
    if name and location:
        keys.add(f"name-location:{name}|{location}")
    domain = website_domain(lead.get("website") or lead.get("website_url") or lead.get("url"))
    if domain:
        keys.add(f"domain:{domain}")
    phone = normalize_phone(lead.get("phone"), "PK")
    if phone:
        keys.add(f"phone:{phone}")
    return keys


def is_placeholder_email(email: str) -> bool:
    return not validate_email_format(email)
