#!/usr/bin/env python3
"""Pune pe hartă autorizațiile de construire MTI (data/mt_autorizatii.csv + data/mt_autorizatii_tabel.csv).

Localizarea se face din textul autorizației, în ordinea:
  1. excepții pe număr și reguli pe proiect (config/mt_harta.json): autostrăzi și drumuri expres pe lot,
     variante de ocolire, căi ferate, gări, porturi, aeroporturi;
  2. „DN <nr> km <a+b>”: poziția kilometrică pe drumul național.

Poziția kilometrică se calculează pe rețeaua OpenStreetMap: drumul (sau linia CF) e traseul cel mai scurt
prin punctele din configurare, iar kilometrul e distanța pe traseu, corectată cu bornele km din OSM și cu
punctele de km cunoscut din configurare. Kilometrajul oficial poate diferi (variante, rectificări), de aceea
fiecare punct poartă precizia: „km” (pe traseu, la poziția kilometrică), „obiect” (gară, port, nod, pod),
„tronson” (mijlocul lotului / tronsonului) sau „localitate” (aproximativ).

Rulare (doar biblioteca standard Python):
    python scripts/mt_harta.py              # descarcă rețeaua OSM (Overpass) la prima rulare, în cache/
    python scripts/mt_harta.py --verifica   # compară și poziția kilometrică cu localitatea numită în text
Rezultate: public/data/mt_autorizatii.geojson (puncte), public/data/mt_autorizatii_trasee.geojson (tronsoane),
           public/data/mt_autorizatii_de_verificat.csv (nelocalizate sau localizate doar pe localitate).
"""
import argparse
import csv
import heapq
import json
import math
import re
import statistics
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

RADACINA = Path(__file__).resolve().parent.parent
OSM = RADACINA / "cache" / "mt_autorizatii" / "osm"
CONFIG = RADACINA / "config" / "mt_harta.json"
IESIRE = RADACINA / "public" / "data"
OVERPASS = "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
LAT, LON = [43.5, 45, 46.3, 48.4], [20.1, 22.5, 24.5, 26.5, 29.8]
STRATURI = {
    "dn": 'way["highway"]["ref"~"^(DN|A[0-9]|DX|DEx)"]%s;out tags geom;',
    "constr": 'way["highway"~"^(construction|proposed)$"]%s;out tags geom;',
    "loc": 'node["place"~"^(city|town|village|suburb)$"]%s;out;',
    "cf": 'way["railway"="rail"][!"service"]%s;out tags geom;',
}
RO = 'area["ISO3166-1"="RO"][admin_level=2]->.ro;'
NATIONALE = {
    "borne": RO + '(node["highway"="milestone"](area.ro);node["railway"="milestone"](area.ro););out;',
    "gari": RO + '(nwr["railway"~"^(station|halt|yard|site|junction|service_station|crossover)$"](area.ro);'
                 'nwr["disused:railway"~"station|halt"](area.ro););out center tags;',
    "cf_constr": RO + 'way["railway"="construction"](area.ro);out tags geom;',
}


# ---------------------------------------------------------------- utilitare

def fold(s):
    s = re.sub(r"[–—÷−]", "-", s or "")
    s = unicodedata.normalize("NFD", s or "")
    return re.sub(r"\s+", " ", "".join(c for c in s if not unicodedata.combining(c)).lower()).strip()


def dist(a, b):
    """Distanța în km (aproximare plană, suficientă pe segmente scurte)."""
    k = math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot((a[0] - b[0]) * 110.574, (a[1] - b[1]) * 111.32 * k)


def overpass(nume, interogare):
    f = OSM / f"{nume}.json"
    if f.exists():
        return json.loads(f.read_text("utf-8"))["elements"]
    date = urllib.parse.urlencode({"data": "[out:json][timeout:60];" + interogare}).encode()
    for incercare in range(5):
        try:
            req = urllib.request.Request(OVERPASS, date, {"User-Agent": "mobilitate-iasi/0.8"})
            with urllib.request.urlopen(req, timeout=80) as r:
                rasp = json.loads(r.read())
            if rasp.get("remark"):
                raise ValueError(rasp["remark"])
            break
        except (urllib.error.URLError, TimeoutError, ConnectionError, ValueError) as e:
            if incercare == 4:
                sys.exit(f"Overpass nu a răspuns pentru {nume}: {e}")
            time.sleep(5 * (incercare + 1))
    OSM.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(rasp, ensure_ascii=False), "utf-8")
    print(f"OSM {nume}: {len(rasp['elements'])} elemente", file=sys.stderr)
    return rasp["elements"]


def strat(nume):
    vazute = {}
    for i in range(len(LAT) - 1):
        for j in range(len(LON) - 1):
            bbox = f"({LAT[i]},{LON[j]},{LAT[i + 1]},{LON[j + 1]})"
            for e in overpass(f"{nume}_{i}{j}", STRATURI[nume] % bbox):
                vazute[e["id"]] = e
    return list(vazute.values())


# ---------------------------------------------------------------- rețeaua

class Retea:
    """Graf neorientat din segmente OSM; nodurile sunt coordonatele rotunjite."""

    def __init__(self):
        self.vecini = defaultdict(list)
        self.refuri = defaultdict(set)

    def adauga(self, way, ref):
        pct = [(round(g["lat"], 7), round(g["lon"], 7)) for g in way.get("geometry") or [] if g]
        refs = frozenset(r.replace(" ", "") for r in re.split(r"[;,]", ref) if r)
        for a, b in zip(pct, pct[1:]):
            d = dist(a, b)
            self.vecini[a].append((b, d, refs))
            self.vecini[b].append((a, d, refs))
        for r in refs:
            self.refuri[r].update(pct)

    def leaga_goluri(self, maxim):
        """Unește capetele de drum cu nodurile apropiate din rețea (străzi fără indicativ, tronsoane lipsă în OSM)."""
        comp = {}
        for start in self.vecini:   # componentele conexe
            if start not in comp:
                comp[start], stiva = start, [start]
                while stiva:
                    for v, _, _ in self.vecini[stiva.pop()]:
                        if v not in comp:
                            comp[v] = start
                            stiva.append(v)
        pas = 0.05
        celule = defaultdict(list)
        for n in self.vecini:
            celule[int(n[0] / pas), int(n[1] / pas)].append(n)
        capete = {n for n in self.vecini if len(self.vecini[n]) == 1}
        for a in sorted(capete):
            ca, cb, vecin = int(a[0] / pas), int(a[1] / pas), self.vecini[a][0][0]
            cand = [(dist(a, n), n) for i in (-1, 0, 1) for j in (-1, 0, 1) for n in celule[ca + i, cb + j]
                    if n != a and n != vecin]
            alte = min((c for c in cand if comp[c[1]] != comp[a]), default=None)
            fata = heapq.nsmallest(4, (c for c in cand if c[1] in capete))   # poduri închise: capăt față în față cu capăt
            for d, n in {min(cand, default=(99, a)), alte or (99, a), *fata}:
                if d <= maxim:
                    self.vecini[a].append((n, d, None))
                    self.vecini[n].append((a, d, None))

    def cel_mai_apropiat(self, p, ref=None):
        noduri = self.refuri.get(ref) if ref else self.vecini
        if not noduri:
            return None, 1e9
        n = min(noduri, key=lambda q: (q[0] - p[0]) ** 2 + ((q[1] - p[1]) * 0.7) ** 2)
        return n, dist(n, p)

    def punte(self, n, raza=0.25):
        """Leagă nodul de cele vecine: sensurile (sau firele de cale ferată) sunt trasate separat în OSM."""
        for v in [v for v in self.vecini if abs(v[0] - n[0]) < 0.003 and abs(v[1] - n[1]) < 0.004]:
            d = dist(n, v)
            if v != n and d < raza:
                self.vecini[n].append((v, d, frozenset(["CM"])))
                self.vecini[v].append((n, d, frozenset(["CM"])))

    def drum(self, a, b, ref=None):
        """Traseul cel mai scurt între două noduri; segmentele cu alt indicativ sunt penalizate."""
        if a == b:
            return [a]
        best, inainte, coada = {a: 0}, {}, [(dist(a, b), 0, a)]
        while coada:
            _, g, n = heapq.heappop(coada)
            if n == b:
                rez = [b]
                while rez[-1] != a:
                    rez.append(inainte[rez[-1]])
                return rez[::-1]
            if g > best[n]:
                continue
            for v, d, refs in self.vecini[n]:
                cost = d * (3 if refs is None else 1 if not ref or ref in refs or ("CM" in refs and ref[0] in "AD" and ref[1] != "N") else 4)
                if g + cost < best.get(v, 1e18):
                    best[v] = g + cost
                    inainte[v] = n
                    heapq.heappush(coada, (g + cost + dist(v, b), g + cost, v))
        return None


class Traseu:
    """Linie cu km: puncte + kilometrul fiecăruia."""

    def __init__(self, puncte, km):
        self.puncte, self.km = puncte, km

    def punct(self, k):
        if k <= self.km[0]:
            return self.puncte[0]
        for i in range(1, len(self.km)):
            if self.km[i] >= k:
                d = self.km[i] - self.km[i - 1]
                t = (k - self.km[i - 1]) / d if d > 0 else 0
                a, b = self.puncte[i - 1], self.puncte[i]
                return (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
        return self.puncte[-1]

    def tronson(self, k1, k2):
        return [self.punct(k1)] + [p for p, k in zip(self.puncte, self.km) if k1 < k < k2] + [self.punct(k2)]

    def contine(self, k, toleranta=3):
        return self.km[0] - toleranta <= k <= self.km[-1] + toleranta


def cumulat(puncte):
    rez = [0.0]
    for a, b in zip(puncte, puncte[1:]):
        rez.append(rez[-1] + dist(a, b))
    return rez


def interpoleaza(x, perechi):
    """Interpolare liniară pe porțiuni; în afara capetelor, panta 1 (kilometrul crește ca distanța)."""
    if x <= perechi[0][0]:
        return perechi[0][1] + (x - perechi[0][0])
    for (x0, y0), (x1, y1) in zip(perechi, perechi[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0) if x1 > x0 else y0
    return perechi[-1][1] + (x - perechi[-1][0])


class Harta:
    def __init__(self, cfg):
        self.cfg = cfg
        self.rutier, self.feroviar = Retea(), Retea()
        for e in strat("dn"):
            self.rutier.adauga(e, e["tags"]["ref"])
        for e in strat("constr"):
            t = e["tags"]
            ref = t.get("ref") or t.get("proposed:ref") or t.get("construction:ref") or "constr"
            mare = {t.get("construction"), t.get("proposed")} & {"motorway", "trunk"}
            self.rutier.adauga(e, ref + ";CM" if mare else ref)
        self.rutier.leaga_goluri(4)
        for e in strat("cf") + overpass("cf_constr", NATIONALE["cf_constr"]):
            self.feroviar.adauga(e, "CF")
        self.feroviar.leaga_goluri(2)
        self.localitati = defaultdict(list)
        for e in strat("loc"):
            t = e["tags"]
            for n in {t.get("name"), t.get("name:ro"), t.get("official_name"), t.get("alt_name")} - {None}:
                self.localitati[fold(n)].append((e["lat"], e["lon"], t["place"]))
        self.gari = defaultdict(list)
        for e in overpass("gari", NATIONALE["gari"]):
            if e["tags"].get("name"):
                c = e.get("center") or e
                self.gari[fold(e["tags"]["name"])].append((c["lat"], c["lon"], "gara"))
        self.borne = []
        for e in overpass("borne", NATIONALE["borne"]):
            t = e["tags"]
            m = re.match(r"\s*(\d+(?:[.,]\d+)?)", t.get("distance") or t.get("railway:position") or "")
            if m and t.get("hiking") != "yes":
                self.borne.append((e["lat"], e["lon"], float(m.group(1).replace(",", ".")),
                                   (t.get("ref") or "").replace(" ", ""), "railway" in t))
        self._trasee = {}

    def loc(self, text, sursa=None):
        """„Nume” sau „Nume@lat,lon” (indiciul alege omonimul) ori „@lat,lon” → (lat, lon)."""
        if isinstance(text, list):
            return tuple(text)
        nume, _, indiciu = text.partition("@")
        h = tuple(float(x) for x in indiciu.split(",")) if indiciu else None
        if not nume:
            return h
        cand = (sursa or self.localitati).get(fold(nume), [])
        if h:
            cand = [c for c in cand if dist(c, h) < 25]
            if not cand:
                raise KeyError(f"localitate necunoscută lângă indiciu: {text}")
            return min(cand, key=lambda c: dist(c, h))[:2]
        rang = {"city": 0, "town": 1, "gara": 1, "village": 2, "suburb": 3}
        cand = sorted(cand, key=lambda c: rang[c[2]])
        if not cand or (len(cand) > 1 and rang[cand[0][2]] == rang[cand[1][2]] and dist(cand[0], cand[1]) > 5):
            raise KeyError(f"localitate necunoscută sau ambiguă: {text} ({len(cand)})")
        return cand[0][:2]

    def traseu(self, cheie):
        if cheie in self._trasee:
            return self._trasee[cheie]
        d = self.cfg["trasee"][cheie]
        cf = d.get("cf", False)
        retea = self.feroviar if cf else self.rutier
        ref = "CF" if cf else d.get("ref", cheie)
        puncte, repere = [], []
        noduri = []
        for w in d["prin"]:
            w, km = (w[0], w[1]) if isinstance(w, list) and isinstance(w[0], str) else (w, None)
            p = self.loc(w, self.gari if cf else None)
            if d.get("direct"):
                noduri.append((p, km))
                continue
            n, dn = retea.cel_mai_apropiat(p, ref if ref in retea.refuri else None)
            if dn > d.get("raza", 8):
                raise ValueError(f"{cheie}: {w} e la {dn:.1f} km de rețea ({ref})")
            retea.punte(n)
            noduri.append((n, km))
        puncte = [noduri[0][0]]
        if noduri[0][1] is not None:
            repere.append((0, noduri[0][1]))
        for (a, _), (b, km) in zip(noduri, noduri[1:]):
            seg = [a, b] if d.get("direct") else retea.drum(a, b, ref)
            if not seg:
                raise ValueError(f"{cheie}: fără legătură între {a} și {b}")
            puncte += seg[1:]
            if km is not None:
                repere.append((len(puncte) - 1, km))
        lung = cumulat(puncte)
        repere = [(lung[i], k) for i, k in repere] or [(0.0, d.get("km0", 0))]
        if not d.get("fara_borne") and not d.get("direct"):
            repere = self._calibreaza(puncte, lung, repere, ref, cf)
        t = Traseu(puncte, [interpoleaza(x, repere) for x in lung])
        t.repere = repere
        self._trasee[cheie] = t
        return t

    def _calibreaza(self, puncte, lung, repere, ref, cf):
        """Adaugă bornele OSM aflate pe traseu (≤ 40 m) a căror valoare e plauzibilă și coerentă cu vecinele."""
        celule = defaultdict(list)
        for i, p in enumerate(puncte):
            celule[round(p[0], 2), round(p[1], 2)].append(i)
        gasite = []
        for la, lo, km, r, e_cf in self.borne:
            if e_cf != cf or (r and re.match(r"(DN|A|DJ)", r) and r != ref):
                continue
            cand = [i for x in (-.01, 0, .01) for y in (-.01, 0, .01)
                    for i in celule[round(round(la, 2) + x, 2), round(round(lo, 2) + y, 2)]]
            if not cand:
                continue
            i = min(cand, key=lambda j: dist(puncte[j], (la, lo)))
            # vârfurile pot fi rare: distanța la segmentele vecine, nu la vârf
            dmin, x = min((self._la_segment((la, lo), puncte, lung, j) for j in (i - 1, i) if 0 <= j < len(puncte) - 1),
                          default=(9, 0))
            if dmin < 0.04 and abs(interpoleaza(x, repere) - km) < 4 + 0.06 * abs(km):
                gasite.append((x, km))
        gasite.sort()
        bune = []
        for x, km in gasite:
            aprop = [k - y for y, k in gasite if abs(y - x) < 40]
            if abs((km - x) - statistics.median(aprop)) < 1.5:
                bune.append((x, km))
        rez = sorted(set(repere) | set(bune))
        final = [rez[0]]
        for x, k in rez[1:]:   # kilometrul trebuie să crească odată cu distanța
            if x - final[-1][0] > 0.2 and 0.7 < (k - final[-1][1]) / (x - final[-1][0]) < 1.4:
                final.append((x, k))
            elif (x, k) in repere:
                final = [f for f in final if f in repere or f[1] < k] + [(x, k)]
        return final

    @staticmethod
    def _la_segment(p, puncte, lung, j):
        a, b = puncte[j], puncte[j + 1]
        k = math.cos(math.radians(p[0]))
        ax, ay, bx, by = (a[1] - p[1]) * k, a[0] - p[0], (b[1] - p[1]) * k, b[0] - p[0]
        dx, dy = bx - ax, by - ay
        t = max(0, min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) if dx or dy else 0
        q = (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
        return dist(p, q), lung[j] + t * (lung[j + 1] - lung[j])


# ---------------------------------------------------------------- textul autorizației

KM = r"(\d{1,3})\s?\+\s?(\d{2,4})(?:[.,]\d+)?"
RE_ELEMENT = re.compile(
    r"(?P<nou>\|)|\b(?P<ref>dnc\s?b|(?:dn|dj|dc|a)\s?\d+(?:\s?[a-z]{1,2}(?=[\s,;:.)\-–]|km|$))?(?=[\s,;:.)(\-–/k]|$))|(?P<km>" + KM + ")")


def pozitii(text):
    """[(ref, km1, km2)] din text folded: kilometrii se atribuie ultimului drum numit; „a – b” devine interval."""
    text = re.sub(r"\((?:km\s*)?" + KM + r"\)", " ", text)                  # „90+265 (88+808)”: kilometraj vechi
    text = re.sub(r"\bdn\s?(\d+)\s([a-e])(?=[\s,]+km)", r"dn\1\2", text)     # „DN 15 C, km”
    text = re.sub(r"drumul national (?=\d)", "dn ", text)
    rez, ref, prec_sfarsit, deschis = [], None, None, False
    for m in RE_ELEMENT.finditer(text):
        if m.group("nou"):   # titlu | obiect
            ref, prec_sfarsit = None, None
            continue
        if m.group("ref"):
            ref = re.sub(r"\s", "", m.group("ref")).upper()
            ref = re.sub(r"(?<=\d)(KM|LA|DE|PE|CU|IN|SI|DR)$", "", ref)
            prec_sfarsit = None
            continue
        a, b = re.match(KM, m.group("km")).groups()
        km = int(a) + int(b) / 10 ** len(b)
        intre = text[prec_sfarsit:m.start()] if prec_sfarsit is not None else None
        if deschis and intre is not None and re.fullmatch(r"\s*(?:-|–|—|÷|/|la|pana la)?\s*(?:-|–)?\s*(?:km\.?)?\s*", intre) \
                and intre.strip() not in ("", "km") and km > rez[-1][1]:
            rez[-1] = (rez[-1][0], rez[-1][1], km)
            deschis = False
        else:
            rez.append((ref, km, None))
            deschis = True
        prec_sfarsit = m.end()
    return rez


def fara_cuprinzatoare(poz):
    """Elimină intervalele care conțin alte poziții (lungimea întregului obiectiv, când e numit și lotul)."""
    def cuprinde(p, q):
        a, b = p[1], p[2]
        return b is not None and (a, b) != (q[1], q[2]) and a <= q[1] and (q[2] or q[1]) <= b
    poz = list(dict.fromkeys(poz))
    return [p for p in poz if not any(cuprinde(p, q) for q in poz)]


# ---------------------------------------------------------------- date

def citeste():
    randuri = []
    for r in csv.DictReader((RADACINA / "data" / "mt_autorizatii.csv").open(encoding="utf-8")):
        zi = r["data_emitere"].split(".")
        obiect = r["obiect"] if len(r["obiect"]) >= 25 else re.sub(r"^Autoriza\S+ nr\.? ?\d+\s*[-–]?\s*", "", r["titlu"])
        d = {"an": int(r["an"]), "nr": int(r["nr"]), "data": "-".join(reversed(zi)) if len(zi) == 3 else r["publicat"],
             "obiect": obiect.strip(" „”\""), "solicitant": r["solicitant"], "valabilitate": r["valabilitate"],
             "durata": r["durata_executie"], "pdf": r["pdf_autorizatie"], "anexa": r["pdf_anexa"], "url": r["url"],
             "_text": r["titlu"] + " | " + r["obiect"]}
        if d["data"][:4] != r["an"]:   # greșeli de tastare pe site (AC 91/2025 cu data 09.10.2026)
            d["data"] = r["publicat"]
        randuri.append(d)
    tabel = RADACINA / "data" / "mt_autorizatii_tabel.csv"
    for r in csv.DictReader(tabel.open(encoding="utf-8")) if tabel.exists() else []:
        m = re.search(r"(\d+)\s*/\s*(\d{2})\.(\d{2})\.(\d{4})", r["nr_data_ac"])
        randuri.append({"an": int(m.group(4)), "nr": int(m.group(1)), "data": f"{m.group(4)}-{m.group(3)}-{m.group(2)}",
                        "obiect": r["titlu"].strip(" „”\""), "solicitant": r["beneficiar"], "valabilitate": "",
                        "durata": r["durata_executie"], "pdf": "", "anexa": "", "url": r["url"],
                        "amplasament": r["amplasament"], "valoare_lei": r["valoare_lei_fara_tva"],
                        "_text": r["titlu"] + " | " + r["amplasament"]})
    vazute, unice = set(), []
    for d in randuri:   # AC 120/2025 e publicată de două ori
        if (d["an"], d["nr"]) not in vazute:
            vazute.add((d["an"], d["nr"]))
            d["id"] = f"{d['nr']}/{d['an']}"
            unice.append(d)
    return unice


DOMENII = [
    ("aerian", r"aeroport|aihcb|terminal(?:ului)? (?:plecari|sosiri)|parcarea long term|calea de rulare|sisa\b|balizaj|departament vest"),
    ("naval", r"\bport(?:ul|uri|uar|uara)?\b|canalul sulina|ecluza|dana \d|platforma multi|\bdane\b"),
    ("metrou și tramvai", r"metrou|tramvai"),
    ("feroviar", r"cale ferata|caii ferate|feroviar|\bcf\b|\bc\.\s?f\.|statia|statii|treceri|trecerii? la nivel|linia|terasament km|regulator de circulatie|gara de nord|cladire calatori"),
    ("autostrăzi și drumuri expres", r"autostra|drum expres|\ba\d{1,2}\b|\ba3km|descarcare a3|pod suspendat|braila - jijila"),
    ("variante de ocolire și centuri", r"varianta (?:de )?ocoli|varianta ocoli|centur|vo 6f|\bdncb\b|dn cb|\bvoce\b"),
    ("drumuri naționale și alte drumuri", r"."),
]


def domeniu(t, d, fix):
    if fix:
        return fix
    if re.search(r"\bpasaj|panouri fono|\bpod\b|sens giratoriu", t) and re.search(r"\bdn\s?\d", t) and \
            not re.search(r"linia c|treceri|autostra", t):
        return "drumuri naționale și alte drumuri"
    return next(n for n, e in DOMENII if re.search(e, t))


# ---------------------------------------------------------------- localizare

def localizeaza(h, d):
    """Întoarce (precizie, [puncte], [linii], descriere, domeniu impus)."""
    t = fold(d["_text"])
    regula = h.cfg["exceptii"].get(d["id"]) or next((r for r in h.cfg["reguli"] if re.search(r["daca"], t)), None)
    if regula and "loc" in regula:
        p = [h.loc(x, h.gari if regula.get("gara") else None) for x in regula["loc"]]
        return regula.get("precizie", "obiect" if regula.get("gara") else "localitate"), p, [], regula.get("descriere", ""), regula.get("domeniu")
    poz = fara_cuprinzatoare(pozitii(t))
    puncte, linii, desc = [], [], []
    if regula:
        chei = [regula["traseu"]] * max(1, len(poz))
        poz = [(regula["traseu"], a, b) for a, b in regula["km"]] if "km" in regula else poz
        poz = [(k, a, b) for k, (_, a, b) in zip(chei, poz)] if "km" not in regula else poz
        tr, plus = h.traseu(regula["traseu"]), regula.get("plus", 0)
        poz = [(k, a + plus, b and b + plus) for k, a, b in poz]
        poz = [p for p in poz if tr.contine(p[1]) and (p[2] is None or tr.contine(p[2]))]
        poz = list(dict.fromkeys(poz))
        if regula.get("tot") or not poz:
            poz = [(regula["traseu"], tr.km[0], tr.km[-1])]
    for ref, a, b in poz:
        if ref not in h.cfg["trasee"]:
            continue
        tr = h.traseu(ref)
        if not tr.contine(a):
            continue
        if b is not None and tr.contine(b) and b - a > 0.15:
            linii.append(tr.tronson(a, b))
            puncte.append(tr.punct((a + b) / 2))
        else:
            puncte.append(tr.punct(a))
    if not puncte:
        return None, [], [], "", regula.get("domeniu") if regula else None
    lung = sum(cumulat(x)[-1] for x in linii)
    precizie = "tronson" if lung > 3 or (regula and regula.get("tot")) else "km"
    if any(h.cfg["trasee"].get(r, {}).get("sens_nesigur") for r, _, _ in poz):
        precizie = "localitate"   # nu se știe din ce capăt se numără kilometrii
    if regula and regula.get("precizie"):
        precizie = regula["precizie"]
    return precizie, puncte, linii, "", regula.get("domeniu") if regula else None


def simplifica(p, tol):
    """Douglas–Peucker, toleranță în km."""
    if len(p) < 3:
        return p
    pastrat, stiva = {0, len(p) - 1}, [(0, len(p) - 1)]
    while stiva:
        i, j = stiva.pop()
        dm, m = 0, None
        for k in range(i + 1, j):
            d, _ = Harta._la_segment(p[k], [p[i], p[j]], [0, 1], 0)
            if d > dm:
                dm, m = d, k
        if m and dm > tol:
            pastrat.add(m)
            stiva += [(i, m), (m, j)]
    return [p[i] for i in sorted(pastrat)]


def verifica(h, randuri):
    """Distanța dintre poziția kilometrică și localitatea numită în text („la X”, „în localitatea X”, „comuna X”)."""
    for d in randuri:
        if d["_precizie"] not in ("km", "tronson"):
            continue
        nume = re.findall(r"(?:\bla|localitatea|comuna|orasul|oras|municipiul|com\.|uat|u\.a\.t\.) ([a-z]+(?:[ -][a-z]+)?)", fold(d["_text"]))
        cel_mai = []
        for n in nume:
            for v in (n, n.split(" ")[0]):
                if v in h.localitati:
                    cel_mai.append((min(dist(c, p) for c in h.localitati[v] for p in d["_puncte"]), v))
                    break
        if cel_mai:
            km, n = min(cel_mai)
            print(f"{km:6.1f} km  {d['id']:>9}  {n:<22} {d['obiect'][:110]}")


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--verifica", action="store_true", help="afișează abaterea față de localitatea numită în text")
    a = ap.parse_args()
    h = Harta(json.loads(CONFIG.read_text("utf-8")))
    randuri = citeste()
    erori = set()
    for d in randuri:
        try:
            d["_precizie"], d["_puncte"], d["_linii"], _, fix = localizeaza(h, d)
        except (KeyError, ValueError) as e:
            erori.add(str(e))
            d["_precizie"], d["_puncte"], d["_linii"], fix = None, [], [], None
        d["domeniu"] = domeniu(fold(d["_text"]), d, fix)
    for e in sorted(erori):
        print("!", e, file=sys.stderr)
    if a.verifica:
        verifica(h, randuri)

    puncte, trasee, rest = [], [], []
    for d in randuri:
        prop = {k: v for k, v in d.items() if not k.startswith("_") and v not in ("", None)}
        prop["precizie"] = d["_precizie"] or "nelocalizată"
        geo = None
        if d["_puncte"]:
            c = [[round(p[1], 5), round(p[0], 5)] for p in d["_puncte"]]
            geo = {"type": "Point", "coordinates": c[0]} if len(c) == 1 else {"type": "MultiPoint", "coordinates": c}
        puncte.append({"type": "Feature", "properties": prop, "geometry": geo})
        if d["_linii"]:
            trasee.append({"type": "Feature", "properties": {"id": d["id"]}, "geometry": {
                "type": "MultiLineString",
                "coordinates": [[[round(p[1], 5), round(p[0], 5)] for p in simplifica(x, 0.02)] for x in d["_linii"]]}})
        if d["_precizie"] in (None, "localitate"):
            rest.append([d["id"], prop["precizie"], d["obiect"], d["url"]])
    for nume, lista in (("mt_autorizatii.geojson", puncte), ("mt_autorizatii_trasee.geojson", trasee)):
        (IESIRE / nume).write_text(json.dumps({"type": "FeatureCollection", "features": lista},
                                              ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
    with (IESIRE / "mt_autorizatii_de_verificat.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["autorizatie", "precizie", "obiect", "url"])
        w.writerows(rest)
    nr = defaultdict(int)
    for d in randuri:
        nr[d["_precizie"] or "nelocalizată"] += 1
    print(f"{len(randuri)} autorizații: " + ", ".join(f"{k} {v}" for k, v in sorted(nr.items())), file=sys.stderr)


if __name__ == "__main__":
    main()
