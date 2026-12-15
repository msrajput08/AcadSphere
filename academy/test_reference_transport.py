"""Local transport fixtures for reference lookup; no external network requests."""
from io import BytesIO
from unittest.mock import patch
import json
from urllib.error import HTTPError

from django.test import TestCase

from .billing import RejectRedirect


class ReferenceTransport(TestCase):
    def lookup(self, doi="10.1234/example"):
        return self.client.post(
            "/api/doi", {"doi": doi}, content_type="application/json"
        )

    def test_fixed_origin_and_reference_identity(self):
        with patch("academy.views.urllib.request.build_opener") as opener:
            request = opener.return_value.open
            request.return_value = BytesIO(json.dumps({
                "message": {
                    "DOI": "10.1234/EXAMPLE",
                    "title": ["Example paper"],
                    "container-title": ["Example journal"],
                    "unrequested": "ignored",
                }
            }).encode())
            response = self.lookup()
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json(), {
                "DOI": "10.1234/EXAMPLE", "title": "Example paper",
                "container-title": "Example journal",
            })
            opener.assert_called_once_with(RejectRedirect)
            request.assert_called_once_with(
                "https://api.crossref.org/works/10.1234%2Fexample", timeout=7
            )
            self.assertEqual(self.lookup("https://example.invalid").status_code, 400)
            self.assertEqual(request.call_count, 1)
            request.return_value = BytesIO(b'{"message":{"DOI":"10.1234/wrong"}}')
            self.assertEqual(self.lookup().status_code, 400)

    def test_oversize_trailing_data_and_redirect_fail_closed(self):
        with patch("academy.views.urllib.request.build_opener") as opener:
            request = opener.return_value.open
            payload = b'{"message":{"DOI":"10.1234/example"}}'
            request.return_value = BytesIO(payload + b" " * (2000000 - len(payload)) + b"x")
            self.assertEqual(self.lookup().status_code, 400)
            request.side_effect = HTTPError(
                "https://api.crossref.org/works/10.1234%2Fexample",
                302, "Redirect", {}, None
            )
            self.assertEqual(self.lookup().status_code, 503)
            self.assertIsNone(RejectRedirect().redirect_request(
                None, None, 302, "Redirect", {}, "https://example.invalid/"
            ))
