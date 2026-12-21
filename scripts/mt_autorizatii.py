#!/usr/bin/env python3
"""Autorizațiile de construire emise de Ministerul Transporturilor și Infrastructurii (MTI).

Sursa: https://mt.ro/interes-public/alte-informatii/autorizatii-de-construire
Fiecare an are o categorie (…/autorizatii-<an>) cu câte o pagină pe autorizație; adresele diferă de la an la
an (a9, a2022-61, autorizatia2025-113), așa că paginile se găsesc din listele categoriei (paginare ?start=N).
Din 2026 categoria are în plus o subcategorie „arhiva-autorizatii-<an>” (aceleași pagini) și un tabel
(„tabel-autorizatii-<an>”, formatul Legii 169/2026) cu beneficiar, amplasament, valoare, POT/CUT etc.

Din fiecare pagină se extrag: numărul și data autorizației, obiectul lucrării, solicitantul (din 2024), numărul cererii,
valabilitatea, durata de execuție și linkurile către PDF-uri: autorizația, anexa, alte documente (îndreptări de
eroare, rectificări) și, separat, linkurile spre documentele altei autorizații (greșeli de pe site).

mt.ro refuză adesea conexiunile din afara României. Dacă nu răspunde direct, scriptul trece automat
prin cititorul public r.jina.ai (care descarcă pagina de pe serverele lui), cu cel mult 20 de cereri pe minut.
Alternativ, salvați paginile din browser într-un director și rulați cu --din-fisiere <director> (fără rețea).

Rulare (doar biblioteca standard Python):
    python scripts/mt_autorizatii.py                     # anii 2021–anul curent
    python scripts/mt_autorizatii.py --ani 2025,2026
    python scripts/mt_autorizatii.py --descarca-pdf      # salvează și PDF-urile în cache/mt_autorizatii/pdf/
    python scripts/mt_autorizatii.py --din-fisiere ~/Downloads/mt
Rezultate: data/mt_autorizatii.csv, data/mt_autorizatii.json (câte un rând pe pagina de autorizație),
           data/mt_autorizatii_tabel.csv (rândurile tabelelor anuale, unde există),
           data/mt_autorizatii_sumar.json (pe ani, luni, tipuri de lucrări, beneficiari),
           data/mt_autorizatii_moldova.csv (autorizațiile care privesc județele Moldovei).
Cache HTML (nu se publică): cache/mt_autorizatii/.
"""
import argparse
import csv
import datetime as dt
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

BAZA = "https://mt.ro"
CATEGORIE = "/interes-public/alte-informatii/autorizatii-de-construire"
RADACINA = Path(__file__).resolve().parent.parent
CACHE = RADACINA / "cache" / "mt_autorizatii"
IESIRE_CSV = RADACINA / "data" / "mt_autorizatii.csv"
IESIRE_JSON = RADACINA / "data" / "mt_autorizatii.json"
IESIRE_TABEL = RADACINA / "data" / "mt_autorizatii_tabel.csv"
IESIRE_SUMAR = RADACINA / "data" / "mt_autorizatii_sumar.json"
IESIRE_MOLDOVA = RADACINA / "data" / "mt_autorizatii_moldova.csv"
# Județele Moldovei istorice (partea din România) și orașele lor reședință, pentru filtrul regional.
MOLDOVA = {
    "Suceava": ["suceava", "rădăuți", "radauti", "fălticeni", "falticeni", "câmpulung moldovenesc", "vatra dornei",
                "gura humorului", "dornești", "dornesti", "dn2h", "dn 2h"],
    "Botoșani": ["botoșani", "botosani", "dorohoi", "săveni", "darabani"],
    "Neamț": ["neamț", "neamt", "roman", "târgu neamț", "bicaz"],
    "Iași": ["iași", "iasi", "pașcani", "pascani", "târgu frumos", "tg. frumos", "hârlău", "ungheni"],
    "Bacău": ["bacău", "bacau", "onești", "onesti", "moinești", "moinesti", "comănești", "buhuși", "răcăciuni"],
    "Vaslui": ["vaslui", "bârlad", "barlad", "huși", "husi", "negrești"],
    "Vrancea": ["vrancea", "focșani", "focsani", "adjud", "mărășești", "marasesti", "panciu"],
    "Galați": ["galați", "galati", "tecuci", "târgu bujor", "cosmești"],
}
CITITOR = "https://r.jina.ai/"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"
PAUZA = 1.0  # secunde între cereri directe
PAUZA_CITITOR = 3.2  # r.jina.ai: cel mult 20 de cereri pe minut fără cheie
AN_START = 2021

CAMPURI = [
    "an", "nr", "data_emitere", "titlu", "obiect", "solicitant", "nr_inregistrare_cerere",
    "nr_inregistrare_autorizatie", "valabilitate", "durata_executie",
    "pdf_autorizatie", "pdf_anexa", "alte_pdf", "pdf_alta_autorizatie", "publicat", "url",
]
# Coloanele tabelului anual (Legea 169/2026), în ordinea de pe site: 0, a), a1), b) … j)
CAMPURI_TABEL = [
    "nr_crt", "nr_data_ac", "beneficiar", "titlu", "amplasament", "capacitati_tehnice", "pot_cut",
    "retrageri", "suprafete_construite", "suprafata_teren", "regim_inaltime", "valoare_lei_fara_tva",
    "durata_executie", "aviz_patrimoniu", "aviz_mediu", "plan_situatie", "fatade",
]
prin_cititor = False  # devine True la primul refuz al conexiunii directe


# ---------------------------------------------------------------- rețea

def _cere(url, antete, pauza):
    req = urllib.request.Request(url, headers=antete)
    for incercare in range(4):
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                date = r.read()
            time.sleep(pauza)
            return date
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if incercare == 3 or e.code not in (429, 500, 502, 503, 504):
                raise
            time.sleep(20 if e.code == 429 else 2 ** (incercare + 1))
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if incercare == 3:
                raise
            time.sleep(2 ** (incercare + 1))


def descarca(url, binar=False):
    """Întoarce conținutul URL-ului sau None la 404. Folosește cache pe disc."""
    global prin_cititor
    cheie = re.sub(r"[^A-Za-z0-9._-]+", "_", url.replace(BAZA, ""))[:180] or "index"
    fisier = CACHE / ("pdf" if binar else "html") / cheie
    if fisier.exists():
        return fisier.read_bytes() if binar else fisier.read_text("utf-8")
    direct = {"User-Agent": UA, "Accept-Language": "ro-RO,ro;q=0.9"}
    date = None
    if not prin_cititor or binar:
        try:
            date = _cere(url, direct, PAUZA)
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            if binar:
                raise
            print(f"mt.ro nu răspunde direct ({e}); continui prin {CITITOR}", file=sys.stderr)
            prin_cititor = True
    if prin_cititor and not binar:
        date = _cere(CITITOR + url, {"X-Return-Format": "html", "User-Agent": UA}, PAUZA_CITITOR)
        # Cititorul întoarce 200 și pentru paginile lipsă; Joomla le marchează cu „404”.
        if date is not None and b'itemprop="articleBody"' not in date and b'<table' not in date \
                and b'list-title' not in date and b'"404"' in date[:5000]:
            date = None
    if date is None:
        return None
    fisier.parent.mkdir(parents=True, exist_ok=True)
    fisier.write_bytes(date)
    return date if binar else date.decode("utf-8", "replace")


# ---------------------------------------------------------------- parsare

def text_curat(fragment):
    t = re.sub(r"<br\s*/?>", " ", fragment, flags=re.I)
    t = re.sub(r"<[^>]+>", "", t)
    t = html.unescape(t).replace(" ", " ").replace("\xa0", " ")
    return re.sub(r"\s+", " ", t).strip(" -–")


def absolut(href):
    return urllib.parse.urljoin(BAZA + "/", html.unescape(href))


def linkuri_categorie(pagina, cale):
    """Din pagina unei categorii: (pagini de listă ?start=N, articole, subcategorii arhiva-/tabel-)."""
    liste, articole, subcat = set(), set(), set()
    for href in re.findall(r'href="(%s(?:/[^"#]+|\?start=\d+))"' % re.escape(cale), pagina):
        href = html.unescape(href)
        rest = href[len(cale) + 1:] if href.startswith(cale + "/") else href[len(cale):]
        if re.fullmatch(r"\?start=\d+", rest):
            liste.add(absolut(href))
            continue
        if not rest or "?" in rest or "/" in rest:
            continue
        (subcat if rest.startswith(("arhiva-", "tabel-")) else articole).add(absolut(href))
    return liste, articole, subcat


def parseaza_articol(pagina, url=""):
    """Extrage câmpurile unei autorizații din HTML-ul paginii ei. Întoarce None dacă nu e o autorizație."""
    m = re.search(r'<h2[^>]*itemprop="headline"[^>]*>(.*?)</h2>', pagina, re.S)
    if not m:
        return None
    titlu = text_curat(m.group(1))
    if not url:
        m_url = re.search(r'"current_link":"([^"]+)"', pagina)
        url = m_url.group(1).replace("\\/", "/") if m_url else ""
    corp = re.search(r'<div[^>]*itemprop="articleBody"[^>]*>(.*?)(?:<nav|<div class="article|<ul class="pager)', pagina, re.S)
    corp = corp.group(1) if corp else pagina

    r = {c: "" for c in CAMPURI}
    r["titlu"], r["url"] = titlu, url
    m_an = re.search(r"/autorizatii-(\d{4})/", url)
    r["an"] = m_an.group(1) if m_an else ""
    m_pub = re.search(r'itemprop="datePublished">\s*(.*?)\s*<|datetime="([^"]+)" itemprop="datePublished"', pagina, re.S)
    if m_pub:
        r["publicat"] = (m_pub.group(2) or "")[:10] or text_curat(m_pub.group(1) or "")

    m_nr = re.search(r"nr\.?\s*(\d+)", titlu, re.I)
    r["nr"] = m_nr.group(1) if m_nr else ""
    m_ob = re.search(r"nr\.?\s*\d+\s*[-–]\s*(.+)$", titlu, re.I)
    r["obiect"] = (m_ob.group(1) if m_ob else titlu).strip()

    # Primul paragraf: „Autorizatie 09/11.03.2021 - descarcare”
    m_ac = re.search(r"Autoriza[tț]i[ea]\s*(?:nr\.?)?\s*(\d+)\s*/\s*(\d{1,2}\.\d{1,2}\.\d{4})", text_curat(corp), re.I)
    if m_ac:
        r["nr"] = r["nr"] or str(int(m_ac.group(1)))
        r["data_emitere"] = m_ac.group(2)

    for li in re.findall(r"<li[^>]*>(.*?)</li>", corp, re.S):
        t = text_curat(li)
        m_li = re.match(r"(.*?)\s[-–]\s*(.*)$", t)
        if not m_li:
            continue
        cheie, val = m_li.groups()
        k = cheie.lower()
        val = val.strip()
        if "cerere" in k:
            r["nr_inregistrare_cerere"] = val
        elif "continut" in k or "conținut" in k:
            r["obiect"] = val.strip("„”\"“ ") or r["obiect"]
        elif "autoriza" in k and ("data" in k or "numar" in k or "număr" in k):
            r["nr_inregistrare_autorizatie"] = val
            if not r["data_emitere"]:
                m_d = re.search(r"\d{1,2}\.\d{1,2}\.\d{4}", val)
                r["data_emitere"] = m_d.group(0) if m_d else ""
        elif "valabilitate" in k:
            r["valabilitate"] = val
        elif "executie" in k or "execuție" in k:
            r["durata_executie"] = val

    # Din 2024 datele sunt într-un tabel: orizontal (rând de antet + rând de valori) sau vertical (etichetă | valoare).
    # Uneori antetul și valorile sunt în două tabele separate, așa că rândurile tuturor tabelelor se citesc împreună.
    randuri = [celule(x) for t in re.findall(r"<table.*?</table>", corp, re.S)
               for x in re.findall(r"<tr[^>]*>(.*?)</tr>", t, re.S)]
    randuri = [x for x in randuri if any(x)]
    if randuri:
        if len(randuri) == 2 and len(randuri[0]) > 2:
            perechi = zip(randuri[0], randuri[1])
        else:
            perechi = [(x[0], x[1]) for x in randuri if len(x) >= 2]
        for eticheta, val in perechi:
            k = eticheta.lower()
            if not val:
                continue
            if k.startswith("nr./data") or k.startswith("nr/data"):
                m_d = re.search(r"(\d+)\s*/\s*(\d{1,2}\.\d{1,2}\.\d{4})", val)
                if m_d:
                    r["nr"] = r["nr"] or str(int(m_d.group(1)))
                    r["data_emitere"] = r["data_emitere"] or m_d.group(2)
            elif "solicitant" in k and "cerere" not in k:
                r["solicitant"] = val
            elif "cerere" in k:
                r["nr_inregistrare_cerere"] = r["nr_inregistrare_cerere"] or val
            elif "denumire" in k:
                r["obiect"] = val.strip("„”\"“ ") or r["obiect"]
            elif "valabilitate" in k:
                r["valabilitate"] = r["valabilitate"] or val
            elif "execu" in k:
                r["durata_executie"] = r["durata_executie"] or val

    # PDF-uri: eticheta e textul linkului („Text”, „Anexa”) sau, la paginile vechi, textul dinaintea lui
    # („Autorizatie … descarcare”, „Anexa - descarcare”, titlul „Autorizația”/„Anexa” deasupra butonului).
    # Paginile conțin uneori linkuri rătăcite din alte autorizații, fără text; acestea se ignoră.
    alte, straine = [], []
    for m_a in re.finditer(r'<a\s+href="([^"]+\.pdf)"[^>]*>(.*?)</a>', corp, re.S | re.I):
        text = text_curat(m_a.group(2)).lower()
        if not text:
            continue
        link = absolut(m_a.group(1))
        if link in (r["pdf_autorizatie"], r["pdf_anexa"]) or link in alte or link in straine:
            continue
        # Linkuri spre documentele altei autorizații (greșeli de pe site): numărul din numele fișierului
        # (sau, dacă lipsește, cel al dosarului …/<an>/<nr>/) diferă de numărul paginii.
        nume = urllib.parse.unquote(link.rsplit("/", 1)[-1])
        m_nr = re.search(r"AC[\s_]*(?:nr\.?\s*)?0*(\d{1,3})(?!\d)", nume, re.I) or \
            re.search(r"/(\d{1,3})/[^/]+$", link)
        if m_nr and r["nr"] and int(m_nr.group(1)) != int(r["nr"]):
            straine.append(link)
            continue
        inainte = text_curat(corp[max(0, m_a.start() - 300):m_a.start()]).lower()
        if text in ("descarcare", "vizualizare"):
            inainte = inainte.rsplit("descarcare", 1)[-1]
            # eticheta cea mai apropiată de link: „anexa” sau „autorizația”, care apare ultima
            eticheta = "anex" if inainte.rfind("anex") > inainte.rfind("autoriza") else "autoriza"
        else:
            eticheta = text
        # Numele fișierului e cel mai sigur indiciu; eticheta din pagină contează doar când numele nu spune nimic.
        nume_mic = nume.lower()
        if re.search(r"(?:i|î)ndreptare|rectificare|eroare|omisiune", nume_mic):
            eticheta = "altul"
        elif "anex" in nume_mic:
            eticheta = "anex"
        elif re.match(r"ac[\s_]*(?:nr)?", nume_mic):
            eticheta = "autoriza"
        if "anex" in eticheta and not r["pdf_anexa"]:
            r["pdf_anexa"] = link
        elif ("autoriza" in eticheta or eticheta == "text") and not r["pdf_autorizatie"]:
            r["pdf_autorizatie"] = link
        else:
            alte.append(link)
    # Câteva pagini din 2024 au documentele încorporate din Google Drive, în ordinea autorizație, anexă.
    for link in re.findall(r'<iframe[^>]+src="(https://drive\.google\.com/[^"]+)"', corp):
        link = html.unescape(link).replace("/preview", "/view")
        if not r["pdf_autorizatie"]:
            r["pdf_autorizatie"] = link
        elif not r["pdf_anexa"]:
            r["pdf_anexa"] = link
        else:
            alte.append(link)
    r["alte_pdf"] = " ".join(alte)
    r["pdf_alta_autorizatie"] = " ".join(straine)
    return r


def celule(rand):
    """Celulele unui rând de tabel, cu cele unite (colspan) repetate, ca să rămână aliniate cu antetul."""
    rez = []
    for atrib, continut in re.findall(r"<t[dh]([^>]*)>(.*?)</t[dh]>", rand, re.S):
        m = re.search(r'colspan="(\d+)"', atrib)
        rez += [text_curat(continut)] * (int(m.group(1)) if m else 1)
    return rez


def parseaza_tabel(pagina, url=""):
    """Rândurile tabelului anual de autorizații (primul tabel cu antetul „Nr. crt.”)."""
    for tabel in re.findall(r"<table.*?</table>", pagina, re.S):
        randuri = [celule(r) for r in re.findall(r"<tr[^>]*>(.*?)</tr>", tabel, re.S)]
        if not randuri or not randuri[0] or not randuri[0][0].lower().startswith("nr"):
            continue
        antet = randuri[0]
        # Coloanele unite din antet apar de două ori; se păstrează prima apariție a fiecărui titlu.
        pozitii = [i for i, t in enumerate(antet) if t and (i == 0 or t != antet[i - 1])]
        rez = []
        for r in randuri[1:]:
            if not r or not re.fullmatch(r"[1-9]\d*", r[0]):
                continue
            valori = [r[i] if i < len(r) else "" for i in pozitii]
            d = dict(zip(CAMPURI_TABEL, valori + [""] * (len(CAMPURI_TABEL) - len(valori))))
            d = {k: ("" if v in ("-", "–") else v) for k, v in d.items()}
            d["url"] = url
            rez.append(d)
        return rez
    return []


def colecteaza_categorie(cale, articole, tabele, vizitate):
    """Parcurge o categorie (cu paginile ei de listă și subcategoriile) și adună articolele și tabelele."""
    coada = [BAZA + cale]
    while coada:
        url = coada.pop(0)
        if url in vizitate:
            continue
        vizitate.add(url)
        pagina = descarca(url)
        if pagina is None:
            continue
        liste, art, subcat = linkuri_categorie(pagina, cale)
        articole |= art
        coada += sorted(liste - vizitate)
        for sc in sorted(subcat):
            sub = urllib.parse.urlparse(sc).path
            if sub.rsplit("/", 1)[-1].startswith("tabel-"):
                if sc not in vizitate:
                    vizitate.add(sc)
                    tabele[sc] = parseaza_tabel(descarca(sc) or "", sc)
            else:
                colecteaza_categorie(sub, articole, tabele, vizitate)


def ordine(r):
    try:
        return (int(r["an"] or 0), int(r["nr"] or 0))
    except ValueError:
        return (int(r["an"] or 0), 0)


def tip_lucrare(text):
    t = text.lower()
    for tip, chei in [("autostradă", ["autostrad", "a7 ", "a8 "]), ("drum expres", ["drum expres", "drumul expres"]),
                      ("variantă de ocolire / centură", ["ocolire", "centur"]), ("cale ferată", ["feroviar", "cale ferat", "c.f.", "stați"]),
                      ("pod / pasaj", ["pod ", "pod pe", "pasaj", "viaduct"]), ("drum național", ["dn ", "dn", "drum național"])]:
        if any(c in t for c in chei):
            return tip
    return "altele"


def judete_moldova(r):
    # Doar obiectul și titlul: beneficiarul (ex. DRDP Iași) acoperă mai multe județe.
    t = " " + " ".join([r["obiect"], r["titlu"]]).lower()
    # „județul Mureș” explicit, în afara Moldovei, exclude potrivirile prin numele traseului (ex. A8 spre Târgu Neamț).
    m = re.search(r"jude[țţt]ul\s+([a-zăâîșşțţ-]+)", t)
    if m and not any(m.group(1).startswith(j.lower()[:4]) for j in MOLDOVA):
        return []
    # A8 Târgu Mureș – Târgu Neamț: doar secțiunea III (Leghin – Târgu Neamț) intră în Neamț; I și II sunt
    # în Mureș și Harghita, dar rămân în listă ca parte a coridorului.
    if "târgu mureș" in t and re.search(r"sec[țţt]iunea\s+(i|ii)\b", t):
        return ["coridor A8 (Mureș/Harghita)"]
    # Cuvinte întregi, ca „roman” să nu prindă „România” și „siret” să nu prindă alte nume.
    return [j for j, chei in MOLDOVA.items()
            if any(re.search(r"(?<![a-zăâîșşțţ])" + re.escape(c.strip()) + r"(?![a-zăâîșşțţ])", t) for c in chei)]


def agrega(randuri):
    """Sumarul pe ani, luni, tipuri de lucrări și beneficiari, plus lista autorizațiilor din Moldova."""
    import collections
    sumar = {"total": len(randuri), "pe_an": {}, "pe_luna": {}, "pe_tip": {}, "pe_beneficiar": {}, "moldova_pe_an": {}}
    moldova = []
    for r in randuri:
        an = r["an"]
        sumar["pe_an"][an] = sumar["pe_an"].get(an, 0) + 1
        m = re.match(r"\d{1,2}\.(\d{1,2})\.(\d{4})", r["data_emitere"])
        luna = f"{m.group(2)}-{int(m.group(1)):02d}" if m else "necunoscută"
        sumar["pe_luna"][luna] = sumar["pe_luna"].get(luna, 0) + 1
        tip = tip_lucrare(r["obiect"])
        sumar["pe_tip"].setdefault(tip, collections.Counter())[an] += 1
        s = r["solicitant"].upper()
        benef = ("CNAIR" if "N.A.I.R" in s or "CNAIR" in s or "DRDP" in s or "D.R.D.P" in s else
                 "CNIR" if "N.I.R" in s or "CNIR" in s else
                 "CFR" if "CFR" in s.replace(".", "").replace(" ", "") else
                 "necunoscut" if not s else "alții")
        sumar["pe_beneficiar"].setdefault(benef, collections.Counter())[an] += 1
        jud = judete_moldova(r)
        if jud:
            sumar["moldova_pe_an"][an] = sumar["moldova_pe_an"].get(an, 0) + 1
            moldova.append({"an": an, "nr": r["nr"], "data_emitere": r["data_emitere"], "judete": "; ".join(jud),
                            "tip": tip, "solicitant": r["solicitant"], "obiect": r["obiect"],
                            "durata_executie": r["durata_executie"], "pdf_autorizatie": r["pdf_autorizatie"], "url": r["url"]})
    for k in ("pe_tip", "pe_beneficiar"):
        sumar[k] = {t: dict(sorted(c.items())) for t, c in sorted(sumar[k].items())}
    sumar["pe_luna"] = dict(sorted(sumar["pe_luna"].items()))
    return sumar, moldova


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--ani", help=f"ani separați prin virgulă (implicit {AN_START}–anul curent)")
    ap.add_argument("--din-fisiere", type=Path, help="director cu pagini HTML salvate din browser (fără rețea)")
    ap.add_argument("--descarca-pdf", action="store_true", help="salvează și PDF-urile în cache")
    a = ap.parse_args()

    rezultate, tabele = {}, {}
    if a.din_fisiere:
        for f in sorted(a.din_fisiere.rglob("*.htm*")):
            pagina = f.read_text("utf-8", "replace")
            r = parseaza_articol(pagina)
            if r:
                rezultate[r["url"] or str(f)] = r
            elif "<table" in pagina:
                tabele[str(f)] = parseaza_tabel(pagina, str(f))
    else:
        ani = [int(x) for x in a.ani.split(",")] if a.ani else list(range(AN_START, dt.date.today().year + 1))
        for an in ani:
            articole, vizitate = set(), set()
            colecteaza_categorie(f"{CATEGORIE}/autorizatii-{an}", articole, tabele, vizitate)
            print(f"{an}: {len(articole)} pagini de autorizație", file=sys.stderr)
            for url in sorted(articole):
                r = parseaza_articol(descarca(url) or "", url)
                if r:
                    rezultate[url] = r
    # Site-ul publică uneori aceeași autorizație pe două pagini (ex. 2025/120); se păstrează prima.
    unice = {}
    for r in sorted(rezultate.values(), key=lambda r: (ordine(r), r["url"])):
        unice.setdefault((r["an"], r["nr"], r["pdf_autorizatie"] or r["url"]), r)
    randuri = sorted(unice.values(), key=ordine)
    if a.descarca_pdf:
        for r in randuri:
            for link in [r["pdf_autorizatie"], r["pdf_anexa"], *r["alte_pdf"].split()]:
                if link:
                    descarca(link, binar=True)

    IESIRE_CSV.parent.mkdir(parents=True, exist_ok=True)
    with IESIRE_CSV.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=CAMPURI)
        w.writeheader()
        w.writerows(randuri)
    IESIRE_JSON.write_text(json.dumps(randuri, ensure_ascii=False, indent=1), "utf-8")
    randuri_tabel = [r for t in tabele.values() for r in t]
    if randuri_tabel:
        with IESIRE_TABEL.open("w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=CAMPURI_TABEL + ["url"])
            w.writeheader()
            w.writerows(randuri_tabel)
        print(f"{len(randuri_tabel)} rânduri de tabel → {IESIRE_TABEL.relative_to(RADACINA)}", file=sys.stderr)
    sumar, moldova = agrega(randuri)
    IESIRE_SUMAR.write_text(json.dumps(sumar, ensure_ascii=False, indent=1), "utf-8")
    with IESIRE_MOLDOVA.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(moldova[0]) if moldova else ["an"])
        w.writeheader()
        w.writerows(moldova)
    print(f"{len(moldova)} autorizații în județele Moldovei → {IESIRE_MOLDOVA.relative_to(RADACINA)}", file=sys.stderr)
    print(f"{len(randuri)} autorizații → {IESIRE_CSV.relative_to(RADACINA)}, {IESIRE_JSON.relative_to(RADACINA)}",
          file=sys.stderr)


if __name__ == "__main__":
    main()
