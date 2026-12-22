"""Teste pentru localizarea autorizațiilor MTI (scripts/mt_harta.py).
Rulare: python3 -m unittest discover -s test -p 'test_mt*.py'"""
import json
import sys
import unittest
from pathlib import Path

RAD = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAD / "scripts"))
import mt_harta as H  # noqa: E402


def poz(text):
    return H.fara_cuprinzatoare(H.pozitii(H.fold(text)))


class Pozitii(unittest.TestCase):
    def test_punct_si_interval(self):
        self.assertEqual(poz("Pod pe DN 10, km 90+265 (88+808) peste Valea Grămătic"), [("DN10", 90.265, None)])
        self.assertEqual(poz("Consolidare DN 57 km 137+500-km 152+990"), [("DN57", 137.5, 152.99)])
        self.assertEqual(poz("sector drum DN 15, km 140+180 ÷ 140+200"), [("DN15", 140.18, 140.2)])
        self.assertEqual(poz("DN 15E km 7+461, km 12+969"), [("DN15E", 7.461, None), ("DN15E", 12.969, None)])
        self.assertEqual(poz("Reabilitare pod pe DN 15 C, km 66+345"), [("DN15C", 66.345, None)])

    def test_lotul_nu_obiectivul(self):
        self.assertEqual(poz("km 0+000 - km 52+770, Lot 1: km 2+500 - km 20+000"), [(None, 2.5, 20.0)])

    def test_acelasi_interval_in_titlu_si_obiect(self):
        t = "km 2+500 - km 20+000 (pasaj peste DJ 601A, km 2+300 – km 2+500)"
        self.assertIn((None, 2.5, 20.0), poz(t + " | " + t))


class Geometrie(unittest.TestCase):
    def test_interpolare(self):
        t = H.Traseu([(45.0, 25.0), (45.1, 25.0), (45.2, 25.0)], [10, 20, 40])
        self.assertAlmostEqual(t.punct(15)[0], 45.05)
        self.assertAlmostEqual(t.punct(30)[0], 45.15)
        self.assertEqual(len(t.tronson(15, 30)), 3)
        self.assertEqual(H.interpoleaza(12, [(0, 5), (10, 16)]), 18)


class Rezultat(unittest.TestCase):
    def test_date_publicate(self):
        puncte = json.loads((RAD / "public/data/mt_autorizatii.geojson").read_text("utf-8"))["features"]
        ids = [f["properties"]["id"] for f in puncte]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(len(ids), len(H.citeste()))
        for f in puncte:
            self.assertEqual(f["geometry"] is None, f["properties"]["precizie"] == "nelocalizată")
            g = f["geometry"]
            for lon, lat in [] if not g else [g["coordinates"]] if g["type"] == "Point" else g["coordinates"]:
                self.assertTrue(20.2 < lon < 29.8 and 43.6 < lat < 48.3, f["properties"]["id"])


if __name__ == "__main__":
    unittest.main()
