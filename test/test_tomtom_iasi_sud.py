"""Teste pentru colectarea TomTom Iași Sud (scripts/tomtom_iasi_sud.py), cu răspunsuri simulate (fără rețea).
Rulare: python3 -m unittest discover -s test -p 'test_tomtom*.py'"""
import csv
import datetime as dt
import io
import json
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import tomtom_iasi_sud as T  # noqa: E402

CHEIE = "CHEIE-SECRETA-123"


class Raspuns(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def urlopen_simulat(url, timeout=30):
    assert CHEIE in url
    if "calculateRoute" in url:
        s = {"lengthInMeters": 5000, "travelTimeInSeconds": 900, "trafficDelayInSeconds": 120,
             "noTrafficTravelTimeInSeconds": 600, "historicTrafficTravelTimeInSeconds": 850}
        return Raspuns(json.dumps({"routes": [{"summary": s, "legs": [{"points": [
            {"latitude": 47.1, "longitude": 27.6}, {"latitude": 47.15, "longitude": 27.59}]}]}]}).encode())
    return Raspuns(json.dumps({"flowSegmentData": {"frc": "FRC2", "currentSpeed": 20, "freeFlowSpeed": 50,
                                                   "coordinates": {"coordinate": []}}}).encode())


class TestIasiSud(unittest.TestCase):
    def test_perechi(self):
        p = T.perechi(T.CONFIG_IMPLICIT)
        etalon = [x for x in p if x[0].startswith("E")]
        self.assertEqual(len(p) - len(etalon), 110)  # 11 origini × 10 destinații
        self.assertTrue(all(x[6] and x[7] for x in etalon))  # doar traseele cu coordonate complete

    def test_slot(self):
        tz = T.TZ
        self.assertEqual(T.slot(dt.datetime(2026, 12, 14, 7, 29, 40, tzinfo=tz)), "07:30")
        self.assertEqual(T.slot(dt.datetime(2026, 12, 14, 6, 31, tzinfo=tz)), "06:30")

    def test_rulare_si_cheia_nu_ajunge_in_fisiere(self):
        with tempfile.TemporaryDirectory() as d:
            c = T.Colector(CHEIE, d, buget=2050, urlopen=urlopen_simulat, pauza=0)
            self.assertEqual(c.live(T.CONFIG_IMPLICIT, limita=3), 3)
            self.assertEqual(c.flux(T.CONFIG_IMPLICIT, nucleu=True, limita=2), 2)
            self.assertEqual(c.n, 5)
            zi = next((Path(d) / "colectare").iterdir())
            rute = list(csv.DictReader(open(zi / "rute_live.csv", encoding="utf-8")))
            self.assertEqual(rute[0]["timp_s"], "900")
            self.assertEqual(json.loads((zi / "contor_cereri.json").read_text())["cereri"], 5)
            for f in Path(d).rglob("*"):
                if f.is_file():
                    self.assertNotIn(CHEIE, f.read_text(encoding="utf-8"))

    def test_plafon(self):
        with tempfile.TemporaryDirectory() as d:
            c = T.Colector(CHEIE, d, buget=2, urlopen=urlopen_simulat, pauza=0)
            c.live(T.CONFIG_IMPLICIT, limita=4)
            self.assertEqual(c.n, 2)
            zi = next((Path(d) / "colectare").iterdir())
            rute = list(csv.DictReader(open(zi / "rute_live.csv", encoding="utf-8")))
            self.assertTrue(rute[-1]["eroare"].startswith("buget"))

    def test_eroare_fara_cheie_in_mesaj(self):
        def eroare(url, timeout=30):
            raise urllib.error.HTTPError(url, 403, "Forbidden", {}, io.BytesIO(f"bad key {CHEIE}".encode()))
        with tempfile.TemporaryDirectory() as d:
            c = T.Colector(CHEIE, d, buget=10, urlopen=eroare, pauza=0)
            rez = c.cere("https://api.tomtom.com/x", {})
            self.assertEqual(rez["_eroare"], 403)
            self.assertNotIn(CHEIE, rez["_mesaj"])


if __name__ == "__main__":
    unittest.main()
