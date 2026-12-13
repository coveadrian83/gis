#!/usr/bin/env python3
"""Programeaza postarile din fisierul .md pe pagina Facebook Moldova Vrea Infrastructura.

Cheia paginii NU apare in cod: e un "network secret" al mediului cloud pentru
graph.facebook.com (antet Authorization: Bearer ...), adaugat de proxy la fiecare cerere.

Utilizare:
  python3 scripts/social/fb_programare.py scripts/social/postari_2026-12-14.md --verifica
  python3 scripts/social/fb_programare.py scripts/social/postari_2026-12-14.md --programeaza
Postarile apar in Meta Business Suite -> Planificator, unde pot fi modificate sau sterse.
"""
import argparse, datetime as dt, json, re, sys
from pathlib import Path
from zoneinfo import ZoneInfo
import requests

PAGINA = '1045780495279234'  # Moldova vrea Infrastructura
API = 'https://graph.facebook.com/v21.0'
TZ = ZoneInfo('Europe/Bucharest')
CHEIE = {}  # cheia paginii, obtinuta la rulare din cheia de utilizator (nu se afiseaza)
LUNI = {'ian': 1, 'feb': 2, 'mar': 3, 'apr': 4, 'mai': 5, 'iun': 6, 'iul': 7,
        'aug': 8, 'sep': 9, 'oct': 10, 'noi': 11, 'dec': 12}


def citeste(fisier, an):
    text = Path(fisier).read_text(encoding='utf-8').split('\n# LinkedIn')[0]
    rez = []
    for m in re.finditer(r'^## \S+ (\d{1,2}) (\w{3})\w* · (\d{2}):(\d{2}) · (.+?)\n+```\n(.*?)\n```',
                         text, re.M | re.S):
        zi, luna, h, mi, titlu, mesaj = m.groups()
        cand = dt.datetime(an, LUNI[luna.lower()], int(zi), int(h), int(mi), tzinfo=TZ)
        rez.append((cand, titlu.strip(), mesaj.strip()))
    return rez


def verifica():
    r = requests.get(f'{API}/{PAGINA}', params={'fields': 'id,name,access_token'}, timeout=30)
    d = r.json() if r.ok else {}
    if d.get('access_token'):
        CHEIE['access_token'] = d['access_token']
    print('Pagina:', r.status_code, d.get('name') or r.text[:300],
          '(cheie de pagina obtinuta)' if CHEIE else '(folosesc cheia din antet)')
    return r.ok


def programeaza(cand, mesaj, imagine):
    with open(imagine, 'rb') as f:
        r = requests.post(f'{API}/{PAGINA}/photos', data={'published': 'false', 'temporary': 'true', **CHEIE},
                          files={'source': (Path(imagine).name, f, 'image/png')}, timeout=120)
    r.raise_for_status()
    foto = r.json()['id']
    r = requests.post(f'{API}/{PAGINA}/feed', data={
        'message': mesaj, 'published': 'false',
        'scheduled_publish_time': str(int(cand.timestamp())),
        'attached_media': json.dumps([{'media_fbid': foto}]), **CHEIE}, timeout=60)
    r.raise_for_status()
    return r.json()['id']


def main():
    p = argparse.ArgumentParser()
    p.add_argument('fisier')
    p.add_argument('--an', type=int, default=2026)
    p.add_argument('--imagine', default=str(Path(__file__).with_name('imagine_OD_Iasi.png')))
    p.add_argument('--verifica', action='store_true', help='doar citeste pagina si listeaza postarile')
    p.add_argument('--programeaza', action='store_true')
    a = p.parse_args()
    postari = citeste(a.fisier, a.an)
    acum = dt.datetime.now(TZ)
    for cand, titlu, mesaj in postari:
        stare = 'trecuta, sar' if cand < acum + dt.timedelta(minutes=15) else 'de programat'
        print(f'{cand:%a %d.%m %H:%M}  {titlu}  ({len(mesaj)} caractere, {stare})')
    if not verifica():
        sys.exit('Cheia paginii nu functioneaza (verifica network secret-ul pentru graph.facebook.com).')
    if a.programeaza:
        for cand, titlu, mesaj in postari:
            if cand < acum + dt.timedelta(minutes=15):
                continue
            print('Programat', f'{cand:%d.%m %H:%M}', titlu, '->', programeaza(cand, mesaj, a.imagine))


if __name__ == '__main__':
    main()
