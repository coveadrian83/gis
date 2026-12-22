"""Teste pentru scripts/investitii_transport.py și datele publicate."""
import json
import sys
import unittest
from pathlib import Path

R = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(R / "scripts"))
import investitii_transport as it  # noqa: E402


def incarca(n):
    return json.loads((R / "public" / "data" / n).read_text(encoding="utf-8"))


class Sume(unittest.TestCase):
    def test_format(self):
        self.assertEqual(it.suma("5.453.650,00"), 5453650.0)
        self.assertIsNone(it.suma(" "))
        for gresit in ("312,185,661.861", "50,021,556", "1234,5"):
            with self.assertRaises(ValueError):
                it.suma(gresit)

    def test_titlu(self):
        self.assertEqual(it.titlu("MUNICIPIUL CLUJ-NAPOCA"), "Cluj-Napoca")
        self.assertEqual(it.titlu("VALEA LUI MIHAI"), "Valea lui Mihai")
        self.assertEqual(it.titlu("BUCUREŞTI SECTORUL 1"), "București")

    def test_an(self):
        self.assertEqual(it.an_ac("030/08.08.2016"), 2016)


class Date(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.r = it.citeste()
        cls.total = sum(float(x["valoare_lei"]) for x in cls.r if x["valoare_lei"])

    def test_totaluri_egale_pe_niveluri(self):
        for n in ("investitii_judete.geojson", "investitii_regiuni.geojson"):
            t = sum(v[2] for f in incarca(n)["features"] for v in f["properties"]["v"])
            self.assertAlmostEqual(t, self.total, delta=1000)
        fara_uat = sum(float(x["valoare_lei"]) for x in self.r if x["valoare_lei"] and not x["siruta"])
        t = sum(v[2] for f in incarca("investitii_uat.geojson")["features"] for v in f["properties"]["v"])
        self.assertAlmostEqual(t, self.total - fara_uat, delta=1000)

    def test_unitati(self):
        self.assertEqual(len(incarca("investitii_judete.geojson")["features"]), 42)
        self.assertEqual(len(incarca("investitii_regiuni.geojson")["features"]), 8)

    def test_limite_si_populatie(self):
        uat, judete = it.limite()
        self.assertEqual((len(uat), len(judete), sum(judete.values())), (3181, 42, 19023542))
        self.assertEqual(set(judete), set(it.REGIUNE))
        self.assertEqual(uat["179132"][:2], ("București", "București"))
        for f in incarca("investitii_uat.geojson")["features"]:
            self.assertGreater(f["properties"]["pop"], 0)

    def test_corecturi_de_ordin_de_marime(self):
        for ac, v in (("038/20.10.2016", 711893), ("042/27.10.2016", 847720), ("36/17.07.2017", 36985428)):
            s = sum(float(x["valoare_lei"]) for x in self.r if x["ac"] == ac)
            self.assertAlmostEqual(s, v, delta=2, msg=ac)


if __name__ == "__main__":
    unittest.main()
