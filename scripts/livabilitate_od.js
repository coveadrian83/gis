#!/usr/bin/env node
/**
 * Durata deplasărilor zilnice pe cele 17 zone MVA–MVI, din studiul participativ O–D, pentru indicele de locuibilitate
 * (/livabilitate/). Rulează local, cu exportul de date brute din dashboard (Export & date → date brute, JSONL);
 * în depozit intră doar agregatele pe zone (public/livabilitate/data/od.json), niciodată deplasările sau coordonatele.
 *
 *   node scripts/livabilitate_od.js <trips_raw.jsonl>
 *
 * - validarea: exact regulile dashboardului (server/analysis.js); intră doar deplasările VALID (fără decizii manuale,
 *   care nu sunt în exportul brut);
 * - zona de domiciliu: plecările spre muncă / școală se atribuie zonei de origine, întoarcerile acasă zonei de
 *   destinație; restul scopurilor (cumpărături, agrement …) nu intră, pentru că nu pornesc neapărat de acasă;
 * - pe zonă: numărul de deplasări și de participanți, mediana duratei (minute), mediana vitezei în linie dreaptă
 *   (km/h) pentru deplasările cu mașina în orele de vârf (07–09, 16–19), ponderea modurilor;
 * - o zonă cu mai puțin de MIN_TRIPS deplasări nu primește valoare (eșantion insuficient).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const analysis = require(path.join(ROOT, 'server/analysis.js'));
const { loadGeoFromDir } = require(path.join(ROOT, 'server/geo.js'));
const cfg = require(path.join(ROOT, 'server/config.js'));

const OUT = path.join(ROOT, 'public/livabilitate/data/od.json');
const MIN_TRIPS = 30;
const OUTBOUND = new Set(['work', 'education']);
const PEAK = (hhmm) => { const h = +hhmm.slice(0, 2); return (h >= 7 && h < 9) || (h >= 16 && h < 19); };
const PT = new Set(['bus', 'tram', 'train', 'multimodal']);
const ACTIVE = new Set(['walk', 'bike']);

function median(a) {
  if (!a.length) return null;
  const s = a.slice().sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

async function main() {
  const file = process.argv[2];
  if (!file) { console.error('Utilizare: node scripts/livabilitate_od.js <trips_raw.jsonl>'); process.exit(1); }
  const raws = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).map((l) => {
    const r = JSON.parse(l);
    return { trip_id: r.trip_id, received_at: r.received_at, payload_json: JSON.stringify(r.payload), snapshot: r.snapshot };
  });
  const geo = await loadGeoFromDir(path.join(ROOT, 'public/data'));
  const { rows, errors } = analysis.analyzeAll(raws, new Map(), geo, cfg);
  const valid = rows.filter((r) => r.validation_status === 'VALID');

  const zones = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/iasi_17_zone_mva_mvi.geojson'), 'utf8')).features
    .map((f) => f.properties.zone_id);
  const acc = new Map(zones.map((z) => [z, { dur: [], spd: [], part: new Set(), car: 0, pt: 0, act: 0, n: 0 }]));
  for (const r of valid) {
    const home = r.purpose === 'home' ? r.destination_zone_id : OUTBOUND.has(r.purpose) ? r.origin_zone_id : null;
    const a = acc.get(home);
    if (!a) continue;
    a.n++;
    a.dur.push(r.duration_min);
    a.part.add(r.participant_id);
    if (r.mode === 'car' || r.mode === 'taxi' || r.mode === 'moto') a.car++;
    else if (PT.has(r.mode)) a.pt++;
    else if (ACTIVE.has(r.mode)) a.act++;
    if (r.mode === 'car' && PEAK(r.departure_time) && r.distance_km >= 1 && r.duration_min >= 2) {
      a.spd.push(r.distance_km / (r.duration_min / 60));
    }
  }
  const out = {
    generated: new Date().toISOString().slice(0, 16) + 'Z',
    source: 'Studiul participativ de mobilitate Origine–Destinație, Zona Metropolitană Iași (deplasări VALID până la ' +
      valid.reduce((m, r) => (r.trip_date > m ? r.trip_date : m), '') + ')',
    min_trips: MIN_TRIPS,
    totals: { raw: raws.length, valid: valid.length, errors: errors.length,
      used: [...acc.values()].reduce((s, a) => s + a.n, 0) },
    zones: zones.map((id) => {
      const a = acc.get(id), ok = a.n >= MIN_TRIPS, pct = (x) => Math.round(x / a.n * 1000) / 10;
      return { id, n: a.n, part: a.part.size, dur: ok ? median(a.dur) : null,
        car: ok ? pct(a.car) : null, pt: ok ? pct(a.pt) : null, act: ok ? pct(a.act) : null,
        spd: ok && a.spd.length >= 15 ? Math.round(median(a.spd) * 10) / 10 : null, spd_n: a.spd.length };
    })
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out));
  console.error(`Scris ${OUT}: ${raws.length} deplasări brute, ${valid.length} VALID, ${out.totals.used} atribuite zonelor de domiciliu`);
  for (const z of out.zones) console.error(`  ${z.id}  n=${String(z.n).padStart(4)}  part=${String(z.part).padStart(4)}  durata ${z.dur ?? '–'} min  mașină ${z.car ?? '–'}%  TP ${z.pt ?? '–'}%  activ ${z.act ?? '–'}%  viteză vârf ${z.spd ?? '–'} km/h (n=${z.spd_n})`);
}

main().catch((e) => { console.error(e); process.exit(1); });
