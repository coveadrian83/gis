#!/usr/bin/env node
/**
 * Durata deplasărilor zilnice pe cele 17 zone MVA–MVI, din studiul participativ O–D, pentru indicele de locuibilitate
 * (/livabilitate/). Rulează local, cu exportul de date brute din dashboard (Export & date → date brute, JSONL);
 * în depozit intră doar agregatele pe zone (public/livabilitate/data/od.json), niciodată deplasările sau coordonatele.
 *
 *   node scripts/livabilitate_od.js <trips_raw.jsonl>
 *
 * Scrie și public/livabilitate/data/od_detaliu.json pentru pagina „Cum se deplasează locuitorii” (deplasari.html):
 * destinațiile pe zone de domiciliu, orele de plecare și durata pe moduri și distanțe. Protecția datelor: o legătură
 * zonă → destinație cu mai puțin de MIN_CELL deplasări intră la „altele”; profilurile apar de la MIN_TRIPS deplasări.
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
const MIN_CELL = 5;
const OUT_DET = path.join(ROOT, 'public/livabilitate/data/od_detaliu.json');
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
  detail(valid, zones);
  console.error(`Scris ${OUT}: ${raws.length} deplasări brute, ${valid.length} VALID, ${out.totals.used} atribuite zonelor de domiciliu`);
  for (const z of out.zones) console.error(`  ${z.id}  n=${String(z.n).padStart(4)}  part=${String(z.part).padStart(4)}  durata ${z.dur ?? '–'} min  mașină ${z.car ?? '–'}%  TP ${z.pt ?? '–'}%  activ ${z.act ?? '–'}%  viteză vârf ${z.spd ?? '–'} km/h (n=${z.spd_n})`);
}

const MODE_GROUP = { car: 'car', taxi: 'car', moto: 'car', bus: 'pt', tram: 'pt', train: 'pt', multimodal: 'pt', walk: 'walk', bike: 'bike' };
const BANDS = [[0, 2], [2, 5], [5, 10], [10, 20], [20, 1e9]];

function unitOf(r, prefix) {
  // zonele orașului, comunele ZMI (după UAT), în afara ZMI
  const t = r[prefix + '_unit_type'];
  if (t === 'IAS_ZONE') return { id: r[prefix + '_zone_id'], n: r[prefix + '_unit_name'] };
  if (t === 'OUT_ZMI') return { id: 'OUT', n: 'În afara ZMI' };
  return { id: 'UAT-' + r[prefix + '_uat'], n: r[prefix + '_uat_name'] };
}

function detail(valid, zoneIds) {
  // deplasările „de acasă”: plecările spre muncă / școală și întoarcerile acasă
  const home = [];
  for (const r of valid) {
    if (OUTBOUND.has(r.purpose)) home.push({ r, h: unitOf(r, 'origin'), a: unitOf(r, 'destination'), out: true });
    else if (r.purpose === 'home') home.push({ r, h: unitOf(r, 'destination'), a: unitOf(r, 'origin'), out: false });
  }
  const names = new Map();
  const byHome = new Map();
  for (const t of home) {
    names.set(t.h.id, t.h.n); names.set(t.a.id, t.a.n);
    if (!byHome.has(t.h.id)) byHome.set(t.h.id, []);
    byHome.get(t.h.id).push(t);
  }
  // grupurile de domiciliu: zonele orașului + comunele cu ≥ MIN_TRIPS deplasări + „alte comune ZMI”
  const groups = [];
  const rest = [];
  for (const [id, list] of byHome) {
    if (id === 'OUT') continue;
    if (zoneIds.includes(id) || list.length >= MIN_TRIPS) groups.push({ id, list });
    else rest.push(...list);
  }
  if (rest.length) groups.push({ id: 'UAT-ALTE', list: rest });
  names.set('UAT-ALTE', 'Alte comune ZMI');
  const hhmm = (s) => +s.slice(0, 2) * 60 + +s.slice(3, 5);
  const bins = (list) => {           // plecări spre muncă / școală, intervale de 30 min între 05:00 și 10:00
    const b = new Array(12).fill(0); // 0 = înainte de 05:00, 1..10 = 05:00–09:59, 11 = după 10:00
    for (const t of list) {
      if (!t.out) continue;
      const m = hhmm(t.r.departure_time);
      b[m < 300 ? 0 : m >= 600 ? 11 : 1 + Math.floor((m - 300) / 30)]++;
    }
    return b;
  };
  const medTime = (list) => {
    const m = median(list.filter((t) => t.out).map((t) => hhmm(t.r.departure_time)));
    if (m == null) return null;
    const r = Math.round(m);
    return String(Math.floor(r / 60)).padStart(2, '0') + ':' + String(r % 60).padStart(2, '0');
  };
  const modeDur = (list, g) => {
    const d = list.filter((t) => MODE_GROUP[t.r.mode] === g).map((t) => t.r.duration_min);
    return d.length >= 10 ? { n: d.length, med: median(d) } : { n: d.length, med: null };
  };
  const out = {
    generated: new Date().toISOString().slice(0, 16) + 'Z', min_trips: MIN_TRIPS, min_cell: MIN_CELL,
    homes: groups.map(({ id, list }) => {
      const dest = new Map();
      for (const t of list) dest.set(t.a.id, (dest.get(t.a.id) || 0) + 1);
      let other = 0;
      const d = [];
      for (const [k, v] of dest) { if (v >= MIN_CELL) d.push([k, v]); else other += v; }
      d.sort((a, b) => b[1] - a[1]);
      const nOut = list.filter((t) => t.out).length;
      const ok = list.length >= MIN_TRIPS;
      return { id, n: list.length, part: new Set(list.map((t) => t.r.participant_id)).size, dest: d, other,
        dep: ok && nOut >= MIN_TRIPS ? bins(list) : null, dep_med: ok && nOut >= MIN_TRIPS ? medTime(list) : null, n_out: nOut,
        car: modeDur(list, 'car'), pt: modeDur(list, 'pt') };
    }),
    city_dep: bins(home), city_dep_med: medTime(home),
    // durata și viteza pe moduri și benzi de distanță (toate deplasările VALID, distanța în linie dreaptă)
    bands: BANDS.map(([a, b]) => {
      const res = { from: a, to: b < 1e9 ? b : null };
      for (const g of ['car', 'pt', 'walk', 'bike']) {
        const l = valid.filter((r) => MODE_GROUP[r.mode] === g && r.distance_km != null && r.distance_km >= a && r.distance_km < b);
        res[g] = l.length >= 10 ? { n: l.length, med: median(l.map((r) => r.duration_min)),
          spd: Math.round(median(l.filter((r) => r.duration_min > 0).map((r) => r.distance_km / (r.duration_min / 60))) * 10) / 10 } : { n: l.length };
      }
      return res;
    }),
    names: Object.fromEntries(names)
  };
  fs.writeFileSync(OUT_DET, JSON.stringify(out));
  console.error(`Scris ${OUT_DET}: ${out.homes.length} grupuri de domiciliu`);
  for (const h of out.homes) console.error(`  ${(out.names[h.id] || h.id).padEnd(26)} n=${String(h.n).padStart(4)} plecare mediană ${h.dep_med ?? '–'}  mașină ${h.car.med ?? '–'} min (n=${h.car.n})  TP ${h.pt.med ?? '–'} min (n=${h.pt.n})  dest: ${h.dest.slice(0, 3).map(([k, v]) => out.names[k] + ' ' + v).join(', ')}`);
  for (const b of out.bands) console.error(`  ${b.from}–${b.to ?? '∞'} km: ` + ['car', 'pt', 'walk', 'bike'].map((g) => `${g} ${b[g].med ?? '–'} min/${b[g].spd ?? '–'} km/h (n=${b[g].n})`).join('  '));
}

main().catch((e) => { console.error(e); process.exit(1); });
