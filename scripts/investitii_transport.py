#!/usr/bin/env python3
"""Investițiile în infrastructura de transport pe UAT, județe și regiuni (2016 – februarie 2025).

Sursa valorilor: inventarul autorizațiilor de construire ale Ministerului Transporturilor realizat de dr. geogr. Adrian
Covăsnianu (valoarea lucrărilor autorizate, lei fără TVA; la mai multe UAT-uri, împărțită în mod egal).

  python scripts/investitii_transport.py --import tabel.csv   # tabelul original (CSV cu „;”) → data/…/lucrari.csv
  python scripts/investitii_transport.py                      # lucrari.csv → public/data/investitii_*.json

Corecturile (valori, sate → comune) sunt în config/investitii_transport.json. Limitele: Eurostat GISCO (LAU 2021 și
NUTS 2021, © EuroGeographics), populația: Eurostat demo_r_pjanaggr3, populația rezidentă la 1 ianuarie 2022.
Are nevoie de shapely ≥ 2.1. Descărcările se păstrează în cache/uat/.
"""
import argparse
import csv
import json
import re
import unicodedata
import urllib.request
from collections import defaultdict
from pathlib import Path

RADACINA = Path(__file__).resolve().parent.parent
LUCRARI = RADACINA / "data" / "investitii_transport" / "lucrari.csv"
CONFIG = RADACINA / "config" / "investitii_transport.json"
CACHE = RADACINA / "cache" / "uat"
IESIRE = RADACINA / "public" / "data"
GISCO = "https://gisco-services.ec.europa.eu/distribution/v2/"
SURSE = {
    "lau2021.json": GISCO + "lau/geojson/LAU_RG_01M_2021_4326.geojson",
    "nuts3.json": GISCO + "nuts/geojson/NUTS_RG_01M_2021_4326_LEVL_3.geojson",
    "pop.json": "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/demo_r_pjanaggr3"
                "?sex=T&age=TOTAL&time=2022&geoLevel=nuts3",
}
REGIUNI = {"RO11": "Nord-Vest", "RO12": "Centru", "RO21": "Nord-Est", "RO22": "Sud-Est", "RO31": "Sud-Muntenia",
           "RO32": "București-Ilfov", "RO41": "Sud-Vest Oltenia", "RO42": "Vest"}
DOMENII = ["rutier", "feroviar", "naval", "aerian"]
COLOANE = ["ac", "an", "domeniu", "obiectiv", "lucrare", "localitate_sursa", "judet_sursa", "siruta", "uat", "judet",
           "regiune", "valoare_lei", "corectie", "url"]


def pliaza(s):
    s = unicodedata.normalize("NFD", str(s or ""))
    return " ".join(re.sub("[^A-Z0-9]+", " ", "".join(c for c in s if not unicodedata.combining(c)).upper()).split())


def suma(s):
    """„5.453.650,00” → 5453650.0; gol → None. Alt format = eroare (separatorii greșiți au dus la valori de 1000×)."""
    s = (s or "").strip()
    if not s:
        return None
    if not re.fullmatch(r"\d{1,3}(\.\d{3})*,\d{2}", s):
        raise ValueError(f"sumă în format neașteptat: {s!r}")
    return float(s.replace(".", "").replace(",", "."))


def an_ac(ac):
    return int(re.search(r"(20[12]\d)\s*$", ac)[1])


def descarca(nume):
    f = CACHE / nume
    if not f.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        print("Descarc", nume, "…")
        with urllib.request.urlopen(SURSE[nume], timeout=180) as r:
            f.write_bytes(r.read())
    return json.loads(f.read_text(encoding="utf-8"))


def curata_nume(n):
    n = re.sub(r"^(Oraş|Oraș|Municipiul) ", "", n)
    return n.replace("ş", "ș").replace("ţ", "ț").replace("Ş", "Ș").replace("Ţ", "Ț").replace("Curtea de Arges", "Curtea de Argeș")


def limite():
    """UAT-urile României: siruta → (nume, cod județ, geometrie); județele: cod → (nume, populație)."""
    from shapely.geometry import shape
    pop = descarca("pop.json")
    geo = pop["dimension"]["geo"]["category"]["index"]
    judete, forme = {}, {}
    for f in descarca("nuts3.json")["features"]:
        p = f["properties"]
        if p["CNTR_CODE"] == "RO":
            judete[p["NUTS_ID"]] = (curata_nume(p["NAME_LATN"]), pop["value"][str(geo[p["NUTS_ID"]])])
            forme[p["NUTS_ID"]] = shape(f["geometry"])
    uat = {}
    for f in descarca("lau2021.json")["features"]:
        p = f["properties"]
        if p["CNTR_CODE"] == "RO":
            g = shape(f["geometry"])
            pt = g.representative_point()
            uat[p["LAU_ID"]] = (curata_nume(p["LAU_NAME"]), min(forme, key=lambda k: forme[k].distance(pt)), g)
    return uat, judete


def importa(cale):
    cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    uat, judete = limite()
    cod_jud = {pliaza(n): c for c, (n, _) in judete.items()}
    cod_uat = {(j, pliaza(n)): s for s, (n, j, _) in uat.items()}
    randuri, vazute, folosite = [], set(), set()
    with open(cale, encoding="utf-8-sig", newline="") as f:
        for r in csv.reader(f, delimiter=";"):
            r = [" ".join(x.split()) for x in r]
            if len(r) < 12 or not r[2] or not r[4]:
                continue
            ac = cfg["numar"].get(r[4], r[4])
            v, corectie = suma(r[11]), []
            if ac != r[4]:
                corectie.append(f"nr. {r[4]} → {ac}")
            if ac in cfg["valori"]:
                v = round(v * cfg["valori"][ac]["factor"], 2)
                corectie.append("valoare: " + cfg["valori"][ac]["motiv"])
                folosite.add(ac)
            cheie = pliaza(r[10]) + "|" + pliaza(r[9])
            tinta = cfg["uat"].get(cheie, cheie)
            if tinta != cheie:
                corectie.append("UAT")
                folosite.add(cheie)
            jn, un = tinta.split("|")
            j = cod_jud.get(jn)
            s = cod_uat.get((j, un)) if un else ""
            if v is not None and (j is None or s is None):
                raise SystemExit(f"UAT necunoscut: {cheie} (AC {ac}) – adaugă-l în {CONFIG.name}")
            if (ac, cheie, v) in vazute:
                print("Rând dublu sărit:", ac, cheie)
                continue
            vazute.add((ac, cheie, v))
            randuri.append([ac, an_ac(ac), r[6].lower(), r[7], r[2].strip("”“„\" "), r[9], r[10], s or "",
                            uat[s][0] if s else "", judete[j][0] if j else "", REGIUNI[j[:4]] if j else "",
                            "" if v is None else f"{v:.2f}", "; ".join(corectie), r[8].replace("/web14/", "/")])
    nefolosite = set(cfg["valori"]) | set(cfg["uat"])
    if nefolosite - folosite:
        print("Corecturi nefolosite:", sorted(nefolosite - folosite))
    randuri.sort(key=lambda r: (r[1], int(re.match(r"\d+", r[0])[0]), r[9], r[8]))
    LUCRARI.parent.mkdir(parents=True, exist_ok=True)
    with LUCRARI.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(COLOANE)
        w.writerows(randuri)
    print(f"{LUCRARI.relative_to(RADACINA)}: {len(randuri)} rânduri, {len({r[0] for r in randuri})} autorizații")


def citeste():
    with LUCRARI.open(encoding="utf-8", newline="") as f:
        return [r for r in csv.DictReader(f)]


def agrega(randuri):
    """Valorile pe cod: {cheie: {(an, domeniu): lei}} și autorizațiile pe cheie, pentru UAT și județ."""
    val = {"uat": defaultdict(lambda: defaultdict(float)), "judet": defaultdict(lambda: defaultdict(float))}
    ac = {"uat": defaultdict(lambda: defaultdict(set)), "judet": defaultdict(lambda: defaultdict(set))}
    for r in randuri:
        if not r["valoare_lei"]:
            continue
        k = (int(r["an"]), DOMENII.index(r["domeniu"]))
        for nivel, cheie in (("uat", r["siruta"]), ("judet", r["judet"])):
            if cheie:
                val[nivel][cheie][k] += float(r["valoare_lei"])
                ac[nivel][cheie][k].add(r["ac"])
    return val, ac


def exporta():
    import shapely
    from shapely.geometry import mapping
    randuri = citeste()
    val, _ = agrega(randuri)
    uat, judete = limite()
    coduri = list(uat)
    # simplificare care păstrează limitele comune (fără goluri între UAT-uri); în grade, cu longitudinea comprimată
    f = 0.7
    g = shapely.transform([uat[s][2] for s in coduri], lambda c: c * [f, 1])
    g = shapely.transform(shapely.coverage_simplify(g, 0.004), lambda c: c / [f, 1])
    simplu = dict(zip(coduri, g))

    def rotunjeste(geom):
        def rec(c):
            return [round(c[0], 4), round(c[1], 4)] if isinstance(c[0], float) else [rec(x) for x in c]
        m = mapping(geom)
        return {"type": m["type"], "coordinates": rec(m["coordinates"])}

    def serie(d):
        return [[a, dom, round(v)] for (a, dom), v in sorted(d.items())]

    ac_uat = defaultdict(list)
    lucrari = {}
    for r in randuri:
        if r["valoare_lei"]:
            lucrari[r["ac"]] = [r["lucrare"], DOMENII.index(r["domeniu"]), r["url"]]
            ac_uat[r["siruta"] or r["judet"]].append([r["ac"], round(float(r["valoare_lei"]))])
    trasaturi = [{"type": "Feature", "geometry": rotunjeste(simplu[s]),
                  "properties": {"cod": s, "nume": uat[s][0], "judet": judete[uat[s][1]][0], "v": serie(val["uat"][s])}}
                 for s in sorted(val["uat"], key=int)]
    jud, reg = [], []
    dupa_reg = defaultdict(list)
    for c, (nume, pop) in sorted(judete.items()):
        forma = shapely.coverage_union_all([simplu[s] for s in coduri if uat[s][1] == c])
        dupa_reg[c[:4]].append((nume, pop, forma))
        jud.append({"type": "Feature", "geometry": rotunjeste(forma), "properties": {
            "cod": c, "nume": nume, "regiune": REGIUNI[c[:4]], "pop": pop, "v": serie(val["judet"][nume])}})
    for c, l in sorted(dupa_reg.items()):
        t = defaultdict(float)
        for nume, _, _ in l:
            for k, v in val["judet"][nume].items():
                t[k] += v
        reg.append({"type": "Feature", "geometry": rotunjeste(shapely.coverage_union_all([x[2] for x in l])),
                    "properties": {"cod": c, "nume": REGIUNI[c], "pop": sum(x[1] for x in l), "v": serie(t)}})
    fara = sorted({r["ac"] for r in randuri if not r["valoare_lei"]})
    for nume, ce in (("investitii_uat.geojson", trasaturi), ("investitii_judete.geojson", jud),
                     ("investitii_regiuni.geojson", reg)):
        scrie(nume, {"type": "FeatureCollection", "features": ce})
    scrie("investitii_lucrari.json", {"domenii": DOMENII, "fara_valoare": fara, "lucrari": lucrari, "uat": ac_uat})
    total = sum(float(r["valoare_lei"]) for r in randuri if r["valoare_lei"])
    print(f"Total {total / 1e9:.2f} mld. lei, {len(trasaturi)} UAT-uri din {len(uat)}")


def scrie(nume, d):
    f = IESIRE / nume
    f.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{f.relative_to(RADACINA)}: {f.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--import", dest="tabel", help="tabelul original, CSV cu „;”")
    a = ap.parse_args()
    if a.tabel:
        importa(a.tabel)
    exporta()
