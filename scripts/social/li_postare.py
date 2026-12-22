#!/usr/bin/env python3
"""Publica pe LinkedIn (profilul personal) o postare din sectiunea „# LinkedIn” a fisierului .md.

Cheia LinkedIn NU apare in cod: e un "network secret" al mediului cloud pentru
api.linkedin.com (antet Authorization: Bearer ...), adaugat de proxy la fiecare cerere.
Cheia (scopurile openid, profile, w_member_social) expira dupa 60 de zile.

LinkedIn nu permite programarea prin API, asa ca postarea se publica in momentul rularii;
rularea la ora dorita o face o sarcina programata.

Utilizare:
  python3 scripts/social/li_postare.py scripts/social/postari_2026-12-21.md --verifica
  python3 scripts/social/li_postare.py scripts/social/postari_2026-12-21.md --publica "23 dec"
"""
import argparse, re, sys
from pathlib import Path
import requests

API = 'https://api.linkedin.com'
VERSIUNI = ['202611', '202609', '202606', '202603', '202601', '202511']  # prima acceptata de LinkedIn
REZERVATE = re.compile(r'([\\|{}@\[\]()<>#*_~])')


def citeste(fisier):
    text = Path(fisier).read_text(encoding='utf-8')
    if '\n# LinkedIn' not in text:
        return []
    text = text.split('\n# LinkedIn', 1)[1]
    return [(f'{zi} {luna}', titlu.strip(), mesaj.strip()) for zi, luna, titlu, mesaj in re.findall(
        r'^## \S+ (\d{1,2}) (\w{3})\w* · \d{2}:\d{2} · (.+?)\n+```\n(.*?)\n```', text, re.M | re.S)]


def autor():
    r = requests.get(f'{API}/v2/userinfo', timeout=30)
    if not r.ok:
        sys.exit(f'Cheia LinkedIn nu functioneaza ({r.status_code}): {r.text[:300]}')
    d = r.json()
    print('Profil:', d.get('name'))
    return f"urn:li:person:{d['sub']}"


def cere(metoda, cale, **kw):
    for v in VERSIUNI:
        r = requests.request(metoda, f'{API}{cale}', timeout=60, headers={
            'LinkedIn-Version': v, 'X-Restli-Protocol-Version': '2.0.0'}, **kw)
        if r.status_code == 426 or 'NONEXISTENT_VERSION' in r.text or 'VERSION_MISSING' in r.text:
            continue
        return r
    sys.exit('Nicio versiune LinkedIn-Version acceptata; actualizeaza lista VERSIUNI.')


def imagine(urn, cale):
    try:
        r = cere('POST', '/rest/images?action=initializeUpload',
                 json={'initializeUploadRequest': {'owner': urn}})
        r.raise_for_status()
        v = r.json()['value']
        up = requests.put(v['uploadUrl'], data=Path(cale).read_bytes(), timeout=120)
        up.raise_for_status()
        return v['image']
    except Exception as e:  # postam si fara imagine
        print('Imaginea nu s-a incarcat, public doar textul:', str(e)[:200])
        return None


def publica(urn, mesaj, img):
    corp = {'author': urn, 'commentary': REZERVATE.sub(r'\\\1', mesaj), 'visibility': 'PUBLIC',
            'distribution': {'feedDistribution': 'MAIN_FEED', 'targetEntities': [],
                             'thirdPartyDistributionChannels': []},
            'lifecycleState': 'PUBLISHED', 'isReshareDisabledByAuthor': False}
    if img:
        corp['content'] = {'media': {'id': img, 'altText': 'Studiul de mobilitate O–D, Zona Metropolitană Iași'}}
    r = cere('POST', '/rest/posts', json=corp)
    if not r.ok:
        sys.exit(f'Publicarea a esuat ({r.status_code}): {r.text[:400]}')
    return r.headers.get('x-restli-id') or r.headers.get('x-linkedin-id')


def main():
    p = argparse.ArgumentParser()
    p.add_argument('fisier')
    p.add_argument('--verifica', action='store_true')
    p.add_argument('--publica', metavar='ZI', help='ziua postarii, ex. "23 dec"')
    p.add_argument('--imagine', default=str(Path(__file__).with_name('imagine_OD_Iasi.png')))
    p.add_argument('--fara-imagine', action='store_true')
    a = p.parse_args()
    postari = citeste(a.fisier)
    for zi, titlu, mesaj in postari:
        print(f'{zi}  {titlu}  ({len(mesaj)} caractere)')
    urn = autor()
    if a.publica:
        alese = [x for x in postari if x[0].lower() == a.publica.lower()]
        if len(alese) != 1:
            sys.exit(f'Am gasit {len(alese)} postari pentru {a.publica}.')
        img = None if a.fara_imagine else imagine(urn, a.imagine)
        print('Publicat:', alese[0][1], '->', publica(urn, alese[0][2], img))


if __name__ == '__main__':
    main()
