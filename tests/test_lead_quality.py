import socket
import ssl
import unittest
from unittest.mock import patch

import requests

from lead_quality import check_website, normalize_phone, validate_email


class FakeResponse:
    def __init__(self, status_code=200, text="", headers=None, url="https://example.test/"):
        self.status_code = status_code
        self.content = text.encode()
        self.headers = headers or {"content-type": "text/html; charset=utf-8"}
        self.url = url

    @property
    def text(self):
        return self.content.decode()


class LeadQualityTests(unittest.TestCase):
    def check(self, fetcher):
        return check_website(
            "https://example.test/",
            fetcher=fetcher,
            robots_checker=lambda _url: True,
            now_year=2026,
        )

    def test_timeout_has_clear_issue(self):
        result = self.check(lambda *_args, **_kwargs: (_ for _ in ()).throw(requests.Timeout()))
        self.assertEqual(result["website_status"], "not_loading")
        self.assertIn("timeout after 10s", result["issue"])

    def test_http_503_is_reported(self):
        result = self.check(lambda *_args, **_kwargs: FakeResponse(503))
        self.assertEqual(result["website_status"], "http_error")
        self.assertEqual(result["issue"], "Website returned HTTP 503")

    def test_blank_home_page_is_reported(self):
        result = self.check(lambda *_args, **_kwargs: FakeResponse(text=""))
        self.assertIn("blank_or_thin_content", result["website_issues"])
        self.assertIn("Home page has almost no content", result["issue"])

    def test_ssl_failure_is_reported(self):
        result = self.check(lambda *_args, **_kwargs: (_ for _ in ()).throw(ssl.SSLError("bad cert")))
        self.assertEqual(result["website_status"], "ssl_error")
        self.assertIn("SSL", result["issue"])

    def test_missing_viewport_tag_is_reported(self):
        html = "<title>Local business</title><meta name='description' content='A local business site'>" + "Useful business information " * 8
        result = self.check(lambda *_args, **_kwargs: FakeResponse(text=html))
        self.assertEqual(result["website_status"], "not_mobile_friendly")
        self.assertEqual(result["issue"], "No mobile viewport tag")

    def test_phone_is_normalized_and_length_checked(self):
        self.assertEqual(normalize_phone("0300 123 4567"), "+923001234567")
        self.assertEqual(normalize_phone("+92 42 12345678"), "+924212345678")
        self.assertEqual(normalize_phone("555-0100"), "")

    def test_email_requires_public_format_and_mx(self):
        with patch("lead_quality.has_mx_record", return_value=True):
            self.assertEqual(
                validate_email("contact@business.pk", "https://business.pk/contact"),
                ("contact@business.pk", "verified_source"),
            )
        self.assertEqual(validate_email("hello@example.com", "https://business.pk"), ("", "not_found"))
        self.assertEqual(validate_email("not-an-email", "https://business.pk"), ("", "not_found"))

    def test_robots_failure_is_not_a_permission_to_fetch(self):
        called = False

        def fetcher(*_args, **_kwargs):
            nonlocal called
            called = True
            return FakeResponse()

        result = check_website(
            "https://example.test/", fetcher=fetcher, robots_checker=lambda _url: False,
        )
        self.assertFalse(called)
        self.assertIn("robots.txt", result["issue"])


if __name__ == "__main__":
    unittest.main()
