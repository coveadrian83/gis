#!/usr/bin/env python3
"""Colectarea TomTom pentru Studiul 8 (Imobilitatea traficului în zona Bucium), Volumul II.

Rulează din acțiunea GitHub .github/workflows/tomtom-iasi-sud.yml, pornită din 15 în 15 minute între 06:30 și 09:00,
luni–vineri, de funcția Netlify netlify/functions/tomtom-sud-pornire.mjs. Rezultatele se salvează pe branch-ul
date/tomtom (NU pe main), în data/tomtom/iasi_sud/colectare/AAAA-LL-ZZ/.

O rulare `live+flux --nucleu`: timpul în trafic real, fără trafic și istoric tipic pe 110 perechi OD (11 origini din
sud × 10 destinații) și pe traseele-etalon cu coordonate complete (Routing API), plus viteza curentă și viteza în flux
liber pe cele 72 de puncte „nucleu” (Traffic Flow API): ~185 de cereri. 11 rulări pe zi ≈ 2.035 de cereri.

Cheia: variabila de mediu TOMTOM_KEY (în acțiune, secretul GitHub TOMTOM_KEY_SUD — cheia „Claude KEY”, separată de
cheia colectării de vârf). Nu se scrie niciodată în fișiere sau în jurnal. Doar biblioteca standard Python 3.9+.

  python3 scripts/tomtom_iasi_sud.py live+flux --nucleu --out <dosar>
  python3 scripts/tomtom_iasi_sud.py predictiv --out <dosar> [--zi AAAA-LL-ZZ]
  python3 scripts/tomtom_iasi_sud.py test

Opțiuni: --config <dosar> (implicit data/tomtom/iasi_sud: zone.csv, trasee_etalon.csv, puncte_flux.csv),
--nucleu, --perechi N, --buget N (plafon zilnic propriu, implicit 2050), --zi AAAA-LL-ZZ (modul predictiv).
"""
import csv
import datetime as dt
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

RADACINA = Path(__file__).resolve().parent.parent
CONFIG_IMPLICIT = RADACINA / "data" / "tomtom" / "iasi_sud"
TZ = ZoneInfo("Europe/Bucharest")
BAZA = "https://api.tomtom.com"
PAUZA = 0.25  # secunde între cereri (sub limita de 5 cereri pe secundă)
ORE_PREDICTIV = ["03:00", "06:30", "07:00", "07:30", "08:00", "08:30", "12:00", "16:30", "17:30"]


def acum():
    return dt.datetime.now(TZ)


def slot(t):
    """Sfertul de oră cel mai apropiat (07:29 → 07:30), ca rulările pornite cu câteva secunde întârziere să aibă
    aceeași etichetă."""
    m = round((t.hour * 60 + t.minute + t.second / 60) / 15) * 15
    return f"{m // 60 % 24:02d}:{m % 60:02d}"


def citeste(dosar, nume):
    with open(Path(dosar) / nume, encoding="utf-8") as f:
        return list(csv.DictReader(f))


def perechi(config, limita=None):
    """Perechile OD (fiecare origine O × fiecare destinație D), apoi traseele-etalon cu coordonate complete."""
    z = citeste(config, "zone.csv")
    o = [x for x in z if x["rol"] == "O"]
    d = [x for x in z if x["rol"] == "D"]
    p = [(a["id"], a["nume"], a["lat"], a["lon"], b["id"], b["nume"], b["lat"], b["lon"]) for a in o for b in d]
    for t in citeste(config, "trasee_etalon.csv"):
        if all(t[k].strip() for k in ("o_lat", "o_lon", "d_lat", "d_lon")):
            p.append((t["id"], t["traseu"], t["o_lat"], t["o_lon"], t["id"] + "_D", t["traseu"], t["d_lat"], t["d_lon"]))
    return p[:limita] if limita else p


class Colector:
    def __init__(self, cheie, out, buget, urlopen=urllib.request.urlopen, pauza=PAUZA):
        self.cheie, self.buget, self.urlopen, self.pauza = cheie, buget, urlopen, pauza
        self.out = Path(out)
        self.zi = self.out / "colectare" / acum().date().isoformat()
        self.zi.mkdir(parents=True, exist_ok=True)
        (self.out / "geometrii").mkdir(parents=True, exist_ok=True)
        self.f_contor = self.zi / "contor_cereri.json"
        self.n = json.loads(self.f_contor.read_text()).get("cereri", 0) if self.f_contor.exists() else 0

    def _salveaza_contor(self):
        self.f_contor.write_text(json.dumps({"cereri": self.n}))

    def _curata(self, text):
        return str(text).replace(self.cheie, "***") if self.cheie else str(text)

    def cere(self, url, params):
        if self.n >= self.buget:
            return {"_eroare": "buget", "_mesaj": f"plafonul zilnic de {self.buget} cereri"}
        full = url + "?" + urllib.parse.urlencode(dict(params, key=self.cheie), safe=":,")
        for i in range(3):
            try:
                with self.urlopen(full, timeout=30) as r:
                    self.n += 1
                    rez = json.loads(r.read().decode("utf-8"))
                    time.sleep(self.pauza)
                    return rez
            except urllib.error.HTTPError as e:
                self.n += 1
                if e.code in (429, 503) and i < 2:
                    time.sleep(3 * (i + 1))
                    continue
                return {"_eroare": e.code, "_mesaj": self._curata(e.read().decode("utf-8", "replace")[:200])}
            except Exception as e:  # rețea
                if i < 2:
                    time.sleep(3)
                    continue
                return {"_eroare": "retea", "_mesaj": self._curata(e)[:200]}
            finally:
                self._salveaza_contor()

    def scrie(self, nume, rand):
        p = self.zi / nume
        nou = not p.exists()
        with open(p, "a", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(rand.keys()))
            if nou:
                w.writeheader()
            w.writerow(rand)

    def ruta(self, p, depart_at=None):
        url = f"{BAZA}/routing/1/calculateRoute/{p[2]},{p[3]}:{p[6]},{p[7]}/json"
        q = {"traffic": "true", "travelMode": "car", "routeType": "fastest", "computeTravelTimeFor": "all",
             "routeRepresentation": "polyline"}
        if depart_at:
            q["departAt"] = depart_at
        rez = self.cere(url, q)
        g = self.out / "geometrii" / f"ruta_{p[0]}__{p[4]}.geojson"
        if "routes" in rez and not g.exists():
            pts = [[x["longitude"], x["latitude"]] for leg in rez["routes"][0]["legs"] for x in leg["points"]]
            g.write_text(json.dumps({"type": "Feature", "properties": {"o": p[0], "d": p[4]},
                                     "geometry": {"type": "LineString", "coordinates": pts}}))
        return rez

    @staticmethod
    def rand_ruta(mod, eticheta, moment, p, rez):
        r = {"mod": mod, "moment": moment, "slot": eticheta, "o_id": p[0], "o_nume": p[1], "d_id": p[4], "d_nume": p[5]}
        s = rez["routes"][0]["summary"] if "routes" in rez else {}
        r.update(lungime_m=s.get("lengthInMeters", ""), timp_s=s.get("travelTimeInSeconds", ""),
                 intarziere_s=s.get("trafficDelayInSeconds", ""),
                 timp_fara_trafic_s=s.get("noTrafficTravelTimeInSeconds", ""),
                 timp_istoric_s=s.get("historicTrafficTravelTimeInSeconds", ""),
                 timp_live_incidente_s=s.get("liveTrafficIncidentsTravelTimeInSeconds", ""),
                 eroare="" if s else f"{rez.get('_eroare')}: {rez.get('_mesaj', '')[:120]}")
        return r

    def live(self, config, limita=None):
        t = acum()
        n = 0
        for p in perechi(config, limita):
            rez = self.ruta(p)
            self.scrie("rute_live.csv", self.rand_ruta("live", slot(t), acum().isoformat(timespec="seconds"), p, rez))
            n += 1
        return n

    def flux(self, config, nucleu, limita=None):
        t = acum()
        pts = citeste(config, "puncte_flux.csv")
        if nucleu:
            pts = [x for x in pts if x["nucleu"] == "1"]
        pts = pts[:limita] if limita else pts
        url = f"{BAZA}/traffic/services/4/flowSegmentData/absolute/12/json"
        for x in pts:
            rez = self.cere(url, {"point": f"{x['lat']},{x['lon']}", "unit": "KMPH"})
            f = rez.get("flowSegmentData") or {}
            self.scrie("flux_live.csv", {
                "moment": acum().isoformat(timespec="seconds"), "slot": slot(t), "punct": x["id"], "cat": x["cat"],
                "strada": x["strada"], "frc": f.get("frc", ""), "viteza_curenta": f.get("currentSpeed", ""),
                "viteza_flux_liber": f.get("freeFlowSpeed", ""), "timp_curent_s": f.get("currentTravelTime", ""),
                "timp_flux_liber_s": f.get("freeFlowTravelTime", ""), "incredere": f.get("confidence", ""),
                "inchis": f.get("roadClosure", ""),
                "eroare": "" if f else f"{rez.get('_eroare')}: {rez.get('_mesaj', '')[:120]}"})
            g = self.out / "geometrii" / f"segment_{x['id']}.geojson"
            if f and not g.exists():
                c = [[q["longitude"], q["latitude"]] for q in f.get("coordinates", {}).get("coordinate", [])]
                g.write_text(json.dumps({"type": "Feature", "properties": {"punct": x["id"], "strada": x["strada"],
                                                                           "frc": f.get("frc")},
                                         "geometry": {"type": "LineString", "coordinates": c}}))
        return len(pts)

    def predictiv(self, config, zi, limita=None):
        n = 0
        for ora in ORE_PREDICTIV:
            h, m = map(int, ora.split(":"))
            t = dt.datetime(zi.year, zi.month, zi.day, h, m, tzinfo=TZ)
            for p in perechi(config, limita):
                rez = self.ruta(p, depart_at=t.isoformat(timespec="seconds"))
                self.scrie("rute_predictiv.csv", self.rand_ruta("predictiv", f"{zi.isoformat()} {ora}",
                                                                acum().isoformat(timespec="seconds"), p, rez))
                n += 1
        return n


def main(argv):
    if not argv or argv[0] not in ("live", "flux", "live+flux", "predictiv", "test"):
        print(__doc__)
        return 0
    cmd = argv[0]
    opt = lambda k, d=None: argv[argv.index(k) + 1] if k in argv else d  # noqa: E731
    cheie = os.environ.get("TOMTOM_KEY", "").strip()
    if not cheie:
        print("Lipsește cheia: variabila de mediu TOMTOM_KEY.")
        return 1
    config = Path(opt("--config", CONFIG_IMPLICIT))
    out = Path(opt("--out", RADACINA / "data" / "tomtom" / "iasi_sud"))
    limita = int(opt("--perechi")) if "--perechi" in argv else None
    c = Colector(cheie, out, int(opt("--buget", 2050)))
    inainte = c.n
    print(f"[{acum():%Y-%m-%d %H:%M}] {cmd} · slot {slot(acum())} · cereri azi înainte: {inainte}")
    if cmd == "test":
        limita = 1
    if cmd in ("live", "live+flux", "test"):
        print(f"  rute: {c.live(config, limita)}")
    if cmd in ("flux", "live+flux", "test"):
        print(f"  puncte de viteză: {c.flux(config, '--nucleu' in argv, 1 if cmd == 'test' else None)}")
    if cmd == "predictiv":
        zi = dt.date.fromisoformat(opt("--zi")) if "--zi" in argv else acum().date() + dt.timedelta(days=7)
        print(f"  predictiv {zi}: {c.predictiv(config, zi, limita)} rute")
    print(f"  cereri azi după: {c.n}" + (" (plafon atins)" if c.n >= c.buget else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
