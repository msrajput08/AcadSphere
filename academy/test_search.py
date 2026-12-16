import json, os
from unittest.mock import patch
from django.test import TestCase, override_settings
from bs4 import BeautifulSoup
from .models import Publication


@override_settings(ORIGIN="https://academic.example.com", INDEX=False)
class Discoverability(TestCase):
    @patch.dict(os.environ, GSC_TOKEN="fixture-verification")
    def test_canonical_gsc_and_structured_metadata(self):
        for path, kind in [
            ("/simulations/thin-lens-ray-diagram/", "WebApplication"),
            ("/templates/research-paper/", "LearningResource"),
            ("/tools/assignment-requirement-checker/", "WebApplication"),
        ]:
            response = self.client.get(path + "?file=private&tracking=unrelated")
            self.assertIn("noindex", response["X-Robots-Tag"])
            page = BeautifulSoup(response.content, "html.parser")
            canonical = "https://academic.example.com" + path
            self.assertEqual(page.select_one("link[rel=canonical]")["href"], canonical)
            self.assertEqual(
                page.select_one("meta[name=google-site-verification]")["content"],
                "fixture-verification",
            )
            data = json.loads(
                page.select_one('script[type="application/ld+json"]').string
            )
            self.assertEqual(data["mainEntity"]["@type"], kind)
            self.assertEqual(
                data["breadcrumb"]["itemListElement"][-1]["item"], canonical
            )
            self.assertEqual(data["url"], canonical)
            self.assertNotIn("private", data["url"])
        self.assertContains(self.client.get("/robots.txt"), "Disallow: /")
        self.assertContains(self.client.get("/sitemap.xml"), canonical)

    def test_unpublished_pages_leave_collection_metadata(self):
        slug = "/simulations/binomial-distribution/"
        Publication.objects.create(path=slug, active=False)
        resp = self.client.get("/simulations/")
        self.assertNotContains(resp, slug)
        self.assertNotContains(self.client.get("/sitemap.xml"), slug)
        self.assertEqual(self.client.get(slug).status_code, 404)

    def test_every_lab_has_its_own_explanation_and_report_route(self):
        from .registry import pages, lab_questions

        labs = [(path, data) for path, data in pages.items() if data["type"] == "lab"]
        self.assertEqual(len(labs), 87)
        self.assertEqual(set(lab_questions), {data["slug"] for _, data in labs})
        questions = set()
        for path, data in labs:
            soup = BeautifulSoup(
                self.client.get(path + "?v=ignore").content, "html.parser"
            )
            question, answer = data["faq"].split("|")
            self.assertTrue(question.endswith("?"))
            self.assertIn(question, soup.select_one(".tips").get_text())
            self.assertIn(answer, soup.select_one(".tips").get_text())
            self.assertIsNotNone(
                soup.select_one('.tips a[href="/templates/lab-report/"]')
            )
            questions.add(question)
            structured = json.loads(
                soup.select_one('script[type="application/ld+json"]').string
            )
            self.assertEqual(structured["mainEntity"]["description"], data["desc"])
            self.assertTrue(structured["mainEntity"]["isAccessibleForFree"])
        self.assertEqual(len(questions), len(labs))
