#!/usr/bin/env python3
"""Viteza comercială pe linii pentru atlas: orarul GTFS față de cursele reale din GPS (rapoartele zilnice /live/raport).

Pentru fiecare cursă refăcută din GPS (de la ieșirea din zona capătului de plecare până la intrarea în zona capătului
de sosire, 300 m la fiecare capăt) avem durata reală și durata din orar. Lungimea traseului vine din
public/data/transport/sanatate_plan.json (formele GTFS corectate).
  - viteza din orar = lungimea traseului / durata din orar;
  - viteza reală = (lungimea traseului − 0,3 km, porțiunea din zonele capetelor care nu intră în cursă) / durata reală.
Media se face pe toate cursele din zilele lucrătoare; separat pentru plecările dintre 07:00 și 09:00 și dintre 16:00
și 19:00 (cel puțin 5 curse).

Intrare: un dosar cu rapoartele zilnice (index.json și AAAA-LL-ZZ.json), descărcate cu
  curl -s https://mobilitate-iasi.netlify.app/live/raport -o <dosar>/index.json
  curl -s "https://mobilitate-iasi.netlify.app/live/raport?zi=AAAA-LL-ZZ" -o <dosar>/AAAA-LL-ZZ.json
Ieșire: scripts/atlas/static/viteze_linii.json (doar agregate pe linie).
Rulare: python3 scripts/atlas/viteze_linii.py <dosar>
"""
import collections
import glob
import json
import statistics as st
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
PLAN = ROOT / 'public' / 'data' / 'transport' / 'sanatate_plan.json'
OUT = Path(__file__).resolve().parent / 'static' / 'viteze_linii.json'


def main(folder):
    P = json.loads(PLAN.read_text(encoding='utf-8'))['rute']
    idx = {z['zi']: z for z in json.loads((Path(folder) / 'index.json').read_text(encoding='utf-8'))['zile']}
    acc = collections.defaultdict(lambda: {'r': [], 'p': [], 'dim': [], 'seara': [], 'zile': set()})
    for f in sorted(glob.glob(str(Path(folder) / '2*.json'))):
        D = json.loads(Path(f).read_text(encoding='utf-8'))
        z = D['zi']
        if z not in idx or not idx[z].get('final') or idx[z]['dow'] not in (1, 2, 3, 4, 5):
            continue
        for key, m0, dur, pl in D['curse']:
            if key not in P or not dur or not pl:
                continue
            L = float(P[key]['lungime']) / 1000
            a = acc[(P[key]['tip'], P[key]['linie'].upper())]
            a['zile'].add(z)
            v = max(L - 0.3, 0.1) / (dur / 60)
            a['r'].append(v)
            a['p'].append(L / (pl / 60))
            if 420 <= m0 < 540:
                a['dim'].append(v)
            if 960 <= m0 < 1140:
                a['seara'].append(v)
    m = lambda x: round(st.mean(x), 1) if len(x) >= 5 else None
    zile = sorted({z for a in acc.values() for z in a['zile']})
    out = {'perioada': [zile[0], zile[-1]], 'zile': len(zile), 'linii': {}}
    for (tip, l), a in sorted(acc.items()):
        out['linii'][l] = {'tip': tip, 'curse': len(a['r']), 'v_orar': m(a['p']), 'v_real': m(a['r']), 'v_real_0709': m(a['dim']), 'v_real_1619': m(a['seara'])}
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(OUT, len(out['linii']), 'linii,', out['zile'], 'zile lucrătoare', out['perioada'])


if __name__ == '__main__':
    main(sys.argv[1])
