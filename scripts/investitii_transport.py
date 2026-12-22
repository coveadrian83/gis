#!/usr/bin/env python3
"""Investițiile în infrastructura de transport pe UAT, județe și regiuni (2016 – februarie 2025).

Sursa valorilor: inventarul autorizațiilor de construire ale Ministerului Transporturilor realizat de dr. geogr. Adrian
Covăsnianu (valoarea lucrărilor autorizate, lei fără TVA; la mai multe UAT-uri, împărțită în mod egal).

  python scripts/investitii_transport.py --limite limita_uat_RO.zip judete.zip --populatie rpl2021.xlsx
        # limitele ANCPI (Stereo 70) + populația RPL 2021 → data/investitii_transport/uat.geojson (simplificat)
  python scripts/investitii_transport.py --import tabel.csv   # tabelul original (CSV cu „;”) → lucrari.csv
  python scripts/investitii_transport.py                      # lucrari.csv + uat.geojson → public/data/investitii_*

Corecturile (valori, sate → comune) sunt în config/investitii_transport.json. Are nevoie de shapely ≥ 2.1, iar --limite
și de pyproj, pyshp și openpyxl.
"""
import argparse
import csv
import json
import re
import unicodedata
import zipfile
from collections import defaultdict
from pathlib import Path

RADACINA = Path(__file__).resolve().parent.parent
LUCRARI = RADACINA / "data" / "investitii_transport" / "lucrari.csv"
CONFIG = RADACINA / "config" / "investitii_transport.json"
UAT = RADACINA / "data" / "investitii_transport" / "uat.geojson"
IESIRE = RADACINA / "public" / "data"
REGIUNI = {
    "Nord-Vest": "Bihor, Bistrița-Năsăud, Cluj, Maramureș, Satu Mare, Sălaj",
    "Centru": "Alba, Brașov, Covasna, Harghita, Mureș, Sibiu",
    "Nord-Est": "Bacău, Botoșani, Iași, Neamț, Suceava, Vaslui",
    "Sud-Est": "Brăila, Buzău, Constanța, Galați, Tulcea, Vrancea",
    "Sud-Muntenia": "Argeș, Călărași, Dâmbovița, Giurgiu, Ialomița, Prahova, Teleorman",
    "București-Ilfov": "București, Ilfov",
    "Sud-Vest Oltenia": "Dolj, Gorj, Mehedinți, Olt, Vâlcea",
    "Vest": "Arad, Caraș-Severin, Hunedoara, Timiș",
}
REGIUNE = {j: r for r, l in REGIUNI.items() for j in l.split(", ")}
BUCURESTI = "179132"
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


def titlu(n):
    """„VALEA LUI MIHAI” → „Valea lui Mihai”; „BUCUREŞTI SECTORUL 1” → „București”."""
    n = n.replace("Ş", "Ș").replace("Ţ", "Ț").replace("ş", "ș").replace("ţ", "ț")
    n = re.sub(r" SECTORUL \d$", "", re.sub(r"^(MUNICIPIUL|ORAȘ) ", "", " ".join(n.split())))
    mici = {"de", "din", "cu", "la", "lui", "pe", "sub", "cel", "cea", "al", "ale", "a", "în", "și", "peste"}
    buc = re.split(r"([ -])", n.lower())
    return "".join(b if i and b in mici else b[:1].upper() + b[1:] for i, b in enumerate(buc))


def limite_din_surse(zip_uat, zip_judete, xlsx):
    import openpyxl
    import pyproj
    import shapefile
    import shapely
    from shapely.geometry import shape

    def strat(cale, nume):
        with zipfile.ZipFile(cale) as z:
            parti = {e: z.open(nume + "." + e) for e in ("shp", "dbf", "shx")}
            yield from ((r.record.as_dict(), shape(r.shape.__geo_interface__))
                        for r in shapefile.Reader(encoding="utf-8", **parti).iterShapeRecords())

    judete = {d["natCode"]: (titlu(d["name"]), g) for d, g in strat(zip_judete, "Unitate_administrativa_judet")}
    pop = {}
    for r in openpyxl.load_workbook(xlsx, read_only=True, data_only=True).worksheets[1].iter_rows(values_only=True):
        if len(r) > 3 and str(r[2] or "").strip().isdigit():
            pop[str(r[2]).strip()] = int(r[3])
    date, forme = [], []
    for d, g in strat(zip_uat, "Unitate_administrativa_UAT"):
        cod_judet = d["localId"].split(".")[1]  # „1.341.153400” → județul 341
        date.append([d["natCode"], titlu(d["name"]), cod_judet, pop.pop(d["natCode"])])
        forme.append(shapely.make_valid(g))
    if pop:
        raise SystemExit(f"Populație fără limită: {sorted(pop)[:10]}")
    return judete, date, forme, pyproj.Transformer.from_crs(3844, 4326, always_xy=True), shapely


def limite():
    """UAT-urile din data/…/uat.geojson: siruta → (nume, județ, populație, geometrie); județ → populație."""
    from shapely.geometry import shape
    uat, judete = {}, defaultdict(int)
    for f in json.loads(UAT.read_text(encoding="utf-8"))["features"]:
        p = f["properties"]
        uat[p["siruta"]] = (p["nume"], p["judet"], p["pop"], shape(f["geometry"]))
        judete[p["judet"]] += p["pop"]
    return uat, judete


def importa(cale):
    cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    uat, judete = limite()
    cod_jud = {pliaza(n): n for n in judete}
    cod_uat = {(j, pliaza(n)): s for s, (n, j, _, _) in uat.items()}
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
                            uat[s][0] if s else "", j or "", REGIUNE[j] if j else "",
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


def rotunjeste(geom):
    from shapely.geometry import mapping

    def rec(c):
        return [round(c[0], 4), round(c[1], 4)] if isinstance(c[0], float) else [rec(x) for x in c]
    m = mapping(geom)
    return {"type": m["type"], "coordinates": rec(m["coordinates"])}


def pregateste_limite(zip_uat, zip_judete, xlsx, toleranta=300):
    judete, date, forme, proiectie, shapely = limite_din_surse(zip_uat, zip_judete, xlsx)
    # sectoarele Bucureștiului → un singur UAT (autorizațiile nu spun sectorul)
    buc = [i for i, d in enumerate(date) if d[1] == "București"]
    if len(buc) != 6:
        raise SystemExit(f"Aștept 6 sectoare, am {len(buc)}")
    noi = [(d, g) for i, (d, g) in enumerate(zip(date, forme)) if i not in buc]
    noi.append(([BUCURESTI, "București", date[buc[0]][2], sum(date[i][3] for i in buc)],
                shapely.union_all([forme[i] for i in buc])))
    noi.sort(key=lambda x: int(x[0][0]))
    # simplificare care păstrează limitele comune (fără goluri între UAT-uri), în metri, Stereo 70
    simple = shapely.coverage_simplify([g for _, g in noi], toleranta)
    ce = []
    for (d, _), g in zip(noi, simple):
        wgs = shapely.transform(g, lambda c: list(zip(*proiectie.transform(c[:, 0], c[:, 1]))))
        ce.append({"type": "Feature", "geometry": rotunjeste(wgs), "properties": {
            "siruta": d[0], "nume": d[1], "judet": judete[d[2]][0], "pop": d[3]}})
    # verificare: UAT-urile fiecărui județ acoperă limita județului
    for cod, (nume, g) in judete.items():
        s = sum(f.area for (d, f) in noi if d[2] == cod)
        if abs(s / g.area - 1) > 0.002:
            print(f"Atenție: {nume} – UAT-urile acoperă {s / g.area:.2%} din județ")
    UAT.write_text(json.dumps({"type": "FeatureCollection", "features": ce}, ensure_ascii=False,
                              separators=(",", ":")), encoding="utf-8")
    print(f"{UAT.name}: {len(ce)} UAT-uri, {sum(d[3] for d, _ in noi)} locuitori, {UAT.stat().st_size / 1e6:.1f} MB")


def exporta():
    import shapely
    randuri = citeste()
    val, _ = agrega(randuri)
    uat, judete = limite()

    def serie(d):
        return [[a, dom, round(v)] for (a, dom), v in sorted(d.items())]

    ac_uat = defaultdict(list)
    lucrari = {}
    for r in randuri:
        if r["valoare_lei"]:
            lucrari[r["ac"]] = [r["lucrare"], DOMENII.index(r["domeniu"]), r["url"]]
            ac_uat[r["siruta"] or r["judet"]].append([r["ac"], round(float(r["valoare_lei"]))])
    trasaturi = [{"type": "Feature", "geometry": rotunjeste(uat[s][3]), "properties": {
        "cod": s, "nume": uat[s][0], "judet": uat[s][1], "pop": uat[s][2], "v": serie(val["uat"][s])}}
                 for s in sorted(val["uat"], key=int)]
    jud, reg = [], []
    dupa_reg = defaultdict(list)
    for nume, pop in sorted(judete.items()):
        forma = shapely.coverage_union_all([u[3] for u in uat.values() if u[1] == nume])
        dupa_reg[REGIUNE[nume]].append((nume, pop, forma))
        jud.append({"type": "Feature", "geometry": rotunjeste(forma), "properties": {
            "cod": nume, "nume": nume, "regiune": REGIUNE[nume], "pop": pop, "v": serie(val["judet"][nume])}})
    for c, l in sorted(dupa_reg.items()):
        t = defaultdict(float)
        for nume, _, _ in l:
            for k, v in val["judet"][nume].items():
                t[k] += v
        reg.append({"type": "Feature", "geometry": rotunjeste(shapely.coverage_union_all([x[2] for x in l])),
                    "properties": {"cod": c, "nume": c, "pop": sum(x[1] for x in l), "v": serie(t)}})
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
    ap.add_argument("--limite", nargs=2, metavar=("UAT.zip", "JUDETE.zip"), help="limitele ANCPI, shapefile arhivat")
    ap.add_argument("--populatie", metavar="RPL.xlsx", help="populația RPL 2021 pe UAT (cu --limite)")
    a = ap.parse_args()
    if a.limite:
        if not a.populatie:
            ap.error("--limite are nevoie de --populatie")
        pregateste_limite(*a.limite, a.populatie)
    if a.tabel:
        importa(a.tabel)
    exporta()
