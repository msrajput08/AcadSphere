import json
import math

from django.conf import settings
from django.test import SimpleTestCase

from .chemistry import compute, parse, ELEMENTS
from .convert_service import local


class ChemistryStudy(SimpleTestCase):
    def test_all_symbols_match_the_pinned_mass_source(self):
        values = json.loads((settings.BASE_DIR / "web/elements.json").read_text())
        self.assertEqual(len(values), 118)
        for number, row in enumerate(values, 1):
            n, symbol, name, mass = row
            with self.subTest(symbol=symbol):
                self.assertEqual(n, number)
                self.assertEqual(ELEMENTS[symbol].number, number)
                self.assertEqual(ELEMENTS[symbol].name, name)
                self.assertEqual(
                    compute(dict(formula=symbol, mode="mass"))["rows"][0][2], mass
                )

    def test_mass_and_percentage_from_counts(self):
        for formula, atoms, mass in [
            ("H₂O", {"H": 2, "O": 1}, 18.015),
            ("Ca(OH)2", {"Ca": 1, "O": 2, "H": 2}, 74.092),
            ("CuSO₄·5H₂O", {"Cu": 1, "S": 1, "O": 9, "H": 10}, 249.677),
            ("C₆H₁₂O₆", {"C": 6, "H": 12, "O": 6}, 180.156),
        ]:
            rows = compute(dict(mode="mass", formula=formula))["rows"]
            self.assertEqual({row[0]: row[1] for row in rows}, atoms)
            self.assertAlmostEqual(math.fsum(row[2] for row in rows), mass, places=5)
            self.assertAlmostEqual(math.fsum(row[3] for row in rows), 100)
        self.assertEqual(parse("Ca[Al(OH)4]2"), {"Ca": 1, "Al": 2, "O": 8, "H": 8})

    def test_conservation_before_and_after_balancing(self):
        for raw, result in [
            ("H₂ + O₂ → H₂O", "2H2 + O2 → 2H2O"),
            ("Fe + O2 -> Fe2O3", "4Fe + 3O2 → 2Fe2O3"),
            ("CuSO4·5H2O -> CuSO4 + H2O", "CuSO4·5H2O → CuSO4 + 5H2O"),
            ("CaCO3 -> CaO + CO2", "CaCO3 → CaO + CO2"),
        ]:
            response = compute(dict(mode="balance", formula=raw))
            self.assertEqual(response["result"], result)
            for row in response["rows"]:
                self.assertEqual(row[1], row[2])
        payload = dict(formula="Fe + O2 -> Fe2O3", mode="balance")
        self.assertEqual(
            json.loads(local("chem", json.dumps(payload).encode()))["rows"],
            [["Fe", 4, 4, 1, 2], ["O", 6, 6, 2, 3]],
        )

    def test_unsupported_and_ambiguous_inputs(self):
        for text in (
            "",
            "Ca[OH)2",
            "H01",
            "H0",
            "H10000",
            "Xx",
            "CuSO4.5H2O",
            "CaCO3·",
            "CuSO4·0H2O",
            "H2O·H2O·H2O",
            "Na+",
            "((H9999)9999)",
            "Na" * 46,
        ):
            with self.subTest(text=text), self.assertRaises(ValueError):
                parse(text)
        for equation in (
            "2H2 + O2 -> H2O",
            "O2->",
            "H2->H2O",
            "C+O2->CO+CO2",
            "Fe->Fe->Fe",
        ):
            with self.assertRaises(ValueError):
                compute(dict(formula=equation, mode="balance"))
