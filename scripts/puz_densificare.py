#!/usr/bin/env python3
"""Densificarea cartierelor prin PUZ-uri: locuitorii noi pe zonele MVA–MVI, față de populația existentă.

Intrări: public/data/puz_iasi.geojson, public/data/puz_mobilitate.json (scenariul de construire realist / maxim,
scenariul de mobilitate RPL, locurile de muncă), public/data/iasi_17_zone_mva_mvi.geojson și populația existentă pe
cele 17 zone din harta accesibilității (public/accesibilitate/data/general.json: WorldPop 2020 pe caroiaj de 100 m),
redusă proporțional la totalul RPL 2021.

Rezultat: public/data/puz_densificare.json, pentru pagina /puz/densificare.html.
Rulare: python scripts/puz_densificare.py   (doar biblioteca standard)
"""
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
POP = ROOT / "public" / "accesibilitate" / "data" / "general.json"
OUT = DATA / "puz_densificare.json"
AUTOR = "Prelucrarea și integrarea datelor: dr. geogr. Adrian Covăsnianu"
RPL_IASI = 271692   # rezidenți, municipiul Iași, RPL 2021 (Tab. 1.22)
APPROVED = {"aprobat", "modificare"}
SUMS = {"apartamente": "realist_apartamente", "locuitori_realist": "realist_locuitori",
        "locuitori_maxim": "maxim_locuitori", "auto_varf": "realist_RPL_auto_varf",
        "deplasari_zi": "realist_RPL_deplasari_zi", "locuri_munca": "locuri_munca",
        "deplasari_atrase_zi": "realist_atractie_lm_deplasari_zi"}


def norm(s):
    return re.sub(r"[\s\-–]+", "", (s or "").lower())


def aggregate(features, mob, key):
    """Totaluri pe grup (key(feature) → cheie) pentru PUZ-urile aprobate și localizate."""
    groups = defaultdict(Counter)
    for f in features:
        p = f["properties"]
        if p.get("statut") not in APPROVED or not f.get("geometry"):
            continue
        m = mob.get(p["hcl"], {})
        g = groups[key(p)]
        g["puz"] += 1
        g["ha"] += (p.get("suprafata_mp") or 0) / 1e4
        for k, mk in SUMS.items():
            g[k] += m.get(mk) or 0
        if (p.get("data") or "") >= "2021":
            g["locuitori_din_2021"] += m.get("realist_locuitori") or 0
        if m.get("acces_tp_800m") is not None:
            g["_loc_acc"] += m.get("realist_locuitori") or 0
            if m.get("acces_tramvai_tren_800m"):
                g["_loc_tram"] += m.get("realist_locuitori") or 0
    return groups


def finish(g, pop):
    out = {k: round(g[k]) for k in ("puz", *SUMS, "locuitori_din_2021")}
    out["populatie_existenta"] = pop
    pct = lambda v: round(100 * v / pop, 1) if pop else None
    out.update(crestere_realist_pct=pct(g["locuitori_realist"]), crestere_maxim_pct=pct(g["locuitori_maxim"]),
               crestere_din_2021_pct=pct(g["locuitori_din_2021"]),
               densitate_umana=round((g["locuitori_realist"] + g["locuri_munca"]) / g["ha"]) if g["ha"] else None,
               tramvai_800m_pct=round(100 * g["_loc_tram"] / g["_loc_acc"], 1) if g["_loc_acc"] else None)
    return out


def label_point(geometry):
    """Centrul de greutate al celui mai mare inel exterior (punctul pentru eticheta de pe hartă)."""
    rings = [geometry["coordinates"][0]] if geometry["type"] == "Polygon" else [p[0] for p in geometry["coordinates"]]
    best = None
    for r in rings:
        a = cx = cy = 0.0
        for (x0, y0), (x1, y1) in zip(r, r[1:] + r[:1]):
            c = x0 * y1 - x1 * y0
            a += c
            cx += (x0 + x1) * c
            cy += (y0 + y1) * c
        if a and (best is None or abs(a) > abs(best[0])):
            best = (a, cx / (3 * a), cy / (3 * a))
    return [round(best[1], 5), round(best[2], 5)] if best else None


def main():
    features = json.loads((DATA / "puz_iasi.geojson").read_text(encoding="utf-8"))["features"]
    mob = json.loads((DATA / "puz_mobilitate.json").read_text(encoding="utf-8"))
    zones = json.loads((DATA / "iasi_17_zone_mva_mvi.geojson").read_text(encoding="utf-8"))["features"]
    units = json.loads(POP.read_text(encoding="utf-8"))["u"]
    base = {norm(u["n"]): u["pop"] for u in units if u.get("t") == "cartier"}
    scale = RPL_IASI / sum(base.values())

    by_zone = aggregate(features, mob["puz"], lambda p: p.get("zona_id") or "")
    zone_rows = []
    for z in zones:
        pr = z["properties"]
        name = pr.get("zone_name") or pr.get("name") or pr.get("canonical_name")
        pop = base.get(norm(name))
        row = {"id": pr["zone_id"], "nume": name, "eticheta": label_point(z["geometry"]),
               **finish(by_zone.get(pr["zone_id"], Counter()), round(pop * scale) if pop else None)}
        zone_rows.append(row)
    total = Counter()
    for k, g in by_zone.items():
        if k:
            total.update(g)
    by_osm = aggregate(features, mob["puz"], lambda p: (p.get("cartier") or "", p.get("zona") or ""))
    osm = sorted(({"cartier": k[0] or "(fără cartier OSM)", "zona": k[1], "puz": g["puz"],
                   "locuitori_realist": round(g["locuitori_realist"]), "locuitori_maxim": round(g["locuitori_maxim"]),
                   "auto_varf": round(g["auto_varf"])} for k, g in by_osm.items()),
                  key=lambda r: -r["locuitori_realist"])
    meta = {"autor": AUTOR, "scenariu": "construire realist (și maxim), mobilitate RPL 2021, atracție pe locuri de muncă",
            "populatie_existenta": "WorldPop 2020 (caroiaj 100 m) pe zone, redusă proporțional la RPL 2021 (271.692)",
            "tramvai_800m_pct_municipiu": mob["metadata"]["totaluri"].get("realist_locuitori_acces_tramvai_tren_800m_pct"),
            "nota": "PUZ-urile aprobate în 2016–2020 pot fi deja construite (incluse în populația existentă): "
                    "creșterea din PUZ-urile 2021–2026 e limita de jos, scenariul realist cu toate PUZ-urile e limita de sus"}
    OUT.write_text(json.dumps({"metadata": meta, "municipiu": finish(total, RPL_IASI), "zone": zone_rows,
                               "cartiere_osm": osm[:12]}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    t = finish(total, RPL_IASI)
    print(f"Densificare → {OUT.relative_to(ROOT)}: {t['locuitori_realist']} locuitori noi (+{t['crestere_realist_pct']}%), "
          f"{len(zone_rows)} zone")


if __name__ == "__main__":
    main()
