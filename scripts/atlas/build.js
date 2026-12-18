'use strict';
// Generatorul atlasului deplasărilor (studiul O–D, ZMI Iași).
//   node scripts/atlas/build.js --export <trips_raw.jsonl> --out <dosar> [--prev <stats.json anterior>]
// Exportul brut conține date personale: rămâne în afara repo-ului. Ieșirea: atlas.html (doar agregate)
// și stats.json (agregatele principale, pentru tabelul „Cum a evoluat acoperirea” la ediția următoare și pentru prezentare).
const fs = require('node:fs');
const path = require('node:path');
const { compute, isGPS, TPM, TPM13 } = require('./compute.js');
const { median } = require('./stats.js');
const L = require('./lib.js');
const ST = require('./static.json');
const { fmt, fix, mii, pct, de, nde, lista, esc, mapPanel, fig, legend, sw, swHatch, notes, table, section, barChart, hbarChart, anchor, shortName } = L;
const STATIC = path.join(__dirname, 'static');

const LUNI = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
const LS = ['ian.', 'feb.', 'mar.', 'apr.', 'mai', 'iun.', 'iul.', 'aug.', 'sept.', 'oct.', 'nov.', 'dec.'];
const zi = (d) => { const [y, m, dd] = d.split('-').map(Number); return { y, m, d: dd }; };
const perioada = (a, b) => { const A = zi(a), B = zi(b); return A.m === B.m ? `${A.d}–${B.d} ${LUNI[B.m - 1]} ${B.y}` : `${A.d} ${LS[A.m - 1]} – ${B.d} ${LS[B.m - 1]} ${B.y}`; };
const rng = (a) => { const lo = Math.min(...a), hi = Math.max(...a); return lo === hi ? fmt(lo) : fmt(lo) + '–' + fmt(hi); };
const mm = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const vac = (d) => d >= '2026-10-26' && d <= '2026-10-30';
const isZ = (id) => id && id.startsWith('IAS-');
const BARN = 'UAT-95088';
// Spearman (ranguri medii la egalitate)
function spearman(x, y) { const rk = (a) => { const s = a.map((v, i) => [v, i]).sort((p, q) => p[0] - q[0]); const r = Array(a.length); for (let i = 0; i < s.length;) { let j = i; while (j + 1 < s.length && s[j + 1][0] === s[i][0]) j++; for (let k = i; k <= j; k++) r[s[k][1]] = (i + j) / 2; i = j + 1; } return r; };
  const a = rk(x), b = rk(y), n = a.length, ma = a.reduce((p, q) => p + q, 0) / n, mb = b.reduce((p, q) => p + q, 0) / n; let c = 0, va = 0, vb = 0; for (let i = 0; i < n; i++) { c += (a[i] - ma) * (b[i] - mb); va += (a[i] - ma) ** 2; vb += (b[i] - mb) ** 2; } return c / Math.sqrt(va * vb); }

async function main() {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  const file = arg('--export'), out = arg('--out') || '.', prev = arg('--prev') ? JSON.parse(fs.readFileSync(arg('--prev'), 'utf8')) : null;
  if (!file) { console.error('Folosire: node scripts/atlas/build.js --export <trips_raw.jsonl> --out <dosar> [--prev stats.json]'); process.exit(1); }
  const D = await compute(file);
  const R = D.rows, U = D.units, uname = (id) => U[id].n;
  const comName = (id) => (isZ(id) ? uname(id) : 'comuna ' + uname(id));
  const relName = (id) => (isZ(id) ? uname(id) : uname(id) + ' (comuna)');
  const zones = Object.values(U).filter((u) => u.zone), coms = Object.values(U).filter((u) => !u.zone);
  const IASI_UAT = 'UAT-95060';
  const S = {}; // statistici pentru stats.json
  S.n = D.n; S.participanti = D.participants; S.prima = D.first; S.ultima = D.last;
  S.zone10 = zones.filter((u) => u.t >= 10).length; S.zone50 = zones.filter((u) => u.t >= 50).length;
  S.com10 = coms.filter((u) => u.t >= 10).length; S.com0 = coms.filter((u) => u.t === 0).length; S.rel10 = D.rel.filter((r) => r.n >= 10 && r.o !== r.d && U[r.o] && U[r.d]).length;
  const sections = [];

  // ---------- 1. Acoperire
  {
    const q = (u) => (u.t === 0 ? 'var(--q0)' : u.t < 10 ? 'hatch' : u.t < 30 ? 'var(--q2)' : u.t < 50 ? 'var(--q3)' : 'var(--q4)');
    const fillZ = (id) => (id === IASI_UAT ? 'var(--q0)' : q(U[id]));
    const fillI = (id) => (isZ(id) ? q(U[id]) : id === IASI_UAT ? 'var(--q0)' : 'var(--ctx)');
    const lz = coms.filter((u) => u.t > 0).map((u) => ({ id: u.id, lines: [['num', String(u.t)]] }));
    const li = zones.map((u) => ({ id: u.id, lines: [['lbl', shortName(u.id)], ['num', String(u.t)]] }));
    const top = Object.values(U).filter((u) => u.t >= 50).sort((a, b) => b.t - a.t);
    const body = fig(mapPanel('zmi', { fill: fillZ, aria: 'Acoperire pe comunele ZMI: plecări plus sosiri', ptag: 'Zona Metropolitană · 27 de comune + Iași', labels: lz }),
      mapPanel('ias', { fill: fillI, aria: 'Acoperire pe cele 17 zone ale municipiului Iași', ptag: 'Municipiul Iași, mărit', labels: li })) + '\n' +
      legend('Plecări + sosiri pe unitate', [[sw('var(--q0)'), '0'], [swHatch, '1–9 · doar semnalare'], [sw('var(--q2)'), '10–29 · volum redus'], [sw('var(--q3)'), '30–49 · descriptiv robust'], [sw('var(--q4)'), '50+ · comparații']]) + '\n' +
      notes([`<b>${top.length} unități</b> au trecut de 50: ${top.map((u) => `${comName(u.id)} (${u.t})`).join(', ')}.`,
        zones.every((u) => u.t >= 10) ? 'În oraș, <b>toate cele 17 zone</b> au cel puțin 10 deplasări.' : `În oraș, <b>${S.zone10} din 17 zone</b> au cel puțin 10 deplasări.`,
        `<b>${S.com0} din 27 de comune</b> nu au nicio deplasare: aici promovarea nu a ajuns încă.`]) + '\n' +
      table('Datele hărții', ['Unitate', 'Plecări', 'Sosiri', 'Total'], Object.values(U).filter((u) => u.t > 0).sort((a, b) => b.t - a.t).map((u) => [u.n, u.o, u.d, u.t]));
    sections.push(section('acoperire', 'Acoperire teritorială', 'Harta 1', 'Unde avem destule date?', 'Fiecare unitate e colorată după numărul de deplasări care pleacă sau ajung acolo, cu pragurile de interpretare din metodologie.', body));
  }

  // ---------- 2. Plecări și sosiri
  {
    const maxO = Math.max(...Object.values(U).map((u) => u.o)), maxD = Math.max(...zones.map((u) => u.d));
    const circ = (panel, cls, key, k) => Object.values(U).filter((u) => u[key] > 0 && (panel === 'zmi' || u.zone)).sort((a, b) => b[key] - a[key])
      .map((u) => { const a = anchor(panel, u.id); return a ? `<circle cx="${a[0]}" cy="${a[1]}" r="${(k * Math.sqrt(u[key])).toFixed(1)}" class="${cls}" data-u="${u.id}"/>` : ''; }).join('');
    const fillBase = (panel) => (id) => (panel === 'zmi' ? (isZ(id) ? 'var(--ctx)' : id === IASI_UAT ? 'var(--ctx)' : 'var(--land)') : isZ(id) ? 'var(--land)' : 'var(--ctx)');
    const lz = Object.values(U).filter((u) => !u.zone && u.o >= 20).map((u) => ({ id: u.id, at: (() => { const a = anchor('zmi', u.id); return [a[0], a[1] + 26]; })(), lines: [['lbl', u.n]] }));
    const li = zones.filter((u) => u.d >= 10).map((u) => ({ id: u.id, lines: [['lbl', shortName(u.id)], ['num', String(u.d)]] }));
    const topO = Object.values(U).sort((a, b) => b.o - a.o).slice(0, 4);
    const sumD = zones.reduce((a, u) => a + u.d, 0), cop = U['IAS-Z05'], cen = U['IAS-Z15'];
    const dCom = coms.reduce((a, u) => a + u.d, 0);
    const body = fig(mapPanel('zmi', { fill: fillBase('zmi'), aria: 'Plecări pe unitate, cercuri proporționale', ptag: 'Plecări · Zona Metropolitană', extra: circ('zmi', 'dot-o', 'o', 34 / Math.sqrt(maxO)), labels: lz }),
      mapPanel('ias', { fill: fillBase('ias'), aria: 'Sosiri pe zonele Iașului, cercuri proporționale', ptag: 'Sosiri · Municipiul Iași', extra: circ('ias', 'dot-d', 'd', 46 / Math.sqrt(maxD)), labels: li })) + '\n' +
      legend('Cercuri proporționale', [['<span class="sw-dot dot-o"></span>', 'plecări'], ['<span class="sw-dot dot-d"></span>', 'sosiri']]) + '\n' +
      notes([`Cele mai multe plecări: ${topO.map((u) => (u.zone ? `<b>${u.n}</b>` : `comuna <b>${u.n}</b>`) + ` (${u.o})`).join(', ')}.`,
        `<b>Copou</b> primește ${nde(cop.d, 'deplasări')}, <b>Centru</b> ${cen.d}: împreună, ${Math.round((100 * (cop.d + cen.d)) / D.n)}% din toate sosirile.`,
        `Doar ${nde(dCom, 'deplasări')} au destinația într-o comună ZMI: drumul spre oraș domină eșantionul.`]) + '\n' +
      table('Datele hărții', ['Unitate', 'Plecări', 'Sosiri'], Object.values(U).filter((u) => u.t > 0).sort((a, b) => b.t - a.t).map((u) => [u.n, u.o, u.d]));
    sections.push(section('plecari-sosiri', 'Plecări și sosiri', 'Harta 2', 'Drumurile pornesc din periferie și converg spre Copou și Centru', 'Stânga: câte deplasări pornesc din fiecare unitate. Dreapta: câte ajung în fiecare zonă a orașului. Aria cercului e proporțională cu numărul de deplasări; în panoul mărit, cercurile sunt scalate la fel între ele.', body));
  }

  // ---------- 2b. Locuri „dormitor”: dimineața (05:00–09:59), cât din drumuri pleacă din loc față de câte ajung în el
  {
    const M = R.filter((r) => !isGPS(r) && r.o !== r.d && U[r.o] && U[r.d] && mm(r.departure_time) >= 300 && mm(r.departure_time) < 600);
    const S = {}; for (const r of M) { (S[r.o] ??= { o: 0, d: 0 }).o++; (S[r.d] ??= { o: 0, d: 0 }).d++; }
    const sh = (id) => { const s = S[id]; return s && s.o + s.d >= 10 ? s.o / (s.o + s.d) : null; };
    const cls = (v) => (v === null ? 'hatch' : v >= 0.8 ? 'var(--q4)' : v >= 0.6 ? 'var(--q2)' : v >= 0.4 ? 'var(--q0)' : v >= 0.2 ? 'var(--t3)' : 'var(--dot-d)');
    const fillZ = (id) => (id === IASI_UAT || isZ(id) ? 'var(--ctx)' : U[id] ? cls(sh(id)) : 'var(--land)');
    const fillI = (id) => (isZ(id) ? cls(sh(id)) : 'var(--ctx)');
    const pc = (id) => Math.round(100 * sh(id)) + '%';
    const lz = Object.keys(U).filter((id) => !isZ(id) && sh(id) !== null).map((id) => ({ id, lines: [['lbl', U[id].n], ['num', pc(id)]] }));
    const li = Object.keys(U).filter((id) => isZ(id) && sh(id) !== null).map((id) => ({ id, lines: [['lbl', shortName(id)], ['num', pc(id)]] }));
    const all = Object.keys(S).filter((id) => sh(id) !== null).map((id) => ({ id, n: U[id].n, z: isZ(id), o: S[id].o, d: S[id].d, v: sh(id) }));
    const dormZ = all.filter((u) => u.z && u.v >= 0.8).sort((a, b) => b.o - a.o), dormC = all.filter((u) => !u.z && u.v >= 0.8).sort((a, b) => b.o - a.o);
    const dest = all.filter((u) => u.v < 0.2).sort((a, b) => b.d - a.d);
    const oDorm = [...dormZ, ...dormC].reduce((a, u) => a + u.o, 0);
    // pe sate: aceeași socoteală pentru satele alese din listă
    const SV = {}; for (const r of M) { if (r.origin_unit_type === 'LOCALITY') (SV[r.origin_unit_id] ??= { n: r.origin_unit_name, c: r.origin_uat_name, o: 0, d: 0 }).o++; if (r.destination_unit_type === 'LOCALITY') (SV[r.destination_unit_id] ??= { n: r.destination_unit_name, c: r.destination_uat_name, o: 0, d: 0 }).d++; }
    const sate = Object.values(SV).filter((s) => s.o + s.d >= 10).sort((a, b) => b.o - a.o).slice(0, 6);
    const body = fig(mapPanel('zmi', { fill: fillZ, aria: 'Comunele ZMI colorate după ce parte din drumurile de dimineață pleacă din comună', ptag: 'Comunele · dimineața, 05:00–10:00', labels: lz }),
      mapPanel('ias', { fill: fillI, aria: 'Zonele Iașului colorate după ce parte din drumurile de dimineață pleacă din zonă', ptag: 'Cartierele Iașului · dimineața', labels: li })) + '\n' +
      legend('Din drumurile de dimineață care ating locul, câte pleacă de acolo', [[sw('var(--q4)'), '80% sau mai mult · dormitor'], [sw('var(--q2)'), '60–79% · mai mult se pleacă'], [sw('var(--q0)'), '40–59% · echilibru'], [sw('var(--t3)'), '20–39% · mai mult se ajunge'], [sw('var(--dot-d)'), 'sub 20% · loc de muncă și de școală'], [swHatch, 'sub 10 drumuri dimineața']]) + '\n' +
      notes([`<b>Cartiere dormitor</b> (cel puțin 80% din drumurile de dimineață pleacă de acolo): ${lista(dormZ.map((u) => `<b>${esc(u.n)}</b> (${u.o} plecări, ${u.d} sosiri)`)) || 'niciunul'}.`,
        `<b>Comune dormitor</b>: ${lista(dormC.map((u) => `<b>${esc(u.n)}</b> (${u.o} plecări, ${u.d} sosiri)`)) || 'niciuna'}. Împreună cu cartierele dormitor, de aici pornesc ${mii(oDorm)} de drumuri din cele ${mii(M.length)} de dimineață (${Math.round((100 * oDorm) / M.length)}%).`,
        sate.length ? `Pe sate (cele alese din listă, cu cel puțin 10 drumuri dimineața): ${lista(sate.map((s) => `${esc(s.n)}${s.n === s.c ? '' : ' (' + esc(s.c) + ')'} ${Math.round((100 * s.o) / (s.o + s.d))}%`))} din drumuri pleacă din sat.` : '',
        `La celălalt capăt, unde dimineața mai mult se ajunge decât se pleacă: ${lista(dest.map((u) => `<b>${esc(u.n)}</b> (${u.d} sosiri, ${u.o} plecări)`))}.`,
        'Cum citim: luăm drumurile care pornesc între 05:00 și 10:00 și, pentru fiecare loc, numărăm câte pleacă din el și câte ajung în el. Un loc „dormitor” e unul de unde oamenii pleacă dimineața și în care aproape nu vine nimeni: locuiesc acolo, dar muncesc și învață în altă parte. Fără jurnalul GPS și fără drumurile în interiorul aceluiași loc. Locurile cu mai puțin de 10 drumuri dimineața sunt hașurate.'].filter(Boolean)) + '\n' +
      table('Datele hărții', ['Unitate', 'Plecări dimineața', 'Sosiri dimineața', 'Pleacă din loc'], all.sort((a, b) => b.v - a.v || b.o - a.o).map((u) => [esc(u.n), u.o, u.d, Math.round(100 * u.v) + '%']));
    const nume = [...dormZ, ...dormC].sort((a, b) => b.o - a.o).slice(0, 3).map((u) => esc(u.n));
    sections.push(section('dormitor', 'Cartiere și comune dormitor', 'Harta', `Dimineața, din ${lista(nume)} pleacă aproape toate drumurile raportate: sunt locuri dormitor`, 'Pentru fiecare comună și cartier: din drumurile de dimineață (05:00–10:00) care pleacă din loc sau ajung în el, ce parte pleacă. Albastru închis: locuri de unde aproape toată lumea pleacă. Portocaliu: locuri unde aproape toată lumea ajunge.', body));
  }

  // ---------- 2c. Locuri „dormitor” pe sate: aceeași socoteală pentru satele alese din listă (coordonata satului, TomTom)
  {
    const PJ = JSON.parse(fs.readFileSync(path.join(STATIC, 'proiectie.json'), 'utf8')), SATE = JSON.parse(fs.readFileSync(path.join(STATIC, 'sate.json'), 'utf8'));
    const proj = (panel, ll) => { const p = PJ[panel]; return [+(p.cx[0] * ll[0] + p.cx[1] * ll[1] + p.cx[2]).toFixed(1), +(p.cy[0] * ll[0] + p.cy[1] * ll[1] + p.cy[2]).toFixed(1)]; };
    const M = R.filter((r) => !isGPS(r) && r.origin_unit_id !== r.destination_unit_id && mm(r.departure_time) >= 300 && mm(r.departure_time) < 600);
    const SV = {}, SZ = {};
    for (const r of M) for (const [sd, k] of [['origin', 'o'], ['destination', 'd']]) {
      if (r[sd + '_unit_type'] === 'LOCALITY') { const s = (SV[r[sd + '_unit_id']] ??= { id: r[sd + '_unit_id'], n: r[sd + '_unit_name'], c: r[sd + '_uat_name'], o: 0, d: 0, p: new Set() }); s[k]++; s.p.add(r.participant_id); }
      if (r[sd + '_unit_type'] === 'IAS_ZONE') { (SZ[r[sd + '_zone_id']] ??= { o: 0, d: 0 })[k]++; } }
    const cls = (v) => (v === null ? 'hatch' : v >= 0.8 ? 'var(--q4)' : v >= 0.6 ? 'var(--q2)' : v >= 0.4 ? 'var(--q0)' : v >= 0.2 ? 'var(--t3)' : 'var(--dot-d)');
    const shZ = (id) => { const s = SZ[id]; return s && s.o + s.d >= 10 ? s.o / (s.o + s.d) : null; };
    // pe hartă: satele cu cel puțin 5 drumuri dimineața de la cel puțin 3 participanți; colorate de la 10 drumuri
    const V = Object.values(SV).filter((s) => SATE[s.id] && s.o + s.d >= 5 && s.p.size >= 3).map((s) => ({ ...s, t: s.o + s.d, v: s.o + s.d >= 10 ? s.o / (s.o + s.d) : null })).sort((a, b) => b.t - a.t);
    const maxT = Math.max(...V.map((s) => s.t));
    const inIas = (s) => { const [x, y] = proj('ias', SATE[s.id].ll); return x >= 10 && x <= 630 && y >= 10 && y <= 590; };
    const pts = (panel, kR) => { let c = '', l = ''; for (const s of V) { const [x, y] = proj(panel, SATE[s.id].ll); if (x < -20 || x > 660 || y < -20 || y > 620) continue;
        const r = (kR * Math.sqrt(s.t / maxT) + 3).toFixed(1);
        c += `<circle cx="${x}" cy="${y}" r="${(+r + 2).toFixed(1)}" style="fill:var(--paper)"/><circle cx="${x}" cy="${y}" r="${r}" style="fill:${s.v === null ? 'var(--hatch)' : cls(s.v)};stroke:var(--ink);stroke-width:1.5"/>`;
        if (s.v !== null && (panel === 'ias' || !inIas(s))) l += `<text x="${(x + +r + 3).toFixed(1)}" y="${(y + 4).toFixed(1)}" class="sm" style="font-weight:700;paint-order:stroke;stroke:var(--paper);stroke-width:3px;stroke-linejoin:round">${esc(s.n)} ${Math.round(100 * s.v)}%</text>`; }
      return c + l; };
    const fillZ = (id) => (isZ(id) ? 'var(--ctx)' : 'var(--land)');
    const fillI = (id) => (isZ(id) ? cls(shZ(id)) : 'var(--ctx)');
    const col = V.filter((s) => s.v !== null), dorm = col.filter((s) => s.v >= 0.8), alt = col.filter((s) => s.v < 0.8);
    const oS = col.reduce((a, s) => a + s.o, 0), dS = col.reduce((a, s) => a + s.d, 0);
    const satN = (s) => (s.n === s.c ? `${esc(s.n)} (sat)` : `${esc(s.n)} (${esc(s.c)})`);
    const body = fig(mapPanel('zmi', { fill: fillZ, aria: 'Satele din jurul Iașului: cerc colorat după ce parte din drumurile de dimineață pleacă din sat', ptag: 'Satele · dimineața, 05:00–10:00 (chenarul: harta din dreapta)', extra: pts('zmi', 14) }),
      mapPanel('ias', { fill: fillI, aria: 'Satele apropiate și cartierele Iașului, după ce parte din drumurile de dimineață pleacă din loc', ptag: 'Satele apropiate și cartierele Iașului', extra: pts('ias', 22) })) + '\n' +
      legend('Din drumurile de dimineață care ating satul sau cartierul, câte pleacă de acolo (mărimea cercului: câte drumuri)', [[sw('var(--q4)'), '80% sau mai mult · dormitor'], [sw('var(--q2)'), '60–79%'], [sw('var(--q0)'), '40–59% · echilibru'], [sw('var(--t3)'), '20–39%'], [sw('var(--dot-d)'), 'sub 20% · loc de muncă și de școală'], [sw('var(--hatch)'), 'sat cu 5–9 drumuri dimineața']]) + '\n' +
      notes([`<b>${col.length} sate</b> au cel puțin 10 drumuri dimineața. Din ele pleacă ${nde(oS, 'drumuri')} și ajung doar ${dS}: ${lista(dorm.slice(0, 8).map((s) => `<b>${esc(s.n)}</b> ${Math.round(100 * s.v)}%`))}${dorm.length > 8 ? ' și altele' : ''}. Aproape nimeni nu vine dimineața într-un sat: satele sunt dormitoare.`,
        alt.length ? `Excepții: ${lista(alt.map((s) => `${satN(s)}, ${Math.round(100 * s.v)}% plecări (${s.o} plecări, ${s.d} sosiri)`))}, unde dimineața și vin oameni.` : 'Niciun sat cu cel puțin 10 drumuri nu iese din categoria „dormitor”.',
        'Cum citim: același calcul ca pe harta de mai sus, dar pe sate. Contează doar drumurile în care participantul a ales satul din listă; cele cu un punct pe hartă în comună, fără sat, nu au un sat sigur și nu intră aici. Satul e pus în centrul lui, nu la adresa cuiva. Apar doar satele cu cel puțin 5 drumuri dimineața de la cel puțin 3 participanți; procentul se arată de la 10 drumuri. Pe harta din dreapta, cartierele sunt colorate ca pe harta de mai sus.']) + '\n' +
      table('Datele hărții', ['Sat', 'Comuna', 'Plecări dimineața', 'Sosiri dimineața', 'Pleacă din sat'], V.map((s) => [esc(s.n), esc(s.c), s.o, s.d, s.v === null ? '–' : Math.round(100 * s.v) + '%']));
    sections.push(section('dormitor-sate', 'Sate dormitor', 'Harta', `Dimineața, în satele analizate, am înregistrat ${nde(oS, 'plecări')} și ${nde(dS, 'sosiri')}`, 'Fiecare cerc e un sat din jurul Iașului: culoarea arată ce parte din drumurile de dimineață (05:00–10:00) pleacă din sat, mărimea câte drumuri sunt. Dreapta: satele apropiate de oraș, peste cartierele Iașului.', body));
  }

  // ---------- 2d. Locuri „dormitor” seara (15:00–19:59): cât din drumuri ajung în loc față de câte pleacă (întoarcerea acasă)
  {
    const PJ = JSON.parse(fs.readFileSync(path.join(STATIC, 'proiectie.json'), 'utf8')), SATE = JSON.parse(fs.readFileSync(path.join(STATIC, 'sate.json'), 'utf8'));
    const proj = (panel, ll) => { const p = PJ[panel]; return [+(p.cx[0] * ll[0] + p.cx[1] * ll[1] + p.cx[2]).toFixed(1), +(p.cy[0] * ll[0] + p.cy[1] * ll[1] + p.cy[2]).toFixed(1)]; };
    const ev = (r) => !isGPS(r) && mm(r.departure_time) >= 900 && mm(r.departure_time) < 1200;
    const E = R.filter((r) => ev(r) && r.o !== r.d && U[r.o] && U[r.d]);
    const S = {}; for (const r of E) { (S[r.o] ??= { o: 0, d: 0 }).o++; (S[r.d] ??= { o: 0, d: 0 }).d++; }
    const sh = (id) => { const s = S[id]; return s && s.o + s.d >= 10 ? s.d / (s.o + s.d) : null; };
    const cls = (v) => (v === null ? 'hatch' : v >= 0.8 ? 'var(--q4)' : v >= 0.6 ? 'var(--q2)' : v >= 0.4 ? 'var(--q0)' : v >= 0.2 ? 'var(--t3)' : 'var(--dot-d)');
    const pc = (id) => Math.round(100 * sh(id)) + '%';
    const fillZ = (id) => (id === IASI_UAT || isZ(id) ? 'var(--ctx)' : U[id] ? cls(sh(id)) : 'var(--land)');
    const fillI = (id) => (isZ(id) ? cls(sh(id)) : 'var(--ctx)');
    const lz = Object.keys(U).filter((id) => !isZ(id) && sh(id) !== null).map((id) => ({ id, lines: [['lbl', U[id].n], ['num', pc(id)]] }));
    const li = Object.keys(U).filter((id) => isZ(id) && sh(id) !== null).map((id) => ({ id, lines: [['lbl', shortName(id)], ['num', pc(id)]] }));
    // satele: doar cele cu cel puțin 5 drumuri seara de la cel puțin 3 participanți
    const SV = {}; for (const r of R) { if (!ev(r) || r.origin_unit_id === r.destination_unit_id) continue;
      for (const [sd, k] of [['origin', 'o'], ['destination', 'd']]) if (r[sd + '_unit_type'] === 'LOCALITY') { const v = (SV[r[sd + '_unit_id']] ??= { id: r[sd + '_unit_id'], n: r[sd + '_unit_name'], c: r[sd + '_uat_name'], o: 0, d: 0, p: new Set() }); v[k]++; v.p.add(r.participant_id); } }
    const V = Object.values(SV).filter((v) => SATE[v.id] && v.o + v.d >= 5 && v.p.size >= 3).map((v) => ({ ...v, t: v.o + v.d, v: v.o + v.d >= 10 ? v.d / (v.o + v.d) : null })).sort((a, b) => b.t - a.t);
    const pts = () => { let c = '', l = ''; for (const v of V) { const [x, y] = proj('ias', SATE[v.id].ll); if (x < -20 || x > 660 || y < -20 || y > 620) continue; const r = 6 + 2 * Math.sqrt(v.t);
        c += `<circle cx="${x}" cy="${y}" r="${(r + 2).toFixed(1)}" style="fill:var(--paper)"/><circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" style="fill:${v.v === null ? 'var(--hatch)' : cls(v.v)};stroke:var(--ink);stroke-width:1.5"/>`;
        l += `<text x="${(x - r - 3).toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="sm" style="font-weight:700;paint-order:stroke;stroke:var(--paper);stroke-width:3px;stroke-linejoin:round">${esc(v.n)}${v.v === null ? '' : ' ' + Math.round(100 * v.v) + '%'}</text>`; }
      return c + l; };
    const all = Object.keys(S).filter((id) => sh(id) !== null).map((id) => ({ id, n: U[id].n, z: isZ(id), o: S[id].o, d: S[id].d, v: sh(id) }));
    const acasa = all.filter((u) => u.v >= 0.6).sort((a, b) => b.d - a.d), pleaca = all.filter((u) => u.v < 0.4).sort((a, b) => b.o - a.o);
    const nH = all.length, nNo = Object.keys(U).filter((id) => U[id].t > 0 && sh(id) === null).length;
    const body = fig(mapPanel('zmi', { fill: fillZ, aria: 'Comunele ZMI colorate după ce parte din drumurile de seară ajung în comună', ptag: 'Comunele · seara, 15:00–20:00', labels: lz }),
      mapPanel('ias', { fill: fillI, aria: 'Cartierele Iașului și satele apropiate, după ce parte din drumurile de seară ajung acolo', ptag: 'Cartierele Iașului și satele · seara', labels: li, extra: pts() })) + '\n' +
      legend('Din drumurile de seară care ating locul, câte ajung acolo (cerc: sat)', [[sw('var(--q4)'), '80% sau mai mult · dormitor, se vine acasă'], [sw('var(--q2)'), '60–79% · mai mult sosiri'], [sw('var(--q0)'), '40–59% · echilibru'], [sw('var(--t3)'), '20–39% · mai mult plecări'], [sw('var(--dot-d)'), 'sub 20% · de aici se pleacă acasă'], [swHatch, 'sub 10 drumuri seara']]) + '\n' +
      notes([`Seara avem doar ${nde(E.length, 'drumuri')} între 15:00 și 20:00, față de ${mii(R.filter((r) => !isGPS(r) && r.o !== r.d && U[r.o] && U[r.d] && mm(r.departure_time) >= 300 && mm(r.departure_time) < 600).length)} dimineața: mulți participanți raportează doar drumul de dus. De aceea doar ${nH} locuri au cel puțin 10 drumuri seara.`,
        `Unde seara mai mult se ajunge (oamenii vin acasă): ${lista(acasa.map((u) => `<b>${esc(u.n)}</b> ${Math.round(100 * u.v)}% (${u.d} sosiri, ${u.o} plecări)`))}. Sunt aceleași locuri care dimineața erau dormitor.`,
        pleaca.length ? `Unde seara mai mult se pleacă: ${lista(pleaca.map((u) => `<b>${esc(u.n)}</b> ${100 - Math.round(100 * u.v)}% plecări (${u.o} plecări, ${u.d} sosiri)`))}.` : '',
        V.length ? `Pe sate (cel puțin 5 drumuri seara de la cel puțin 3 participanți): ${lista(V.map((v) => `${esc(v.n)} ${v.d} sosiri, ${v.o} plecări`))}.` : '',
        'Cum citim: e oglinda hărții de dimineață. Luăm drumurile care pornesc între 15:00 și 20:00 și, pentru fiecare loc, numărăm câte ajung în el și câte pleacă din el. Albastru închis: locul în care oamenii se întorc seara, adică un loc dormitor. Portocaliu: locul din care pleacă spre casă, de la muncă sau de la școală. Fără jurnalul GPS și fără drumurile în interiorul aceluiași loc.'].filter(Boolean)) + '\n' +
      table('Datele hărții', ['Unitate', 'Sosiri seara', 'Plecări seara', 'Ajung în loc'], all.sort((a, b) => b.v - a.v || b.d - a.d).map((u) => [esc(u.n), u.d, u.o, Math.round(100 * u.v) + '%']));
    const top = acasa.slice(0, 3).map((u) => esc(u.n));
    sections.push(section('dormitor-seara', 'Dormitor · fluxul de seară', 'Harta', `Seara, drumul se întoarce: ${lista(top)} primesc mai mult decât trimit`, 'Oglinda hărții de dimineață: pentru fiecare comună și cartier, din drumurile de seară (15:00–20:00) care pleacă din loc sau ajung în el, ce parte ajunge. Albastru închis: oamenii vin acasă. Portocaliu: oamenii pleacă de acolo spre casă. Cercurile sunt sate.', body));
  }

  // ---------- 2e. Sate dormitor seara (15:00–19:59), oglinda hărții de dimineață: aceeași socoteală pentru satele alese din listă (coordonata satului, TomTom)
  {
    const PJ = JSON.parse(fs.readFileSync(path.join(STATIC, 'proiectie.json'), 'utf8')), SATE = JSON.parse(fs.readFileSync(path.join(STATIC, 'sate.json'), 'utf8'));
    const proj = (panel, ll) => { const p = PJ[panel]; return [+(p.cx[0] * ll[0] + p.cx[1] * ll[1] + p.cx[2]).toFixed(1), +(p.cy[0] * ll[0] + p.cy[1] * ll[1] + p.cy[2]).toFixed(1)]; };
    const M = R.filter((r) => !isGPS(r) && r.origin_unit_id !== r.destination_unit_id && mm(r.departure_time) >= 900 && mm(r.departure_time) < 1200);
    const SV = {}, SZ = {};
    for (const r of M) for (const [sd, k] of [['origin', 'o'], ['destination', 'd']]) {
      if (r[sd + '_unit_type'] === 'LOCALITY') { const s = (SV[r[sd + '_unit_id']] ??= { id: r[sd + '_unit_id'], n: r[sd + '_unit_name'], c: r[sd + '_uat_name'], o: 0, d: 0, p: new Set() }); s[k]++; s.p.add(r.participant_id); }
      if (r[sd + '_unit_type'] === 'IAS_ZONE') { (SZ[r[sd + '_zone_id']] ??= { o: 0, d: 0 })[k]++; } }
    const cls = (v) => (v === null ? 'hatch' : v >= 0.8 ? 'var(--q4)' : v >= 0.6 ? 'var(--q2)' : v >= 0.4 ? 'var(--q0)' : v >= 0.2 ? 'var(--t3)' : 'var(--dot-d)');
    const shZ = (id) => { const s = SZ[id]; return s && s.o + s.d >= 10 ? s.d / (s.o + s.d) : null; };
    // pe hartă: satele cu cel puțin 5 drumuri dimineața de la cel puțin 3 participanți; colorate de la 10 drumuri
    const V = Object.values(SV).filter((s) => SATE[s.id] && s.o + s.d >= 5 && s.p.size >= 3).map((s) => ({ ...s, t: s.o + s.d, v: s.o + s.d >= 10 ? s.d / (s.o + s.d) : null })).sort((a, b) => b.t - a.t);
    const maxT = Math.max(...V.map((s) => s.t));
    const inIas = (s) => { const [x, y] = proj('ias', SATE[s.id].ll); return x >= 10 && x <= 630 && y >= 10 && y <= 590; };
    const pts = (panel, kR) => { let c = '', l = ''; for (const s of V) { const [x, y] = proj(panel, SATE[s.id].ll); if (x < -20 || x > 660 || y < -20 || y > 620) continue;
        const r = (kR * Math.sqrt(s.t / maxT) + 3).toFixed(1);
        c += `<circle cx="${x}" cy="${y}" r="${(+r + 2).toFixed(1)}" style="fill:var(--paper)"/><circle cx="${x}" cy="${y}" r="${r}" style="fill:${s.v === null ? 'var(--hatch)' : cls(s.v)};stroke:var(--ink);stroke-width:1.5"/>`;
        if (panel === 'ias' || !inIas(s)) l += `<text x="${(x + +r + 3).toFixed(1)}" y="${(y + 4).toFixed(1)}" class="sm" style="font-weight:700;paint-order:stroke;stroke:var(--paper);stroke-width:3px;stroke-linejoin:round">${esc(s.n)} ${s.v === null ? `(${s.d} sosiri, ${s.o} plecări)` : Math.round(100 * s.v) + '%'}</text>`; }
      return c + l; };
    const fillZ = (id) => (isZ(id) ? 'var(--ctx)' : 'var(--land)');
    const fillI = (id) => (isZ(id) ? cls(shZ(id)) : 'var(--ctx)');
    const col = V.filter((s) => s.v !== null), dorm = col.filter((s) => s.v >= 0.8), alt = col.filter((s) => s.v < 0.8);
    const oS = col.reduce((a, s) => a + s.o, 0), dS = col.reduce((a, s) => a + s.d, 0);
    const satN = (s) => (s.n === s.c ? `${esc(s.n)} (sat)` : `${esc(s.n)} (${esc(s.c)})`);
    const MV = {}; for (const r of R) if (!isGPS(r) && r.origin_unit_type === 'LOCALITY' && r.origin_unit_id !== r.destination_unit_id && mm(r.departure_time) >= 300 && mm(r.departure_time) < 600) MV[r.origin_unit_id] = (MV[r.origin_unit_id] || 0) + 1;
    const body = fig(mapPanel('zmi', { fill: fillZ, aria: 'Satele din jurul Iașului seara: cerc colorat după ce parte din drumurile de seară ajung în sat', ptag: 'Satele · seara, 15:00–20:00 (chenarul: harta din dreapta)', extra: pts('zmi', 14) }),
      mapPanel('ias', { fill: fillI, aria: 'Satele apropiate și cartierele Iașului seara, după ce parte din drumurile de seară ajung acolo', ptag: 'Satele apropiate și cartierele Iașului · seara', extra: pts('ias', 22) })) + '\n' +
      legend('Din drumurile de seară care ating satul sau cartierul, câte ajung acolo (mărimea cercului: câte drumuri)', [[sw('var(--q4)'), '80% sau mai mult · se vine acasă'], [sw('var(--q2)'), '60–79%'], [sw('var(--q0)'), '40–59% · echilibru'], [sw('var(--t3)'), '20–39%'], [sw('var(--dot-d)'), 'sub 20% · se pleacă acasă'], [sw('var(--hatch)'), 'sat cu 5–9 drumuri seara (cifrele, fără procent)']]) + '\n' +
      notes([`Seara, doar ${nde(V.length, 'sate')} au cel puțin 5 drumuri de la cel puțin 3 participanți, și ${col.length ? `doar ${col.length === 1 ? 'unul' : col.length} trece de 10: ${lista(col.map((s) => `<b>${esc(s.n)}</b>, ${s.d} sosiri și ${s.o} plecări (${Math.round(100 * s.v)}% sosiri)`))}` : 'niciunul nu trece de 10'}. Celelalte: ${lista(V.filter((s) => s.v === null).map((s) => `${satN(s)}, ${s.d} sosiri și ${s.o} plecări`)) || '–'}.`,
        `Comparația cu dimineața arată cât lipsește: ${lista(V.filter((s) => MV[s.id]).map((s) => `din ${esc(s.n)} pleacă dimineața ${nde(MV[s.id], 'drumuri')}, seara se întorc ${s.d}`))}. Mulți participanți raportează doar drumul de dus, așa că harta de seară pe sate e încă doar un semnal; se va umple pe măsură ce oamenii raportează și întoarcerea.`,
        'Cum citim: același calcul ca pe harta de seară, dar pe sate, și oglinda hărții satelor de dimineață: aici numărăm ce parte din drumurile de seară ajung în sat. Contează doar drumurile în care participantul a ales satul din listă. Satul e pus în centrul lui, nu la adresa cuiva. Procentul apare de la 10 drumuri; sub 10 arătăm doar cifrele.']) + '\n' +
      table('Datele hărții', ['Sat', 'Comuna', 'Sosiri seara', 'Plecări seara', 'Ajung în sat', 'Plecări dimineața'], V.map((s) => [esc(s.n), esc(s.c), s.d, s.o, s.v === null ? '–' : Math.round(100 * s.v) + '%', MV[s.id] || 0]));
    sections.push(section('dormitor-sate-seara', 'Sate dormitor · seara', 'Harta', 'Seara, pe sate avem încă prea puține drumuri: se vede doar întoarcerea în Vișan', 'Oglinda hărții satelor de dimineață: fiecare cerc e un sat, colorat după ce parte din drumurile de seară (15:00–20:00) ajung în sat. Seara avem mult mai puține drumuri, de aceea apar doar câteva sate.', body));
  }

  // ---------- 3. Fluxuri
  const FLOWS = {};
  {
    const F = D.rel.filter((r) => r.n >= 2 && r.o !== r.d && U[r.o] && U[r.d]);
    const maxN = Math.max(...F.map((r) => r.n));
    const draw = (panel) => { let s = '', nodes = new Set();
      for (const r of [...F].sort((a, b) => a.n - b.n)) { const a = anchor(panel, r.o), b = anchor(panel, r.d); if (!a || !b) continue;
        const k = r.o + '>' + r.d, cls = r.n >= 10 ? 'fl3' : r.n >= 5 ? 'fl2' : 'fl1', w = (1.2 + (9 * Math.sqrt(r.n)) / Math.sqrt(maxN)).toFixed(1);
        const mx = (a[0] + b[0]) / 2 - (b[1] - a[1]) * 0.12, my = (a[1] + b[1]) / 2 + (b[0] - a[0]) * 0.12;
        s += `<path d="M${a[0]} ${a[1]} Q${mx.toFixed(1)} ${my.toFixed(1)} ${b[0]} ${b[1]}" class="flow ${cls}" stroke-width="${w}" data-f="${k}"/>`; nodes.add(r.o); nodes.add(r.d); FLOWS[k] = { a: relName(r.o), b: relName(r.d), n: r.n, p: r.p, med: r.med }; }
      for (const id of nodes) { const a = anchor(panel, id); if (a) s += `<circle cx="${a[0]}" cy="${a[1]}" r="3" class="node"/>`; }
      return s; };
    const base = (panel) => (id) => (panel === 'zmi' ? 'var(--land)' : isZ(id) ? 'var(--land)' : 'var(--ctx)');
    const lz = coms.filter((u) => u.o >= 30).map((u) => ({ id: u.id, at: (() => { const a = anchor('zmi', u.id); return [a[0], a[1] + 22]; })(), lines: [['lbl', u.n]] }));
    const li = zones.filter((u) => u.t >= 30).map((u) => ({ id: u.id, at: (() => { const a = anchor('ias', u.id); return [a[0], a[1] - 8]; })(), lines: [['lbl', shortName(u.id)]] }));
    const R10 = D.rel.filter((r) => r.n >= 10 && r.o !== r.d && U[r.o] && U[r.d]);
    const barnD = R10.filter((r) => r.o === BARN && isZ(r.d)).map((r) => uname(r.d));
    const body = fig(mapPanel('zmi', { fill: base('zmi'), aria: 'Fluxuri origine–destinație între comune și oraș', ptag: 'Zona Metropolitană', extra: draw('zmi'), labels: lz }),
      mapPanel('ias', { fill: base('ias'), aria: 'Fluxuri origine–destinație între zonele Iașului', ptag: 'Municipiul Iași, mărit', extra: draw('ias'), labels: li })) + '\n' +
      legend('Deplasări pe relație', [['<span class="sw-line fl3"></span>', '10 sau mai multe'], ['<span class="sw-line fl2"></span>', '5–9'], ['<span class="sw-line fl1"></span>', '2–4']]) + '\n' +
      notes([`<b>${nde(R10.length, 'relații')}</b> au trecut pragul de 10: ${R10.map((r) => `${relName(r.o)} → ${relName(r.d)} (${r.n}${r.p === 1 ? ', un singur participant' : ''})`).join(', ')}.`,
        barnD.length >= 2 ? `Comuna Bârnova trimite deja cel puțin 10 deplasări spre ${barnD.length} zone diferite: ${lista(barnD)}. Studențesc → Copou rămâne axa studenților, făcută mai ales cu autobuzul, tramvaiul sau pe jos.` : '',
        `Din ${nde(D.rel.length, 'relații')} distincte între unități, ${D.rel.filter((r) => r.n === 1).length} au o singură deplasare și nu apar pe hartă.`].filter(Boolean)) + '\n' +
      table('Datele hărții', ['Relație', 'Deplasări', 'Participanți', 'Mediană'], D.rel.filter((r) => r.n >= 3 && U[r.o] && U[r.d]).map((r) => [`${relName(r.o)} → ${relName(r.d)}`, r.n, r.p, fmt(r.med) + ' min']));
    sections.push(section('fluxuri', 'Fluxuri Origine → Destinație', 'Harta 3', 'Primele axe de deplasare', 'Linii de dorință între centrele unităților, nu trasee reale. Grosimea liniei e proporțională cu numărul de deplasări; sunt afișate doar relațiile cu cel puțin 2 deplasări.', body));
  }

  // ---------- 4. Durata mediană
  // Bucium: drumul e lung și pentru că aproape nimic nu se face în cartier (puține dotări, plecare în masă dimineața)
  function bucNota() {
    const B = 'IAS-Z10'; if (!U[B]) return '';
    const P = R.filter((r) => !isGPS(r) && r.o === B), M = P.filter((r) => mm(r.departure_time) >= 300 && mm(r.departure_time) < 600);
    if (M.length < 30) return '';
    const inLoc = P.filter((r) => r.d === B).length, cnt = (ids) => M.filter((r) => ids.includes(r.d)).length;
    const pr = (k) => Math.round((100 * k) / M.length) + '%';
    const PR = ['IAS-Z14', 'IAS-Z01', 'IAS-Z16'].filter((id) => U[id]);
    const scop = (p) => M.filter((r) => r.purpose === p).length;
    const dt = (ST.dotari || {})[U[B].n];
    return `<b>Bucium</b>: drumul e lung și pentru că cartierul are foarte puține dotări publice, servicii și școli${dt ? ` (${dt.total} dotări în OpenStreetMap, față de ${(ST.dotari[U['IAS-Z15']?.n] || {}).total ?? '–'} în Centru)` : ''}. Din ${nde(P.length, 'plecări')} raportate din Bucium, doar ${inLoc} ${inLoc === 1 ? 'rămâne' : 'rămân'} în cartier; ${nde(M.length, 'drumuri')} pornesc dimineața (05:00–10:00), ${pr(scop('work'))} spre muncă și ${pr(scop('education'))} spre școală sau facultate: un exod zilnic, de dimineață. Merg spre Centru (${pr(cnt(['IAS-Z15']))}), Copou (${pr(cnt(['IAS-Z05']))}) și în jurul Podului Roș, spre Cantemir, Bularga și Studențesc (${pr(cnt(PR))}).`;
  }
  {
    const c = (u) => (u.o < 10 ? 'hatch' : u.med < 30 ? 'var(--t1)' : u.med < 45 ? 'var(--t2)' : u.med < 60 ? 'var(--t3)' : 'var(--t4)');
    const fz = (id) => (id === IASI_UAT ? 'var(--q0)' : c(U[id])), fi = (id) => (isZ(id) ? c(U[id]) : id === IASI_UAT ? 'var(--q0)' : 'var(--ctx)');
    const lz = coms.filter((u) => u.o >= 10).map((u) => ({ id: u.id, lines: [['num', fmt(u.med) + '′'], ['sm', `${u.n} · n=${u.o}`]] }));
    const li = zones.filter((u) => u.o >= 10).map((u) => ({ id: u.id, lines: [['lbl', shortName(u.id)], ['num', fmt(u.med) + '′'], ['sm', 'n=' + u.o, 16]] }));
    const V = Object.values(U).filter((u) => u.o >= 10).sort((a, b) => b.med - a.med || b.o - a.o);
    const lng = V.slice(0, 2), sh = V.slice(-3).reverse();
    S.durataMed = median(R.map((r) => r.duration_min));
    const body = fig(mapPanel('zmi', { fill: fz, aria: 'Durata mediană a deplasărilor după unitatea de plecare · comune', ptag: 'Zona Metropolitană', labels: lz }),
      mapPanel('ias', { fill: fi, aria: 'Durata mediană a deplasărilor după unitatea de plecare · zone Iași', ptag: 'Municipiul Iași, mărit', labels: li })) + '\n' +
      legend('Minute, mediană', [[sw('var(--t1)'), 'sub 30 min'], [sw('var(--t2)'), '30–44'], [sw('var(--t3)'), '45–59'], [sw('var(--t4)'), '60 min sau mai mult'], [swHatch, 'sub 10 plecări']]) + '\n' +
      notes([`Cele mai lungi drumuri pornesc din <b>${comName(lng[0].id)}</b> (${fmt(lng[0].med)} min, n=${lng[0].o}) și din <b>${comName(lng[1].id)}</b> (${fmt(lng[1].med)} min).`,
        `Cele mai scurte: ${sh.map((u) => `${comName(u.id)} (${fmt(u.med)} min)`).join(', ')}.`,
        bucNota(),
        'Durata depinde și de destinație și de modul de transport; harta compară locuri de plecare, nu calitatea drumului.'].filter(Boolean)) + '\n' +
      table('Datele hărții', ['Unitate de plecare', 'Plecări', 'Mediană'], V.map((u) => [u.n, u.o, fmt(u.med) + '′']));
    sections.push(section('durata', 'Durata mediană', 'Harta 4', 'Cât durează drumul, după locul de plecare', 'Durata mediană a deplasărilor care pornesc din fiecare unitate, spre orice destinație. Apar doar unitățile cu cel puțin 10 plecări; restul sunt hașurate.', body));
  }

  // ---------- 4b. Durata după destinație
  {
    const c = (u) => (u.dG < 10 ? 'hatch' : u.medD < 30 ? 'var(--t1)' : u.medD < 45 ? 'var(--t2)' : u.medD < 60 ? 'var(--t3)' : 'var(--t4)');
    const fz = (id) => (id === IASI_UAT ? 'var(--q0)' : c(U[id])), fi = (id) => (isZ(id) ? c(U[id]) : id === IASI_UAT ? 'var(--q0)' : 'var(--ctx)');
    const lz = coms.filter((u) => u.dG >= 10).map((u) => ({ id: u.id, lines: [['num', fmt(u.medD) + '′'], ['sm', `${u.n} · n=${u.dG}`]] }));
    const li = zones.filter((u) => u.dG >= 10).map((u) => ({ id: u.id, lines: [['lbl', shortName(u.id)], ['num', fmt(u.medD) + '′'], ['sm', 'n=' + u.dG, 16]] }));
    const V = Object.values(U).filter((u) => u.dG >= 10).sort((a, b) => b.medD - a.medD || b.dG - a.dG);
    const lng = V.slice(0, 3), sh = V.slice(-3).reverse();
    const cop = U['IAS-Z05'], cen = U['IAS-Z15'];
    const body = fig(mapPanel('zmi', { fill: fz, aria: 'Durata mediană a deplasărilor după unitatea de sosire · comune', ptag: 'Zona Metropolitană', labels: lz }),
      mapPanel('ias', { fill: fi, aria: 'Durata mediană a deplasărilor după unitatea de sosire · zone Iași', ptag: 'Municipiul Iași, mărit', labels: li })) + '\n' +
      legend('Minute, mediană', [[sw('var(--t1)'), 'sub 30 min'], [sw('var(--t2)'), '30–44'], [sw('var(--t3)'), '45–59'], [sw('var(--t4)'), '60 min sau mai mult'], [swHatch, 'sub 10 sosiri']]) + '\n' +
      notes([`Cele mai lungi drumuri ajung în ${lista(lng.map((u) => `<b>${comName(u.id)}</b> (${fmt(u.medD)} min, n=${u.dG})`))}.`,
        `Cele mai scurte: ${lista(sh.map((u) => `${comName(u.id)} (${fmt(u.medD)} min)`))}.`,
        `Cele două mari destinații: <b>Copou</b> primește ${nde(cop.d, 'drumuri')}, cu mediana de ${nde(fmt(cop.medD), 'minute')}, iar <b>Centru</b> ${nde(cen.d, 'drumuri')}, cu ${nde(fmt(cen.medD), 'minute')}. Spre ele vin oameni din tot orașul și din comune, deci și drumuri lungi.`,
        'Harta compară locurile de sosire: cât durează, de obicei, drumul care se termină acolo, de oriunde ar porni. Depinde mult de cine vine: o destinație cu mulți navetiști din comune are durate mai mari.']) + '\n' +
      table('Datele hărții', ['Unitate de sosire', 'Sosiri', 'Mediană'], V.map((u) => [u.n, u.dG, fmt(u.medD) + '′']));
    sections.push(section('durata-dest', 'Durata după destinație', 'Harta', 'Cât durează drumul, după locul de sosire', 'Durata mediană a deplasărilor care ajung în fiecare unitate, de oriunde ar porni. Apar doar unitățile cu cel puțin 10 sosiri; restul sunt hașurate. Fără jurnalul GPS.', body));
  }

  // ---------- 4c. Durata pe relații O–D
  {
    // fără jurnalul GPS: un singur participant ar domina relațiile Tomești – Studențesc
    const RG = {}; for (const r of R) if (!isGPS(r) && r.o !== r.d && U[r.o] && U[r.d]) (RG[r.o + '>' + r.d] ??= []).push(r);
    const F = Object.entries(RG).map(([k, L]) => { const [o, d] = k.split('>'); const T = L.map((r) => r.duration_min).sort((x, y) => x - y); return { o, d, n: L.length, p: new Set(L.map((r) => r.participant_id)).size, med: median(T), p90: T[Math.min(T.length - 1, Math.ceil(0.9 * T.length) - 1)] }; })
      .filter((r) => r.n >= 5 && r.p >= 3);
    const col = (m) => (m < 30 ? 'var(--t1)' : m < 45 ? 'var(--t2)' : m < 60 ? 'var(--t3)' : 'var(--t4)');
    const maxN = Math.max(...F.map((r) => r.n));
    const draw = (panel) => { let s = '', nodes = new Set();
      for (const r of [...F].sort((a, b) => a.n - b.n)) { const a = anchor(panel, r.o), b = anchor(panel, r.d); if (!a || !b) continue;
        const k = r.o + '>' + r.d, w = (1.5 + (8 * Math.sqrt(r.n)) / Math.sqrt(maxN)).toFixed(1);
        const mx = (a[0] + b[0]) / 2 - (b[1] - a[1]) * 0.12, my = (a[1] + b[1]) / 2 + (b[0] - a[0]) * 0.12;
        s += `<path d="M${a[0]} ${a[1]} Q${mx.toFixed(1)} ${my.toFixed(1)} ${b[0]} ${b[1]}" class="flow" style="stroke:${col(r.med)}" stroke-width="${w}" data-f="${k}"/>`; nodes.add(r.o); nodes.add(r.d); FLOWS[k] = { a: relName(r.o), b: relName(r.d), n: r.n, p: r.p, med: r.med }; }
      for (const id of nodes) { const a = anchor(panel, id); if (a) s += `<circle cx="${a[0]}" cy="${a[1]}" r="3" class="node"/>`; }
      return s; };
    const base = (panel) => (id) => (panel === 'zmi' ? 'var(--land)' : isZ(id) ? 'var(--land)' : 'var(--ctx)');
    // matricea plecare × sosire: cele mai frecvente origini și destinații
    const cnt = (k) => { const c = {}; for (const r of F) c[r[k]] = (c[r[k]] || 0) + r.n; return Object.entries(c).sort((x, y) => y[1] - x[1]).map(([id]) => id); };
    const cols = cnt('d').slice(0, 7), rows = cnt('o').filter((id) => F.some((r) => r.o === id && cols.includes(r.d))).slice(0, 12);
    const cell = Object.fromEntries(F.map((r) => [r.o + '>' + r.d, r]));
    const sn = (id) => (isZ(id) ? shortName(id) || uname(id) : uname(id));
    const tc = (m) => (m < 30 || m >= 60 ? 'fill:#FFFFFF' : '');
    const matrix = (() => { const x0 = 150, cw = 68, y0 = 92, rh = 38;
      let s = `<svg class="map" viewBox="0 0 640 600" role="img" aria-label="Tabel colorat: durata mediană pe perechi plecare–sosire"><text x="16" y="28" class="axt">Durata mediană, minute (plecare → sosire)</text>`;
      cols.forEach((c, j) => { s += `<text x="${x0 + j * cw + cw / 2}" y="${y0 - 12}" text-anchor="middle" class="ax-l">${esc(sn(c))}</text>`; });
      s += `<text x="${x0 - 8}" y="${y0 - 12}" text-anchor="end" class="sm">plecare ↓ · sosire →</text>`;
      rows.forEach((o, i) => { const y = y0 + i * rh;
        s += `<text x="${x0 - 8}" y="${y + rh / 2 + 5}" text-anchor="end" class="ax-l">${esc(sn(o) + (isZ(o) ? '' : ' (c.)'))}</text>`;
        cols.forEach((c, j) => { const r = cell[o + '>' + c], x = x0 + j * cw;
          if (o === c) { s += `<rect x="${x + 1}" y="${y + 1}" width="${cw - 2}" height="${rh - 2}" style="fill:var(--q0)"/>`; return; }
          if (!r) { s += `<rect x="${x + 1}" y="${y + 1}" width="${cw - 2}" height="${rh - 2}" style="fill:var(--q1)"/><text x="${x + cw / 2}" y="${y + rh / 2 + 4}" text-anchor="middle" class="sm">·</text>`; return; }
          s += `<rect x="${x + 1}" y="${y + 1}" width="${cw - 2}" height="${rh - 2}" style="fill:${col(r.med)}" data-f="${o}>${c}"/><text x="${x + cw / 2}" y="${y + rh / 2 + 1}" text-anchor="middle" class="num" style="font-size:14px;${tc(r.med)}">${fmt(r.med, 0)}</text><text x="${x + cw / 2}" y="${y + rh / 2 + 13}" text-anchor="middle" style="font-size:9px;${tc(r.med) || 'fill:var(--ink)'}">n=${r.n}</text>`; }); });
      return s + `<text x="16" y="${y0 + rows.length * rh + 24}" class="sm">Celulele goale: sub 5 drumuri de la cel puțin 3 participanți.</text></svg>`; })();
    const R10 = F.filter((r) => r.n >= 10).sort((a, b) => b.med - a.med);
    const lng = R10.slice(0, 4), sh = R10.slice(-4).reverse();
    const ci = R10.filter((r) => !isZ(r.o) && isZ(r.d)), zz = R10.filter((r) => isZ(r.o) && isZ(r.d));
    const body = fig(mapPanel('zmi', { fill: base('zmi'), aria: 'Durata mediană pe relațiile origine–destinație · zona metropolitană', ptag: 'Zona Metropolitană', extra: draw('zmi') }),
      matrix) + '\n' +
      legend('Durata mediană pe relație (grosimea liniei: numărul de drumuri)', [[sw('var(--t1)'), 'sub 30 min'], [sw('var(--t2)'), '30–44'], [sw('var(--t3)'), '45–59'], [sw('var(--t4)'), '60 min sau mai mult']]) + '\n' +
      notes([`Dintre cele ${nde(R10.length, 'relații')} cu cel puțin 10 drumuri, cele mai lungi sunt ${lista(lng.map((r) => `<b>${relName(r.o)} → ${relName(r.d)}</b> (${fmt(r.med)} min, n=${r.n})`))}.`,
        `Cele mai scurte: ${lista(sh.map((r) => `${relName(r.o)} → ${relName(r.d)} (${fmt(r.med)} min)`))}.`,
        ci.length && zz.length ? `Din comune spre oraș, relația tipică durează ${nde(fmt(median(ci.map((r) => r.med)), 0), 'minute')}; între cartierele Iașului, ${nde(fmt(median(zz.map((r) => r.med)), 0), 'minute')} (mediana relațiilor cu cel puțin 10 drumuri).` : '',
        'O relație e perechea loc de plecare → loc de sosire. Linia leagă centrele unităților și nu e traseul real; culoarea arată cât durează drumul obișnuit pe acea pereche. Apar doar relațiile cu cel puțin 5 drumuri de la cel puțin 3 participanți, ca să nu reprezinte o singură persoană, și fără jurnalul GPS.'].filter(Boolean)) + '\n' +
      table('Datele hărții', ['Relație', 'Deplasări', 'Participanți', 'Mediană', 'P90'], [...F].sort((a, b) => b.n - a.n).map((r) => [`${relName(r.o)} → ${relName(r.d)}`, r.n, r.p, fmt(r.med) + ' min', fmt(r.p90) + ' min']), '<p class="fine">P90 = durata sub care se încadrează 9 din 10 drumuri pe relație.</p>');
    sections.push(section('durata-od', 'Durata pe relații Origine → Destinație', 'Harta', 'Cât durează drumul, de la un loc la altul', 'Stânga: fiecare linie e o pereche loc de plecare → loc de sosire, colorată după durata mediană a drumurilor de pe ea. Dreapta: aceleași durate pentru cele mai frecvente locuri de plecare și de sosire, ca tabel. Doar perechile cu cel puțin 5 deplasări de la cel puțin 3 participanți.', body));
  }

  // ---------- 4d. Relații O–D pe sate și cartiere (nivelul „zonă / localitate” din dashboard): hartă + tabel
  {
    const { describe } = require(path.join(__dirname, '..', '..', 'server', 'stats.js'));
    const PJ = JSON.parse(fs.readFileSync(path.join(STATIC, 'proiectie.json'), 'utf8')), SATE = JSON.parse(fs.readFileSync(path.join(STATIC, 'sate.json'), 'utf8')); // sate: coordonata satului (TomTom), nu cea din aplicație
    const proj = (panel, lon, lat) => { const p = PJ[panel]; return [+(p.cx[0] * lon + p.cx[1] * lat + p.cx[2]).toFixed(1), +(p.cy[0] * lon + p.cy[1] * lat + p.cy[2]).toFixed(1)]; };
    const MOD = { car: 'mașina', bus: 'autobuzul', tram: 'tramvaiul', walk: 'pe jos', bike: 'bicicleta', train: 'trenul', multimodal: 'combinat', taxi: 'taxiul', moto: 'moto' };
    // UAT_REST = punct ales pe hartă în comună, fără a alege satul; LOCALITY = satul ales din listă (coordonata oficială a satului)
    const lab = (r, s) => { const t = r[s + '_unit_type'], n = r[s + '_unit_name'] || '', c = r[s + '_uat_name'] || '';
      if (t === 'UAT_REST') return `${c} (comuna)`;
      if (t === 'IAS_ZONE' || !c) return n;
      return n === c ? `${n} (sat)` : `${n} (${c})`; };
    const RG = {}, NM = {}, PT = {};
    for (const r of R) { const o = r.origin_unit_id, d = r.destination_unit_id; if (isGPS(r) || !o || !d || o === d) continue; const k = o + '>' + d; (RG[k] ??= []).push(r); NM[k] ??= [lab(r, 'origin'), lab(r, 'destination')];
      for (const sd of ['origin', 'destination']) { const id = r[sd + '_unit_id'], t = r[sd + '_unit_type']; if (PT[id]) continue;
        PT[id] = { t, n: r[sd + '_unit_name'], ll: t === 'LOCALITY' && SATE[id] ? SATE[id].ll : null, ref: t === 'IAS_ZONE' ? r[sd + '_zone_id'] : t === 'UAT_REST' ? 'UAT-' + r[sd + '_uat'] : null }; } }
    const F = Object.entries(RG).map(([k, L]) => { const st = describe(L.map((r) => r.duration_min)); const cnt = (f) => { const m = {}; for (const r of L) if (r[f]) m[r[f]] = (m[r[f]] || 0) + 1; return Object.entries(m).sort((a, b) => b[1] - a[1]); };
      const md = cnt('mode')[0], bd = cnt('departure_time_band')[0], [oi, di] = k.split('>');
      return { k, oi, di, o: NM[k][0], d: NM[k][1], n: L.length, p: new Set(L.map((r) => r.participant_id)).size, st, op: Math.round((100 * L.filter((r) => r.has_stops === 1).length) / L.length), mod: md ? `${MOD[md[0]] || md[0]} ${Math.round((100 * md[1]) / L.length)}%` : '–', band: bd ? bd[0] : '–' }; })
      .filter((r) => r.n >= 5 && r.p >= 3).sort((a, b) => b.n - a.n || b.st.median - a.st.median);
    const pos = (panel, id) => { const q = PT[id]; if (!q) return null; if (q.ll) return proj(panel, q.ll[0], q.ll[1]); return q.t === 'IAS_ZONE' ? anchor(panel, q.ref) : null; }; // „(comuna)” fără sat: nu are un punct sigur, rămâne doar în tabel
    const inIasi = (id) => PT[id] && PT[id].t === 'IAS_ZONE';
    const col = (m) => (m < 30 ? 'var(--t1)' : m < 45 ? 'var(--t2)' : m < 60 ? 'var(--t3)' : 'var(--t4)');
    const maxN = Math.max(...F.map((r) => r.n));
    const draw = (panel, L) => { let s = '', lbl = '', nodes = new Map();
      for (const r of [...L].sort((a, b) => a.n - b.n)) { const a = pos(panel, r.oi), b = pos(panel, r.di); if (!a || !b) continue;
        const w = (1.5 + (9 * Math.sqrt(r.n)) / Math.sqrt(maxN)).toFixed(1);
        const mx = (a[0] + b[0]) / 2 - (b[1] - a[1]) * 0.15, my = (a[1] + b[1]) / 2 + (b[0] - a[0]) * 0.15;
        // săgeata: vârful la punctul de sosire, pe direcția curbei la capăt; linia se oprește la baza săgeții
        const dl = Math.hypot(b[0] - mx, b[1] - my) || 1, ux = (b[0] - mx) / dl, uy = (b[1] - my) / dl, rr = PT[r.di].t === 'IAS_ZONE' ? 3 : 4.5;
        const L = 6 + 1.5 * w, h = 3 + 0.9 * w, tx = b[0] - ux * (rr + 1), ty = b[1] - uy * (rr + 1), bx = tx - ux * L, by = ty - uy * L, ex = tx - ux * L * 0.8, ey = ty - uy * L * 0.8;
        const f1 = (v) => v.toFixed(1);
        s += `<path d="M${a[0]} ${a[1]} Q${f1(mx)} ${f1(my)} ${f1(ex)} ${f1(ey)}" class="flow" style="stroke:${col(r.st.median)}" stroke-width="${w}" data-f="${r.k}"/>`;
        s += `<path d="M${f1(tx)} ${f1(ty)} L${f1(bx - uy * h)} ${f1(by + ux * h)} L${f1(bx + uy * h)} ${f1(by - ux * h)}Z" style="fill:${col(r.st.median)};stroke:var(--paper);stroke-width:0.8;pointer-events:none"/>`;
        FLOWS[r.k] = { a: esc(r.o), b: esc(r.d), n: r.n, p: r.p, med: r.st.median };
        nodes.set(r.oi, (nodes.get(r.oi) || 0) + r.n); nodes.set(r.di, nodes.get(r.di) || 0); }
      for (const [id, n] of nodes) { const a = pos(panel, id), q = PT[id], sat = q.t !== 'IAS_ZONE';
        s += `<circle cx="${a[0]}" cy="${a[1]}" r="${sat ? 4.5 : 3}" class="node"${sat ? ' style="fill:var(--ink)"' : ''}/>`;
        { const t = q.t === 'UAT_REST' ? `${q.n.replace(/ \(.*\)$/, '')} (comuna)` : sat ? q.n : shortName(id) || q.n;
          lbl += `<text x="${a[0] + 7}" y="${a[1] - 6}" class="sm" style="font-weight:${n ? 700 : 400};paint-order:stroke;stroke:var(--paper);stroke-width:3px;stroke-linejoin:round">${esc(t)}</text>`; } }
      return s + lbl; };
    const FZ = F.filter((r) => !inIasi(r.oi) || !inIasi(r.di)), FI = F.filter((r) => inIasi(r.oi) && inIasi(r.di) && r.n >= 10);
    const base = (panel) => (id) => (panel === 'zmi' ? 'var(--land)' : isZ(id) ? 'var(--land)' : 'var(--ctx)');
    const F10 = F.filter((r) => r.n >= 10), lungi = [...F10].sort((a, b) => b.st.median - a.st.median).slice(0, 4), varb = [...F10].sort((a, b) => b.st.p90_minus_median - a.st.p90_minus_median).slice(0, 3);
    const sate = F.filter((r) => PT[r.oi].t === 'LOCALITY');
    const rows = F.map((r) => [`${esc(r.o)} → ${esc(r.d)}`, r.n, r.p, fmt(r.st.median) + '′', `${fmt(r.st.p25)}–${fmt(r.st.p75)}′`, fmt(r.st.p90) + '′', r.op + '%', r.band, r.mod]);
    const body = fig(mapPanel('ias', { fill: base('ias'), aria: 'Hartă: relațiile dinspre satele din jurul Iașului, colorate după durata mediană', ptag: 'Dinspre satele din jurul Iașului', extra: draw('ias', FZ) }),
        mapPanel('ias', { fill: base('ias'), aria: 'Hartă: relațiile între cartierele Iașului, colorate după durata mediană', ptag: 'Între cartierele Iașului (cel puțin 10 drumuri)', extra: draw('ias', FI) })) + '\n' +
      legend('Durata mediană pe relație (săgeata arată sensul: de unde se pleacă → unde se ajunge; grosimea liniei: numărul de drumuri; punct negru: satul)', [[sw('var(--t1)'), 'sub 30 min'], [sw('var(--t2)'), '30–44'], [sw('var(--t3)'), '45–59'], [sw('var(--t4)'), '60 min sau mai mult']]) + '\n' +
      notes([
      `${nde(F.length, 'relații')} au cel puțin 5 drumuri de la cel puțin 3 participanți (${nde(F10.length, 'relații')} au cel puțin 10). ${sate.length ? `Din sate pornesc ${sate.length} dintre ele; cea mai mare e <b>${esc(sate[0].o)} → ${esc(sate[0].d)}</b>: ${nde(sate[0].n, 'drumuri')} de la ${nde(sate[0].p, 'participanți')}, mediana ${nde(fmt(sate[0].st.median), 'minute')}, iar un drum din zece depășește ${nde(fmt(sate[0].st.p90), 'minute')}.` : ''}`,
      `Cele mai lungi relații cu cel puțin 10 drumuri: ${lista(lungi.map((r) => `${esc(r.o)} → ${esc(r.d)} (${fmt(r.st.median)} min, n=${r.n})`))}.`,
      `Unde durata variază cel mai mult de la o zi la alta (diferența dintre P90 și mediană): ${lista(varb.map((r) => `${esc(r.o)} → ${esc(r.d)} (+${fmt(r.st.p90_minus_median)} min)`))}. Pentru cine trebuie să ajungă la o oră fixă, contează și această rezervă de timp.`,
      'Cum citim: aici locurile sunt mai mărunte decât pe harta relațiilor: satele fiecărei comune și cartierele Iașului. Satul e pus în centrul lui, nu la adresa cuiva; satele mai depărtate de oraș nu încap pe hartă și nici relațiile „(comuna)”, care nu au un punct sigur, dar toate sunt în tabel. „(comuna)” înseamnă că participantul a ales un punct pe hartă în comună, fără să aleagă satul. Săgeata arată sensul drumului: linia pleacă din locul de plecare și se termină cu vârful săgeții în locul de sosire; drumurile dus și întors se curbează în părți diferite. Linia nu e traseul real. P25–P75 e intervalul în care se află jumătate dintre drumuri; P90 e durata depășită de un drum din zece. „Cu opriri” = drumuri cu cel puțin o oprire pe traseu. Apar doar perechile cu cel puțin 5 drumuri de la cel puțin 3 participanți, fără jurnalul GPS și fără drumurile în interiorul aceluiași loc.']) + '\n' +
      table(`Toate cele ${F.length} de relații (minute)`, ['Relație', 'Drumuri', 'Participanți', 'Mediană', 'P25–P75', 'P90', 'Cu opriri', 'Plecare de vârf', 'Mod principal'], rows);
    sections.push(section('durata-od-sate', 'Relații O–D pe sate și cartiere', 'Harta', `Din satul ${esc(PT[sate[0].oi].n)} pleacă cea mai mare relație: ${nde(sate[0].n, 'drumuri')} spre ${esc(sate[0].d)}, de ${nde(fmt(sate[0].st.median), 'minute')}`, 'Aceleași durate ca pe harta relațiilor, dar pe locuri mai mici: satele fiecărei comune și cartierele Iașului. Stânga: drumurile care pornesc dintr-un sat din jurul orașului. Dreapta: drumurile între cartierele Iașului. Culoarea arată durata obișnuită, grosimea câte drumuri sunt.', body));
  }

  // ---------- 5. Durata în timp
  {
    const W = R.filter((r) => r.day_type === 'weekday' && !vac(r.trip_date) && r.duration_min <= 180);
    const inI = (r) => isZ(r.o) && isZ(r.d);
    const B = [['06–07', 360, 420], ['07–08', 420, 480], ['08–09', 480, 540], ['09–12', 540, 720], ['12–15', 720, 900], ['15–18', 900, 1080], ['18–22', 1080, 1320]];
    const H = B.map(([l, a, z]) => { const X = W.filter((r) => mm(r.departure_time) >= a && mm(r.departure_time) < z); const I = X.filter(inI); return { l, n: X.length, med: median(X.map((r) => r.duration_min)), ni: I.length, medi: median(I.map((r) => r.duration_min)) }; });
    const PER = [['1–7 oct.', (d) => d <= '2026-10-07'], ['8–15 oct.', (d) => d >= '2026-10-08' && d <= '2026-10-15'], ['16–23 oct.', (d) => d >= '2026-10-16' && d <= '2026-10-23'], [zi(D.last).m === 11 ? `2–${zi(D.last).d} nov.` : `2 nov. – ${zi(D.last).d} ${LS[zi(D.last).m - 1]}`, (d) => d >= '2026-11-02']];
    const grp = { 'Toate': () => true, 'În Iași': inI, 'Bârnova → Iași': (r) => r.o === BARN && isZ(r.d), 'Alte comune → Iași': (r) => !isZ(r.o) && r.o !== BARN && isZ(r.d) };
    const P = {}; for (const [g, f] of Object.entries(grp)) P[g] = PER.map(([l, pf]) => { const X = W.filter((r) => pf(r.trip_date) && f(r)); return { l, n: X.length, med: median(X.map((r) => r.duration_min)) }; });
    const WE = R.filter((r) => r.day_type === 'weekend' && r.duration_min <= 180);
    const n180 = R.filter((r) => r.duration_min > 180).length;
    // grafic 2: linii pe perioade
    const series = [['În Iași', 'var(--t3)'], ['Bârnova → Iași', 'var(--ink)'], ['Alte comune → Iași', 'var(--u3)']];
    const vals = series.flatMap(([g]) => P[g].map((x) => x.med).filter((v) => v != null));
    const lo = Math.floor(Math.min(...vals) / 10) * 10 - 10, hi = Math.ceil(Math.max(...vals) / 10) * 10 + 10;
    const Y = (v) => 530 - (460 * (v - lo)) / (hi - lo), X = (i) => 110 + i * (430 / (PER.length - 1));
    let g2 = `<svg class="map" viewBox="0 0 640 600" role="img" aria-label="Grafic: durata mediană pe perioade"><text x="16" y="28" class="axt">Durata mediană pe perioade (minute, zile lucrătoare)</text>`;
    for (let v = lo; v <= hi; v += 10) g2 += `<line x1="70" y1="${Y(v).toFixed(1)}" x2="610" y2="${Y(v).toFixed(1)}" class="grid"/><text x="62" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end" class="ax">${v}</text>`;
    PER.forEach(([l], i) => { g2 += `<text x="${X(i)}" y="550" text-anchor="middle" class="ax-l">${l}</text>`; });
    g2 += `<text x="${X(1)}" y="568" text-anchor="middle" class="sm">Sărbătorile Iașului</text>`;
    series.forEach(([g, c], si) => { const pts = P[g].map((x, i) => (x.med == null || x.n < 5 ? null : [X(i), Y(x.med), x])).filter(Boolean);
      g2 += `<path d="${pts.map((p, i) => (i ? 'L' : 'M') + p[0] + ' ' + p[1].toFixed(1)).join('')}" style="fill:none;stroke:${c};stroke-width:3"/>`;
      pts.forEach(([x, y, d]) => { g2 += `<circle cx="${x}" cy="${y.toFixed(1)}" r="6" style="fill:${c}"/><text x="${x}" y="${(y + (si === 0 ? 24 : -12)).toFixed(1)}" text-anchor="middle" class="ax"><tspan font-weight="700">${fmt(d.med)}</tspan> · ${d.n}</text>`; }); });
    g2 += '</svg>';
    const g1 = barChart({ title: 'Durata mediană după ora plecării (minute, zile lucrătoare)', aria: 'Grafic: durata mediană după ora plecării', groups: H.map((h) => ({ label: h.l, sub: 'n=' + h.n, values: [h.med, h.medi] })), series: [{ color: 'var(--t4)' }, { color: 'var(--t3)' }], max: 70, step: 10 });
    const tP = P['Toate'], iP = P['În Iași'], bP = P['Bârnova → Iași'];
    S.ora = H; S.perioade = P;
    const body = fig(g1, g2) + '\n' +
      legend('Drumuri', [[sw('var(--t4)'), 'toate drumurile'], [sw('var(--t3)'), 'drumuri în Iași'], [sw('var(--ink)'), 'Bârnova → Iași'], [sw('var(--u3)'), 'alte comune → Iași']]) + '\n' +
      notes([`Ora plecării contează cel mai mult: cine pleacă între 6 și 7 face median <b>${nde(H[0].med, 'minute')}</b>, între 7 și 8, <b>${fmt(H[1].med)}</b>; între 8 și 9, <b>${fmt(H[2].med)}</b>; iar între 9 și 12, doar <b>${fmt(H[3].med)}</b>. Și numai în Iași: ${nde(H.slice(0, 4).map((h) => fmt(h.medi)).join(', '), 'minute')}. Cine pleacă devreme are de obicei și drumul mai lung, dar diferența se vede și pe aceleași relații.`,
        `De la o perioadă la alta (${PER.map((p) => p[0]).join(', ')}), mediana generală: ${nde(tP.map((x) => fmt(x.med)).join(', '), 'minute')}. În Iași: ${iP.map((x) => fmt(x.med)).join(', ')}.`,
        `<b>Bârnova → Iași</b>: ${bP.map((x) => `${fmt(x.med)} (${x.n})`).join(' → ')} de minute (în paranteză, numărul de drumuri). Pe perioadele cu puține drumuri, e un semnal, nu o concluzie.`,
        `În weekend, drumul tipic durează ${nde(median(WE.map((r) => r.duration_min)), 'minute')} (${nde(WE.length, 'drumuri')}), față de ${fmt(median(W.map((r) => r.duration_min)))} în zilele lucrătoare.`]) + '\n' +
      table('Datele graficului', ['Ora plecării', 'Drumuri', 'Mediană', 'Drumuri în Iași', 'Mediană în Iași'], [...H.map((h) => [h.l, h.n, fmt(h.med), h.ni, fmt(h.medi)]),
        ...Object.keys(grp).flatMap((g) => P[g].map((x) => [`${g} · ${x.l}`, x.n, fmt(x.med), '', '']))]);
    sections.push(section('durata-timp', 'Durata în timp', 'Graficul 5', 'Cine pleacă mai devreme stă mai mult pe drum', `Cum variază durata mediană (${nde(S.durataMed, 'minute')} pe toate drumurile) după ora plecării și de la o perioadă la alta: înainte de Sărbătorile Iașului (1–7 octombrie), în timpul lor (8–15), după (16–23 octombrie) și după vacanța școlară. Doar zile lucrătoare, fără săptămâna de vacanță școlară (26–30 octombrie), analizată separat; fără ${n180} drumuri de peste trei ore.`, body));
  }

  // ---------- 6. Vacanța
  {
    const wk = R.filter((r) => r.duration_min <= 180 && r.day_type === 'weekday');
    const last = zi(D.last);
    const WKS = [['5–9 oct.', '2026-10-05', '2026-10-09'], ['12–16 oct.', '2026-10-12', '2026-10-16'], ['19–23 oct.', '2026-10-19', '2026-10-23'], ['26–30 oct. (vacanță)', '2026-10-26', '2026-10-30'], [(D.last.slice(5, 7) === '11' ? `2–${last.d} nov.` : `2 nov. – ${last.d} ${['ian.', 'feb.', 'mar.', 'apr.', 'mai', 'iun.', 'iul.', 'aug.', 'sept.', 'oct.', 'nov.', 'dec.'][+D.last.slice(5, 7) - 1]}`) + ' (după vacanță)', '2026-11-02', D.last]];
    const pk = (r) => r.departure_time >= '06:00' && r.departure_time < '09:00';
    const st = WKS.map(([l, a, b]) => { const X = wk.filter((r) => r.trip_date >= a && r.trip_date <= b); const car = X.filter((r) => r.mode === 'car' && r.occupancy != null); const bi = X.filter((r) => r.o === BARN && isZ(r.d));
      return { l, n: X.length, p: new Set(X.map((r) => r.participant_id)).size, med: median(X.map((r) => r.duration_min)), medI: median(X.filter((r) => isZ(r.o) && isZ(r.d)).map((r) => r.duration_min)), bn: bi.length, bmed: median(bi.map((r) => r.duration_min)),
        car: median(X.filter((r) => r.mode === 'car' && pk(r)).map((r) => r.duration_min)), kids: X.length ? X.filter((r) => /escort_child/.test(r.stops || '')).length / X.length : null,
        occ: car.length ? car.reduce((a, r) => a + Math.min(r.occupancy, 5), 0) / car.length : null, solo: car.length ? car.filter((r) => r.occupancy === 1).length / car.length : null, tp: X.length ? X.filter((r) => ['bus', 'tram'].includes(r.mode)).length / X.length : null }; });
    // aceiași participanți, aceeași relație
    const V = wk.filter((r) => vac(r.trip_date)), Sc = wk.filter((r) => r.trip_date >= '2026-10-05' && r.trip_date <= '2026-10-23');
    const key = (r) => r.origin_unit_id + '>' + r.destination_unit_id; const pairs = [];
    for (const p of new Set(V.map((r) => r.participant_id))) { const a = V.filter((r) => r.participant_id === p), b = Sc.filter((r) => r.participant_id === p); const ks = new Set(a.map(key)); const bb = b.filter((r) => ks.has(key(r))); const aa = a.filter((r) => bb.some((x) => key(x) === key(r)));
      if (aa.length && bb.length) pairs.push({ v: median(aa.map((r) => r.duration_min)), s: median(bb.map((r) => r.duration_min)), mode: aa[0].mode, t: aa[0].departure_time }); }
    const dif = pairs.map((x) => x.v - x.s), shorter = dif.filter((x) => x < 0);
    const MODE = { car: 'mașină', bus: 'autobuz', tram: 'tramvai', walk: 'pe jos', bike: 'bicicletă', train: 'tren', multimodal: 'combinat', taxi: 'taxi', moto: 'motocicletă' };
    const vs = st[3], before = st[2], after = st[4];
    const g1 = (() => { const max = 80, Y = (v) => 520 - (454 * v) / max; let s = `<svg class="map" viewBox="0 0 640 600" role="img" aria-label="Grafic: durata mediană pe săptămâni, cu săptămâna de vacanță școlară"><text x="16" y="28" class="axt">Durata mediană pe săptămâni (minute, zile lucrătoare)</text><rect x="400" y="56" width="104" height="464" style="fill:var(--q1)"/><text x="452" y="84" text-anchor="middle" class="sm">vacanță</text>`;
      for (let v = 0; v <= max; v += 20) s += `<line x1="60" y1="${Y(v).toFixed(1)}" x2="620" y2="${Y(v).toFixed(1)}" class="grid"/><text x="52" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end" class="ax">${v}</text>`;
      st.forEach((w, i) => { const cx = 116 + i * 112; [[w.med, 'var(--t4)'], [w.medI, 'var(--t3)'], [w.bmed, 'var(--ink)']].forEach(([v, c], j) => { if (v == null) return; const x = cx - 44 + j * 29.3; s += `<rect x="${x.toFixed(1)}" y="${Y(Math.min(v, max)).toFixed(1)}" width="26.3" height="${(520 - Y(Math.min(v, max))).toFixed(1)}" style="fill:${c}"/><text x="${(x + 13.2).toFixed(1)}" y="${(Y(Math.min(v, max)) - 5).toFixed(1)}" text-anchor="middle" class="sm">${fmt(v)}</text>`; });
        s += `<text x="${cx}" y="540" text-anchor="middle" class="ax-l">${w.l.replace(/ \(.*\)/, '')}</text><text x="${cx}" y="558" text-anchor="middle" class="sm">n=${w.n}</text>`; });
      return s + '</svg>'; })();
    const g2 = (() => { const P = [...pairs].sort((a, b) => b.s - a.s), n = P.length, X = (v) => 120 + Math.min(v, 120) * 4, h = Math.min(25.5, 500 / Math.max(n, 1));
      let s = `<svg class="map" viewBox="0 0 640 600" role="img" aria-label="Grafic: același drum al acelorași participanți, în săptămânile de școală și în vacanță"><text x="16" y="28" class="axt">Aceiași ${nde(n, 'participanți')}, același drum: școală → vacanță</text>`;
      for (const v of [0, 30, 60, 90, 120]) s += `<line x1="${X(v)}" y1="48" x2="${X(v)}" y2="564" class="grid"/><text x="${X(v)}" y="582" text-anchor="middle" class="ax">${v}${v === 120 ? ' min' : ''}</text>`;
      P.forEach((p, i) => { const y = 68.8 + i * h; s += `<text x="112" y="${(y + 4).toFixed(1)}" text-anchor="end" class="sm">${MODE[p.mode] || p.mode} · ${p.t}</text><line x1="${X(p.s)}" y1="${y.toFixed(1)}" x2="${X(p.v)}" y2="${y.toFixed(1)}" style="stroke:var(--hatch);stroke-width:2"/><circle cx="${X(p.s)}" cy="${y.toFixed(1)}" r="5" style="fill:var(--t4)"/><circle cx="${X(p.v)}" cy="${y.toFixed(1)}" r="5" style="fill:var(--t1)"/>`; });
      return s + '</svg>'; })();
    S.vacanta = st;
    const body = fig(g1, g2) + '\n' +
      legend('Serii', [[sw('var(--t4)'), 'toate drumurile · săptămână de școală (dreapta)'], [sw('var(--t3)'), 'în Iași'], [sw('var(--ink)'), 'Bârnova → Iași'], [sw('var(--t1)'), 'vacanță (dreapta)']]) + '\n' +
      notes([`Drumul tipic a durat <b>${nde(vs.med, 'minute')}</b> în vacanță, față de ${nde(rng([st[0].med, st[1].med, st[2].med]), 'minute')} în săptămânile de școală. În Iași: ${fmt(vs.medI)} față de ${rng([st[0].medI, st[1].medI, st[2].medI])}. Cu mașina, la ora de vârf: ${fmt(vs.car)} față de ${nde(rng([st[0].car, st[1].car, st[2].car]), 'minute')}.`,
        `Cea mai solidă dovadă: <b>${nde(pairs.length, 'participanți')}</b> au raportat același drum și în școală, și în vacanță. La ${shorter.length} dintre ei, drumul a fost mai scurt în vacanță, cu <b>${nde(-median(dif), 'minute')}</b> mai puțin (mediană).`,
        `S-au schimbat și drumurile: în vacanță, doar ${pct(vs.kids)} din drumuri au inclus copii lăsați la școală (față de ${pct(before.kids)} în săptămâna dinainte), mașina a fost mai goală (${fix(vs.occ, 2)} persoane, ${pct(vs.solo)} cu șoferul singur, față de ${fix(before.occ, 2)} și ${pct(before.solo)}), iar ${pct(vs.tp)} din drumuri au fost cu autobuzul sau tramvaiul, mai ales ale studenților.`,
        `Bârnova → Iași: ${nde(vs.bmed, 'minute')} în vacanță, pe doar ${vs.bn} drumuri, față de ${fmt(before.bmed)} în săptămâna dinainte. Eșantionul din vacanță e mic și diferit (mai mulți studenți), de aceea comparația pe aceiași participanți e cea mai sigură.`,
        `După vacanță (${after.l.replace(' (după vacanță)', '')}, ${nde(after.n, 'drumuri')}), duratele au urcat din nou: drumul tipic ${nde(after.med, 'minute')}, Bârnova → Iași ${nde(after.bmed, 'minute')}, iar copiii duși la școală au reapărut în ${pct(after.kids)} din drumuri.`]) + '\n' +
      table('Datele graficului', ['Săptămâna', 'Drumuri', 'Mediană (min)', 'În Iași', 'Bârnova → Iași', 'Auto la vârf', 'Cu copii la școală', 'Persoane în mașină', 'Transport public'],
        st.map((w) => [w.l, w.n, fmt(w.med), fmt(w.medI), `${fmt(w.bmed)} (${w.bn})`, fmt(w.car), pct(w.kids), fix(w.occ, 2), pct(w.tp)]));
    sections.push(section('vacanta', 'Vacanța școlară, 26–30 octombrie', 'Graficul 6', `În vacanța școlară, drumurile au fost mai scurte`, `Săptămâna 26–30 octombrie, vacanța dintre cele două module ale anului școlar (universitățile au avut cursuri), comparată cu săptămânile de școală din octombrie și cu zilele de după. Doar zile lucrătoare; ${nde(vs.n, 'drumuri')} în vacanță, de la ${nde(vs.p, 'participanți')}. În dreapta: participanții care au raportat același drum și în școală, și în vacanță.`, body));
  }

  // ---------- 7. Ocupare
  {
    const cars = R.filter((r) => r.mode === 'car' && r.occupancy != null && !isGPS(r));
    const avg = (X) => X.reduce((a, r) => a + Math.min(r.occupancy, 5), 0) / X.length;
    const com = cars.filter((r) => !isZ(r.o)), zon = cars.filter((r) => isZ(r.o) && r.o !== 'IAS-Z10');
    const c = (u) => (u.car < 10 ? 'hatch' : +u.occ.toFixed(1) <= 1.7 ? 'var(--u1)' : +u.occ.toFixed(1) <= 1.9 ? 'var(--u2)' : +u.occ.toFixed(1) <= 2.2 ? 'var(--u3)' : 'var(--u4)');
    const fz = (id) => (id === IASI_UAT ? 'var(--q0)' : c(U[id])), fi = (id) => (isZ(id) ? c(U[id]) : id === IASI_UAT ? 'var(--q0)' : 'var(--ctx)');
    const lz = coms.filter((u) => u.car >= 10).map((u) => ({ id: u.id, lines: [['num', fix(u.occ)], ['sm', `${u.n} · n=${u.car}`]] }));
    const li = zones.filter((u) => u.car >= 10).map((u) => ({ id: u.id, lines: [['lbl', shortName(u.id)], ['num', fix(u.occ)], ['sm', 'n=' + u.car, 16]] }));
    const V = Object.values(U).filter((u) => u.car >= 10).sort((a, b) => b.occ - a.occ || b.car - a.car);
    const w = (X) => X.filter((r) => r.purpose === 'work' && !/escort_child/.test(r.stops || ''));
    S.ocupare = { n: cars.length, comune: avg(com), nComune: com.length, soloComune: com.filter((r) => r.occupancy === 1).length / com.length, oras: avg(zon), bucium: U['IAS-Z10'].occ, muncaComune: avg(w(com)), muncaOras: avg(w(zon)) };
    const body = fig(mapPanel('zmi', { fill: fz, aria: 'Persoane în mașină, media pe comune', ptag: 'Zona Metropolitană', labels: lz }), mapPanel('ias', { fill: fi, aria: 'Persoane în mașină, media pe zonele Iașului', ptag: 'Municipiul Iași, mărit', labels: li })) + '\n' +
      legend('Persoane în mașină (medie)', [[sw('var(--u1)'), '1,7 sau mai puțin'], [sw('var(--u2)'), '1,8–1,9'], [sw('var(--u3)'), '2,0–2,2'], [sw('var(--u4)'), '2,3 sau mai mult'], [swHatch, 'sub 10 drumuri cu mașina']]) + '\n' +
      notes([`Din comune, o mașină duce în medie <b>${fix(S.ocupare.comune)} persoane</b> (${nde(com.length, 'drumuri')}), iar doar ${pct(S.ocupare.soloComune)} au șoferul singur. Din zonele Iașului, fără Bucium: <b>${fix(S.ocupare.oras)}</b>.`,
        `Cele mai pline: ${V.slice(0, 4).map((u) => `${comName(u.id)} (${fix(u.occ)})`).join(', ')}. Cele mai goale: ${V.slice(-3).reverse().map((u) => `${comName(u.id)} (${fix(u.occ)})`).join(', ')}.`,
        `Bucium, deși e în oraș, seamănă cu comunele (${fix(U['IAS-Z10'].occ)}). Diferența vine mai ales din drumurile cu copiii duși la școală și din cele spre școală sau facultate; la drumul la muncă fără copii, diferența dintre comune și oraș e mică (${fix(S.ocupare.muncaComune)} față de ${fix(S.ocupare.muncaOras)}).`]) + '\n' +
      table('Datele hărții', ['Unitate de plecare', 'Drumuri cu mașina', 'Participanți', 'Persoane (medie)', 'Șofer singur', 'Cu copii lăsați pe drum'], V.map((u) => [comName(u.id), u.car, u.carP, fix(u.occ), pct(u.solo), u.kids]));
    sections.push(section('ocupare', 'Persoane în mașină', 'Harta 7', 'Din comune și de la marginea orașului, mașina vine mai plină', `Media persoanelor din mașină, inclusiv șoferul, în drumurile cu mașina care pornesc din fiecare unitate, spre orice destinație. Doar unitățile cu cel puțin 10 drumuri cu mașina; ${nde(cars.length, 'drumuri')}, fără jurnalul GPS.`, body));
  }

  // ---------- 8. Dotări
  {
    const DT = ST.dotari, byN = Object.fromEntries(zones.map((u) => [u.n, u]));
    const Z = Object.entries(DT).map(([n, d]) => ({ u: byN[n], ...d })).filter((x) => x.u);
    const tot = Object.fromEntries(Z.map((x) => [x.u.id, x.total]));
    const c = (id) => (!isZ(id) ? (id === IASI_UAT ? 'var(--q0)' : 'var(--ctx)') : tot[id] < 10 ? 'var(--f1)' : tot[id] < 20 ? 'var(--f2)' : tot[id] < 40 ? 'var(--f3)' : 'var(--f4)');
    const maxD = Math.max(...zones.map((u) => u.d));
    const circ = zones.map((u) => { const a = anchor('ias', u.id); return `<circle cx="${a[0]}" cy="${a[1]}" r="${((40 * Math.sqrt(u.d)) / Math.sqrt(maxD)).toFixed(1)}" class="dot-d hollow" data-u="${u.id}"/>`; }).join('');
    const li = zones.map((u) => ({ id: u.id, at: (() => { const a = anchor('ias', u.id); return [a[0], a[1] - 6]; })(), lines: [['lbl', shortName(u.id)]] }));
    const rD = spearman(Z.map((x) => x.total), Z.map((x) => x.u.d)), rO = spearman(Z.map((x) => x.total), Z.map((x) => x.u.o));
    const sc = (() => { const mx = Math.ceil(Math.max(...Z.map((x) => x.total)) / 10) * 10, my = Math.ceil(maxD / 100) * 100, X = (v) => 80 + (510 * v) / mx, Y = (v) => 530 - (460 * v) / my;
      let s = `<svg class="map" viewBox="0 0 640 600" role="img" aria-label="Grafic: dotări publice și sosiri pe zonele Iașului"><text x="16" y="28" class="axt">Dotări publice (orizontal) și sosiri (vertical), pe zone</text>`;
      for (let v = 0; v <= mx; v += 10) s += `<line x1="${X(v)}" y1="70" x2="${X(v)}" y2="530" class="grid"/><text x="${X(v)}" y="550" text-anchor="middle" class="ax">${v}</text>`;
      for (let v = 0; v <= my; v += 100) s += `<line x1="80" y1="${Y(v)}" x2="590" y2="${Y(v)}" class="grid"/><text x="72" y="${Y(v) + 4}" text-anchor="end" class="ax">${v}</text>`;
      s += `<line x1="80" y1="530" x2="590" y2="530" class="axis"/><text x="335" y="580" text-anchor="middle" class="axt">dotări publice</text>`;
      for (const x of Z) s += `<circle cx="${X(x.total).toFixed(1)}" cy="${Y(x.u.d).toFixed(1)}" r="7" class="pt${x.u.d >= 200 ? ' pt-hl' : ''}" data-u="${x.u.id}"/>` + (x.u.d >= 40 || x.total >= 40 ? `<text x="${(X(x.total) + 10).toFixed(1)}" y="${(Y(x.u.d) - 8).toFixed(1)}" class="lbl halo">${esc(shortName(x.u.id))}</text>` : '');
      return s + '</svg>'; })();
    const av = Z.find((x) => x.u.id === 'IAS-Z02'), mv = Z.find((x) => x.u.id === 'IAS-Z03');
    S.dotari = { rD, rO };
    const body = fig(mapPanel('ias', { fill: c, aria: 'Dotări publice pe zonele Iașului și sosirile din studiu', ptag: 'Municipiul Iași · dotări și sosiri', extra: circ, labels: li }), sc) + '\n' +
      legend('Dotări publice pe zonă', [[sw('var(--f1)'), 'sub 10 dotări'], [sw('var(--f2)'), '10–19'], [sw('var(--f3)'), '20–39'], [sw('var(--f4)'), '40 sau mai multe'], ['<span class="sw-dot dot-d"></span>', 'sosiri']]) + '\n' +
      notes([`Legătura dintre dotări și sosiri e <b>${rD >= 0.7 ? 'puternică' : rD >= 0.4 ? 'moderată' : 'slabă'}</b> (Spearman ${fix(rD, 2)}); între dotări și plecări e <b>${rO >= 0.7 ? 'puternică' : rO >= 0.4 ? 'moderată' : 'slabă'}</b> (${fix(rO, 2)}). Drumurile merg spre dotări, dar pornesc din zonele în care locuiesc participanții.`,
        `<b>Aviației</b> are doar ${av.total} dotări și ${av.u.d} sosiri. <b>Moara de Vânt</b> are ${mv.total} dotări (mai ales școli) și ${mv.u.o} plecări de acolo: lipsa datelor ține de promovare, nu de dotări.`,
        'Cartierele mari de locuințe (Alexandru cel Bun, Tătărași, Nicolina, Păcurari) au multe dotări de proximitate, dar puține sosiri: drumurile scurte de cartier sunt raportate rar.']) + '\n' +
      table('Datele hărții', ['Zonă', 'Școli', 'Univ.', 'Sănătate', 'Admin.', 'Comerț', 'Total', 'Sosiri'], Z.sort((a, b) => b.total - a.total).map((x) => [x.u.n, x.scoli, x.univ, x.sanatate, x.admin, x.comert, x.total, x.u.d]), '<p class="fine">Dotări: OpenStreetMap, clasificate pe tipuri (extras octombrie 2026).</p>');
    sections.push(section('dotari', 'Dotări publice și sosiri', 'Harta 8', 'Drumurile merg spre dotări, dar pleacă de unde locuim', 'Dotări din OpenStreetMap pe fiecare zonă a Iașului: școli și grădinițe, universități, spitale și clinici, instituții publice, supermarketuri, mall-uri și piețe. Cercurile arată sosirile din studiu. Numărăm obiecte, nu mărimea lor: o universitate contează cât o grădiniță.', body));
  }

  // ---------- 9. Transport public
  {
    const c = (u) => (u.o < 10 ? 'hatch' : u.tpShare < 0.1 ? 'var(--p1)' : u.tpShare < 0.2 ? 'var(--p2)' : u.tpShare < 0.35 ? 'var(--p3)' : 'var(--p4)');
    const fz = (id) => (id === IASI_UAT ? 'var(--q0)' : c(U[id])), fi = (id) => (isZ(id) ? c(U[id]) : id === IASI_UAT ? 'var(--q0)' : 'var(--ctx)');
    const lz = coms.filter((u) => u.o >= 10).map((u) => ({ id: u.id, lines: [['num', pct(u.tpShare)], ['sm', `${u.n} · n=${u.o}`]] }));
    const li = zones.filter((u) => u.o >= 10).map((u) => ({ id: u.id, lines: [['lbl', shortName(u.id)], ['num', pct(u.tpShare)]] }));
    const AC = ST.tp_acoperire, V = Object.values(U).filter((u) => u.o >= 10).sort((a, b) => b.tpShare - a.tpShare);
    const withC = V.filter((u) => AC[u.n] && AC[u.n].tram400 != null);
    const tram = withC.filter((u) => AC[u.n].tram400 > 50), rest = withC.filter((u) => !(AC[u.n].tram400 > 50));
    const sh = (X) => { const a = X.reduce((s, u) => s + u.tp, 0), b = X.reduce((s, u) => s + u.o, 0); return [a, b, a / b]; };
    const [ta, tb, ts] = sh(tram), [ra, rb, rs] = sh(rest);
    const rT = spearman(withC.map((u) => AC[u.n].tram400), withC.map((u) => u.tpShare)), rS = spearman(withC.map((u) => AC[u.n].statii300), withC.map((u) => u.tpShare));
    S.tp = { tram: ts, rest: rs, rT, rS };
    const body = fig(mapPanel('zmi', { fill: fz, aria: 'Rețeaua metropolitană de transport public și ponderea drumurilor cu transportul public, pe comune', ptag: 'Zona Metropolitană', extra: L.GEOM.tp_overlay.zmi, labels: lz }),
      mapPanel('ias', { fill: fi, aria: 'Rețeaua urbană de transport public și ponderea drumurilor cu transportul public, pe zonele Iașului', ptag: 'Municipiul Iași, mărit', extra: L.GEOM.tp_overlay.ias, labels: li })) + '\n' +
      legend('Drumuri cu transportul public', [[sw('var(--p1)'), 'sub 10%'], [sw('var(--p2)'), '10–19%'], [sw('var(--p3)'), '20–34%'], [sw('var(--p4)'), '35% sau mai mult'], [swHatch, 'sub 10 plecări'], ['<span class="sw-ln ln-tram"></span>', 'tramvai'], ['<span class="sw-ln ln-metro"></span>', 'trasee metropolitane'], ['<span class="sw-mk mk-gara"></span>', 'gară'], ['<span class="sw-mk mk-tm"></span>', 'stație tren metropolitan propusă']]) + '\n' +
      notes([`Din zonele cu tramvai la cel mult 400 m pe peste jumătate din suprafață, <b>${pct(ts, 1)}</b> din drumuri se fac cu transportul public (${ta} din ${tb}); din restul, doar <b>${pct(rs, 1)}</b> (${ra} din ${rb}).`,
        `Legătura cu ponderea transportului public, pe ${nde(withC.length, 'unități')} (Spearman): tramvai <b>${fix(rT, 2)}</b>, stații de autobuz la 300 m <b>${fix(rS, 2)}</b>.`,
        `Stațiile singure nu ajung: Bucium și comuna Bârnova au câte 25 de stații, dar doar ${pct(U['IAS-Z10'].tpShare, 1)}, respectiv ${pct(U[BARN].tpShare, 1)} din drumuri sunt cu transportul public. Coridorul cel mai lent din studiu este și cel fără tramvai.`]) + '\n' +
      table('Datele hărții', ['Unitate de plecare', 'Plecări', 'Cu TP', '% TP', 'Tramvai ≤400 m', 'Stații ≤300 m'], V.map((u) => [comName(u.id), u.o, u.tp, pct(u.tpShare, 1), AC[u.n] ? fmt(AC[u.n].tram400) + '%' : '–', AC[u.n] ? fmt(AC[u.n].statii300) + '%' : '–']));
    sections.push(section('transport-public', 'Rețeaua de transport public', 'Harta 9', 'Unde e tramvai, oamenii folosesc transportul public', 'Culoarea arată ce parte din drumurile care pornesc din unitate se fac cu autobuzul, tramvaiul sau trenul; doar unitățile cu cel puțin 10 plecări. Peste ea: tramvaiul existent și extinderile propuse (punctat), traseele de autobuz urban, stațiile de autobuz urbane și metropolitane, traseele metropolitane TP 101–902, căile ferate, gările și stațiile propuse pentru trenul metropolitan.', body));
  }
  sections.push(fs.readFileSync(path.join(STATIC, 'benzi-dedicate.html'), 'utf8'));

  // ---------- 11. TP după domiciliu
  {
    const P = {};
    for (const r of R) { const p = P[r.participant_id] || (P[r.participant_id] = { trips: [], home: {} }); p.trips.push(r); const h = r.purpose === 'home' ? r.d : r.o; if (h && U[h]) p.home[h] = (p.home[h] || 0) + (r.purpose === 'home' ? 3 : 1); }
    const PT = new Set(TPM), H = {};
    for (const [id, p] of Object.entries(P)) { if (id.startsWith('import-')) continue; const hh = Object.entries(p.home).sort((a, b) => b[1] - a[1])[0]; if (!hh) continue; const h = hh[0];
      const x = H[h] || (H[h] = { n: 0, pt: 0, trips: 0, ptTrips: 0 }); x.n++; if (p.trips.some((t) => PT.has(t.mode) || t.mode === 'multimodal')) x.pt++; x.trips += p.trips.length; x.ptTrips += p.trips.filter((t) => PT.has(t.mode)).length; }
    const grp = (k) => (isZ(k) ? (k === 'IAS-Z10' ? 'Bucium' : 'Cartierele Iașului') : 'Comunele ZMI');
    const G = {}; for (const [k, x] of Object.entries(H)) { const g = G[grp(k)] || (G[grp(k)] = { n: 0, pt: 0, trips: 0, ptTrips: 0 }); for (const f in g) g[f] += x[f]; }
    const col = { 'Cartierele Iașului': 'var(--p4)', 'Bucium': 'var(--p2)', 'Comunele ZMI': 'var(--metro)' };
    const nPart = Object.values(G).reduce((a, g) => a + g.n, 0);
    const g1 = (() => { let s = `<svg class="map" viewBox="0 0 640 600" role="img" aria-label="Grafic: ce parte din participanți au folosit transportul public, după locul de domiciliu"><text x="16" y="28" class="axt">Participanți care au folosit transportul public</text>`;
      ['Cartierele Iașului', 'Bucium', 'Comunele ZMI'].forEach((g, i) => { const x = G[g], y = 90 + i * 160, w = (560 * (x.pt / x.n)) / 0.6;
        s += `<text x="24" y="${y}" class="ax-l"><tspan font-weight="700">${g}</tspan></text><text x="24" y="${y + 20}" class="ax">${nde(x.n, 'participanți')} · ${x.ptTrips} din ${nde(x.trips, 'drumuri')} cu autobuzul, tramvaiul sau trenul</text><rect x="24" y="${y + 34}" width="560" height="44" class="bar-bg"/><rect x="24" y="${y + 34}" width="${Math.min(560, w).toFixed(1)}" height="44" style="fill:${col[g]}"/><text x="${(34 + Math.min(560, w)).toFixed(1)}" y="${y + 64}" class="num">${pct(x.pt / x.n)}</text>`; });
      [0, 20, 40, 60].forEach((v) => { s += `<text x="${24 + (560 * v) / 60}" y="560" text-anchor="middle" class="ax">${v}%</text>`; }); return s + '</svg>'; })();
    const rowsU = Object.entries(H).filter(([, x]) => x.n >= 10).sort((a, b) => b[1].pt / b[1].n - a[1].pt / a[1].n || b[1].n - a[1].n);
    const g2 = hbarChart({ title: 'Pe cartier sau comună (cel puțin 10 participanți)', aria: 'Grafic: ce parte din participanți au folosit transportul public, pe cartiere și comune', max: 0.8 * 100, ticks: [0, 25, 50, 75],
      rows: rowsU.map(([k, x]) => ({ id: k, label: isZ(k) ? shortName(k) : uname(k) + ' (comună)', v: (100 * x.pt) / x.n, color: col[grp(k)], text: `${pct(x.pt / x.n)} · ${x.n}` })) });
    const gz = G['Cartierele Iașului'], gb = G['Bucium'], gc = G['Comunele ZMI'];
    S.tpDomiciliu = { oras: gz.pt / gz.n, comune: gc.pt / gc.n, bucium: gb.pt / gb.n, nOras: gz.n, ptOras: gz.pt, nComune: gc.n, ptComune: gc.pt };
    const top = rowsU.slice(0, 4).map(([k, x]) => `${comName(k)} (${pct(x.pt / x.n)})`), bot = rowsU.slice(-4).reverse().map(([k, x]) => `${comName(k)} (${pct(x.pt / x.n)})`);
    const body = fig(g1, g2) + '\n' + legend('Locul de domiciliu', [[sw('var(--p4)'), 'Cartierele Iașului'], [sw('var(--p2)'), 'Bucium'], [sw('var(--metro)'), 'Comunele ZMI']]) + '\n' +
      notes([`Din cartierele Iașului (fără Bucium), <b>${pct(gz.pt / gz.n)}</b> din participanți au folosit transportul public (${gz.pt} din ${gz.n}). Din comune, doar <b>${pct(gc.pt / gc.n)}</b> (${gc.pt} din ${gc.n}), iar din Bucium <b>${pct(gb.pt / gb.n)}</b>.`,
        `Cei mai mulți utilizatori: ${top.join(', ')}, adică zonele de pe linia de tramvai și cu mulți studenți. Cei mai puțini: ${bot.join(', ')}.`,
        'Eșantionul e voluntar și majoritatea participanților au raportat un singur drum, deci „a folosit transportul public” înseamnă „în drumul raportat”. Studenții, mulți în Studențesc, Tătărași și Copou, ridică ponderea în oraș.']) + '\n' +
      table('Datele graficului', ['Domiciliu', 'Grup', 'Participanți', 'Au folosit TP', '% participanți', 'Drumuri cu TP', '% drumuri'], rowsU.map(([k, x]) => [uname(k), grp(k), x.n, x.pt, pct(x.pt / x.n, 1), x.ptTrips, pct(x.ptTrips / x.trips, 1)]));
    sections.push(section('tp-domiciliu', 'Transportul public după domiciliu', 'Graficul 11', `Din cartierele Iașului, ${pct(gz.pt / gz.n)} au mers cu transportul public; din comune, ${pct(gc.pt / gc.n)}`, `Ce parte din participanți au raportat cel puțin un drum cu autobuzul, tramvaiul, trenul sau combinat, după locul în care locuiesc. Domiciliul e dedus din drumuri: destinația drumurilor spre casă sau, dacă nu există, locul de plecare. ${nde(nPart, 'participanți')}, fără jurnalul GPS.`, body));
  }

  // ---------- 12. Participare
  {
    const POP = ST.populatie, totPop = Object.values(POP).reduce((a, b) => a + b, 0);
    const iasiO = zones.reduce((a, u) => a + u.o, 0);
    const rows = Object.entries(POP).map(([n, pop]) => { const u = n === 'Municipiul Iași' ? null : coms.find((x) => x.n === n); const o = u ? u.o : iasiO; const tgt = Math.max(10, Math.round((2000 * pop) / totPop)); return { n, id: u ? u.id : IASI_UAT, pop, o, rate: (1000 * o) / pop, tgt, miss: Math.max(0, tgt - o) }; });
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    const c = (r) => (r.o === 0 ? 'var(--q0)' : r.rate < 0.5 ? 'var(--t4)' : r.rate < 1 ? 'var(--t3)' : r.rate < 3 ? 'var(--t2)' : 'var(--t1)');
    const fz = (id) => (isZ(id) ? c(byId[IASI_UAT]) : byId[id] ? c(byId[id]) : 'var(--q0)');
    const lz = rows.filter((r) => r.id !== IASI_UAT).map((r) => ({ id: r.id, lines: [['num', fix(r.rate)]] }));
    const tcol = (f) => (f < 0.25 ? 'var(--t4)' : f < 0.5 ? 'var(--t3)' : f < 1 ? 'var(--t2)' : 'var(--t1)');
    const RR = [...rows].sort((a, b) => b.pop - a.pop);
    const g2 = hbarChart({ title: 'Cât din ținta proporțională s-a strâns', aria: 'Grafic: plecări față de ținta proporțională, pe unități', max: 100, ticks: [0, 25, 50, 75, 100],
      rows: RR.filter((r) => r.pop >= 2500).map((r) => ({ id: r.id, label: r.n === 'Municipiul Iași' ? 'Iași' : r.n, v: Math.min(100, (100 * r.o) / r.tgt), color: tcol(r.o / r.tgt), text: `${r.o} / ${r.tgt}` })) });
    const big = ['Miroslava', 'Ciurea', 'Valea Lupului', 'Holboca', 'Tomești'].map((n) => rows.find((r) => r.n === n));
    const barn = rows.find((r) => r.n === 'Bârnova'), second = [...rows].filter((r) => r.n !== 'Bârnova').sort((a, b) => b.rate - a.rate)[0];
    S.participare = { lipsa: rows.reduce((a, r) => a + r.miss, 0), lipsaIasi: byId[IASI_UAT].miss, zero: rows.filter((r) => r.o === 0).length };
    const body = fig(mapPanel('zmi', { fill: fz, aria: 'Plecări din studiu la 1.000 de locuitori', ptag: 'Plecări la 1.000 de locuitori', labels: [...lz, { id: 'IAS-Z15', lines: [['lbl', 'Iași ' + fix(byId[IASI_UAT].rate)]] }] }), g2) + '\n' +
      legend('Plecări la 1.000 de locuitori', [[sw('var(--q0)'), 'nicio plecare'], [sw('var(--t4)'), 'sub 0,5'], [sw('var(--t3)'), '0,5–0,99'], [sw('var(--t2)'), '1–2,99'], [sw('var(--t1)'), '3 sau mai mult']]) + '\n' +
      notes([`<b>Bârnova</b> are ${fmt(barn.rate)} plecări la 1.000 de locuitori, de ${fmt(barn.rate / second.rate, 0)} ori mai mult decât următoarea unitate: acolo a pornit promovarea. Ținta ei proporțională (${barn.tgt}) e deja depășită.`,
        `În comunele mari din jurul orașului (${big.map((r) => r.n).join(', ')}), împreună ${mii(big.reduce((a, r) => a + r.pop, 0) / 1000)} de mii de locuitori, mai lipsesc ${nde(big.reduce((a, r) => a + r.miss, 0), 'deplasări')} până la ținta proporțională.`,
        `${S.participare.zero} comune nu au încă nicio plecare. Până la ținta proporțională lipsesc în total circa ${nde(S.participare.lipsa, 'deplasări')}, ${S.participare.lipsaIasi ? `din care ${S.participare.lipsaIasi} în municipiul Iași` : 'toate în comune: municipiul Iași și-a atins ținta'}.`]) + '\n' +
      table('Datele hărții', ['Unitate', 'Locuitori 2021', 'Plecări', 'La 1.000 loc.', 'Țintă', 'Lipsesc'], RR.map((r) => [r.n, mii(r.pop), r.o, fix(r.rate, 2), r.tgt, r.miss]));
    sections.push(section('participare', 'Participare și țintă', 'Harta 12', 'Cine a participat, față de câți locuitori are fiecare unitate', 'Plecări din studiu la 1.000 de locuitori (recensământul 2021) și cât s-a strâns din ținta de 2.000 de deplasări, împărțită proporțional cu populația (cel puțin 10 pe comună). Municipiul Iași apare ca un întreg: nu avem populația pe cele 17 zone. În grafic, culoarea arată cât din țintă s-a strâns: roșu sub 25%, portocaliu 25–49%, verde deschis 50–99%, verde închis ținta atinsă.', body));
  }

  // ---------- 13. Moduri
  {
    const M = [['Autoturism', (r) => r.mode === 'car'], ['Transport public', (r) => TPM13.includes(r.mode)], ['Pe jos', (r) => r.mode === 'walk'], ['Bicicletă / trotinetă', (r) => r.mode === 'bike'], ['Tren', (r) => r.mode === 'train'], ['Altele', (r) => ['moto', 'multimodal'].includes(r.mode)]];
    const RG = [['Drumuri în Iași', (r) => isZ(r.o) && isZ(r.d)], ['Bârnova → Iași', (r) => r.o === BARN && isZ(r.d)], ['Alte comune → Iași', (r) => !isZ(r.o) && r.o !== BARN && isZ(r.d)]];
    const T = M.map(([l, f]) => { const X = R.filter(f); return { l, n: X.length, share: X.length / D.n, med: median(X.map((r) => r.duration_min)), g: RG.map(([, g]) => { const Y = X.filter(g); return { n: Y.length, med: median(Y.map((r) => r.duration_min)) }; }) }; });
    S.moduri = T.map((t) => ({ l: t.l, n: t.n, share: t.share, med: t.med, g: t.g }));
    const g1 = hbarChart({ title: 'Cota modală · deplasări raportate', aria: 'Grafic: cota modală a deplasărilor', max: 80, ticks: [0, 20, 40, 60, 80], rows: T.map((t) => ({ label: t.l, v: 100 * t.share, color: 'var(--u4)', text: `${pct(t.share, 1)} · ${t.n} · ${fmt(t.med)} min` })) });
    const groups = RG.map(([l], j) => ({ label: l, values: T.slice(0, 4).map((t) => (t.g[j].n >= 5 ? t.g[j].med : null)) }));
    const g2 = barChart({ title: 'Durata mediană pe mod și relație (minute)', aria: 'Grafic: durata mediană pe mod, pe aceleași tipuri de relații', groups, series: [{ color: 'var(--u4)' }, { color: 'var(--p3)' }, { color: 'var(--f3)' }, { color: 'var(--t3)' }], max: 100, step: 20 });
    const car = T[0], tp = T[1];
    const body = fig(g1, g2) + '\n' + legend('Moduri (dreapta)', [[sw('var(--u4)'), 'autoturism'], [sw('var(--p3)'), 'transport public'], [sw('var(--f3)'), 'pe jos'], [sw('var(--t3)'), 'bicicletă / trotinetă']]) + '\n' +
      notes([`În interiorul Iașului, un drum cu mașina durează median <b>${nde(car.g[0].med, 'minute')}</b> (${nde(car.g[0].n, 'drumuri')}), iar unul cu transportul public <b>${nde(tp.g[0].med, 'minute')}</b> (${tp.g[0].n}): diferența e de ${nde(tp.g[0].med - car.g[0].med, 'minute')}.`,
        `Din comuna Bârnova spre Iași: mașina ${fmt(car.g[1].med)} min (${car.g[1].n}), transportul public ${fmt(tp.g[1].med)} min (${tp.g[1].n}). Din celelalte comune: ${fmt(car.g[2].med)}, respectiv ${fmt(tp.g[2].med)} min.`,
        `Drumurile pe jos și cu bicicleta sunt de obicei mai scurte, deci duratele lor nu se compară direct cu ale mașinii; bicicleta are doar ${nde(T[3].n, 'drumuri')}. Taxiul e inclus la transport public. Cota modală descrie cine a răspuns, nu populația: șoferii sunt supra-reprezentați.`]) + '\n' +
      table('Datele graficului', ['Mod', 'Deplasări', 'Cota modală', 'Durata mediană', ...RG.map(([l]) => `${l} (mediană, n)`)], T.map((t) => [t.l, t.n, pct(t.share, 1), fmt(t.med) + ' min', ...t.g.map((g) => (g.n ? `${fmt(g.med)} min (${g.n})` : '–'))]));
    sections.push(section('moduri', 'Cota modală și durata', 'Graficul 13', 'Cât durează drumul, după modul de transport', 'Stânga: ce pondere are fiecare mod în deplasările raportate și durata lui mediană. Dreapta: durata mediană pe mod, comparată pe aceleași tipuri de relații (drumuri în interiorul Iașului, din comuna Bârnova spre Iași, din celelalte comune spre Iași). Grupurile cu sub 5 drumuri nu sunt afișate.', body));
  }
  // ---------- Scopul drumului
  {
    const P = [['work', 'La muncă'], ['education', 'La școală sau facultate'], ['home', 'Spre casă'], ['leisure', 'Timp liber'], ['shopping', 'Cumpărături'], ['escort', 'Însoțire'], ['medical', 'Sănătate'], ['other', 'Altele']];
    const tpm = (r) => ['bus', 'tram', 'train', 'multimodal'].includes(r.mode);
    const T = P.map(([k, l]) => { const X = R.filter((r) => r.purpose === k); return { k, l, n: X.length, share: X.length / D.n, med: median(X.map((r) => r.duration_min)), car: X.filter((r) => r.mode === 'car').length / X.length, tp: X.filter(tpm).length / X.length, act: X.filter((r) => ['walk', 'bike'].includes(r.mode)).length / X.length, km: median(X.map((r) => r.distance_km)) }; });
    const dest = (k) => { const c = {}; R.filter((r) => r.purpose === k && isZ(r.d)).forEach((r) => { c[r.d] = (c[r.d] || 0) + 1; }); return c; };
    const dw = dest('work'), de_ = dest('education'), mx = Math.max(...Object.values(dw), ...Object.values(de_));
    const pan = (c, cls, aria, ptag) => mapPanel('ias', { fill: (id) => (isZ(id) ? 'var(--land)' : 'var(--ctx)'), aria, ptag,
      extra: Object.entries(c).sort((a, b) => b[1] - a[1]).map(([id, n]) => { const a = anchor('ias', id); return `<circle cx="${a[0]}" cy="${a[1]}" r="${((46 * Math.sqrt(n)) / Math.sqrt(mx)).toFixed(1)}" class="${cls}" data-u="${id}"/>`; }).join(''),
      labels: Object.entries(c).filter(([, n]) => n >= 15).map(([id, n]) => ({ id, lines: [['lbl', shortName(id)], ['num', String(n)]] })) });
    const top = (c, k) => Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, k);
    const sw_ = Object.values(dw).reduce((a, b) => a + b, 0), se = Object.values(de_).reduce((a, b) => a + b, 0);
    const w = T[0], e = T[1];
    S.scop = T.map((t) => ({ l: t.l, n: t.n, share: t.share, med: t.med, car: t.car, tp: t.tp }));
    const body = fig(pan(dw, 'dot-o', 'Destinațiile drumurilor la muncă, pe zonele Iașului', 'La muncă · sosiri'), pan(de_, 'dot-d', 'Destinațiile drumurilor la școală sau facultate, pe zonele Iașului', 'La școală sau facultate · sosiri')) + '\n' +
      legend('Cercuri proporționale, aceeași scară', [['<span class="sw-dot dot-o"></span>', 'sosiri la muncă'], ['<span class="sw-dot dot-d"></span>', 'sosiri la școală sau facultate']]) + '\n' +
      notes([`<b>${pct(w.share)}</b> din drumuri sunt spre muncă și <b>${pct(e.share)}</b> spre școală sau facultate: împreună, ${pct(w.share + e.share)} din tot ce s-a raportat. Drumurile spre casă (${pct(T[2].share)}) sunt puține, pentru că cei mai mulți participanți raportează doar dusul.`,
        `Munca e răspândită în oraș: primele trei zone (${top(dw, 3).map(([id, n]) => `${uname(id)} ${n}`).join(', ')}) adună ${pct(top(dw, 3).reduce((a, x) => a + x[1], 0) / sw_)} din sosiri. Școala și facultatea sunt concentrate: <b>${uname(top(de_, 1)[0][0])}</b> singur primește ${pct(top(de_, 1)[0][1] / se)} (${top(de_, 1)[0][1]} din ${se}).`,
        `La muncă se merge mai ales cu mașina (<b>${pct(w.car)}</b>; transport public ${pct(w.tp)}). La școală sau facultate, mașina are ${pct(e.car)}, iar transportul public <b>${pct(e.tp)}</b>. Drumul la școală e și cel mai lung: ${nde(e.med, 'minute')}, față de ${fmt(w.med)} la muncă.`,
        `Cumpărăturile și timpul liber sunt drumuri scurte (${fmt(T[4].med)}, respectiv ${nde(T[3].med, 'minute')}) și se fac rar cu transportul public (${pct(T[4].tp)}, ${pct(T[3].tp)}). Sunt puține în eșantion: studiul surprinde mai ales naveta de dimineață.`]) + '\n' +
      table('Datele hărții', ['Scop', 'Drumuri', 'Pondere', 'Durata mediană', 'Distanța mediană', 'Cu mașina', 'Transport public', 'Pe jos sau bicicletă'], T.filter((t) => t.n).map((t) => [t.l, t.n, pct(t.share, 1), fmt(t.med) + ' min', fix(t.km) + ' km', pct(t.car), pct(t.tp), pct(t.act)]), '<p class="fine">Distanța e măsurată în linie dreaptă între punctul de plecare și cel de sosire.</p>');
    sections.push(section('scop', 'Scopul drumului', 'Harta', 'Munca e răspândită în oraș, școala se adună în Copou', 'Unde ajung drumurile la muncă (stânga) și cele la școală sau facultate (dreapta), pe zonele Iașului. Aria cercului e proporțională cu numărul de sosiri, la aceeași scară în ambele hărți.', body));
  }

  // ---------- Viteza pe tot drumul
  {
    const ok = (r) => r.distance_km != null && r.distance_km >= 0.3 && r.duration_min > 0 && r.duration_min <= 180;
    const spd = (r) => r.distance_km / (r.duration_min / 60);
    const C = R.filter((r) => r.mode === 'car' && ok(r) && !isGPS(r));
    const byO = {}; C.forEach((r) => { (byO[r.o] = byO[r.o] || []).push(spd(r)); });
    const V = Object.entries(byO).filter(([id, a]) => U[id] && a.length >= 10).map(([id, a]) => ({ id, n: a.length, v: median(a), km: median(C.filter((r) => r.o === id).map((r) => r.distance_km)) })).sort((a, b) => a.v - b.v);
    const vv = Object.fromEntries(V.map((x) => [x.id, x]));
    const c = (id) => (!vv[id] ? 'hatch' : vv[id].v < 7 ? 'var(--t4)' : vv[id].v < 9 ? 'var(--t3)' : vv[id].v < 12 ? 'var(--t2)' : 'var(--t1)');
    const fz = (id) => (id === IASI_UAT ? 'var(--q0)' : c(id)), fi = (id) => (isZ(id) ? c(id) : id === IASI_UAT ? 'var(--q0)' : 'var(--ctx)');
    const lz = V.filter((x) => !isZ(x.id)).map((x) => ({ id: x.id, lines: [['num', fix(x.v)], ['sm', `${uname(x.id)} · n=${x.n}`]] }));
    const li = V.filter((x) => isZ(x.id)).map((x) => ({ id: x.id, lines: [['lbl', shortName(x.id)], ['num', fix(x.v)], ['sm', 'n=' + x.n, 16]] }));
    const MODES = [['Bicicletă / trotinetă', ['bike'], 'var(--t3)'], ['Autoturism', ['car'], 'var(--u4)'], ['Autobuz', ['bus'], 'var(--p3)'], ['Tramvai', ['tram'], 'var(--tram)'], ['Pe jos', ['walk'], 'var(--f3)']];
    const M = MODES.map(([l, m, col]) => { const X = R.filter((r) => m.includes(r.mode) && ok(r)); return { l, col, n: X.length, v: median(X.map(spd)), km: median(X.map((r) => r.distance_km)), min: median(X.map((r) => r.duration_min)) }; });
    const HB = [['06–07', 360, 420], ['07–08', 420, 480], ['08–09', 480, 540], ['09–12', 540, 720], ['12–15', 720, 900], ['15–18', 900, 1080], ['18–22', 1080, 1320]];
    const CW = C.filter((r) => r.day_type === 'weekday' && !vac(r.trip_date));
    const Hh = HB.map(([l, a, z]) => { const X = CW.filter((r) => mm(r.departure_time) >= a && mm(r.departure_time) < z); return { l, n: X.length, v: median(X.map(spd)) }; });
    const g1 = hbarChart({ title: 'Viteza mediană pe tot drumul, pe mod (km/h, în linie dreaptă)', aria: 'Grafic: viteza mediană pe tot drumul, pe mod de transport', max: 14, ticks: [0, 3, 6, 9, 12], unit: '', rows: M.map((m) => ({ label: m.l, v: m.v, color: m.col, text: `${fix(m.v)} km/h · n=${m.n}` })) });
    const g2 = barChart({ title: 'Viteza cu mașina după ora plecării (km/h, zile lucrătoare)', aria: 'Grafic: viteza mediană cu mașina după ora plecării', groups: Hh.map((h) => ({ label: h.l, sub: 'n=' + h.n, values: [h.n >= 5 ? +h.v.toFixed(1) : null] })), series: [{ color: 'var(--u4)' }], max: 16, step: 4 });
    const car = M[1], bike = M[0], all = median(C.map(spd)), slow = V.slice(0, 3), fast = V.slice(-3).reverse();
    S.viteza = { auto: car.v, bicicleta: bike.v, autobuz: M[2].v, tramvai: M[3].v, peJos: M[4].v, ore: Hh };
    const body = fig(mapPanel('zmi', { fill: fz, aria: 'Viteza mediană cu mașina, pe tot drumul, după comuna de plecare', ptag: 'Zona Metropolitană · cu mașina', labels: lz }), mapPanel('ias', { fill: fi, aria: 'Viteza mediană cu mașina, pe tot drumul, după zona de plecare', ptag: 'Municipiul Iași, mărit', labels: li })) + '\n' +
      legend('Viteza cu mașina, km/h în linie dreaptă', [[sw('var(--t4)'), 'sub 7'], [sw('var(--t3)'), '7–8,9'], [sw('var(--t2)'), '9–11,9'], [sw('var(--t1)'), '12 sau mai mult'], [swHatch, 'sub 10 drumuri cu mașina']]) + '\n' + fig(g1, g2) + '\n' +
      notes([`Un drum cu mașina înaintează, pe tot drumul (de acasă până la destinație), cu <b>${fix(all)} km/h</b> în linie dreaptă (mediană, ${nde(C.length, 'drumuri')}). Bicicleta face <b>${fix(bike.v)} km/h</b>, pe ${nde(bike.n, 'drumuri')}: practic la fel, pe drumuri mai scurte. Autobuzul: ${fix(M[2].v)} km/h, tramvaiul: ${fix(M[3].v)}, mersul pe jos: ${fix(M[4].v)}.`,
        `Cele mai lente plecări cu mașina: ${slow.map((x) => `${comName(x.id)} (${fix(x.v)} km/h)`).join(', ')}. Cele mai rapide: ${fast.map((x) => `${comName(x.id)} (${fix(x.v)} km/h)`).join(', ')}. Viteza scoate distanța din comparație: arată unde drumul e lent, nu doar lung.`,
        `Ora contează: cu mașina, cine pleacă între 6 și 7 înaintează cu ${fix(Hh[0].v)} km/h, între 7 și 8 cu ${fix(Hh[1].v)}, iar între 9 și 12 cu ${fix(Hh[3].v)} km/h.`,
        'Cum citim: e viteza „pe hartă”, adică distanța în linie dreaptă împărțită la durata declarată, cu tot cu mersul până la mașină, parcare și opriri. Drumul real e mai lung decât linia dreaptă, deci viteza pe șosea e mai mare, dar comparația între locuri și moduri rămâne corectă.']) + '\n' +
      table('Datele hărții', ['Unitate de plecare', 'Drumuri cu mașina', 'Viteza mediană', 'Distanța mediană'], V.map((x) => [comName(x.id), x.n, fix(x.v) + ' km/h', fix(x.km) + ' km']));
    sections.push(section('viteza', 'Viteza pe tot drumul', 'Harta', `Cu mașina, pe tot drumul (de acasă până la destinație): ${fmt(all)} km/h, cât cu bicicleta`, 'Viteza mediană a drumurilor cu mașina care pornesc din fiecare unitate: distanța în linie dreaptă împărțită la durata declarată. Doar unitățile cu cel puțin 10 drumuri cu mașina, fără jurnalul GPS. Dedesubt: viteza pe moduri și, pentru mașină, după ora plecării.', body));
  }

  // ---------- Drumuri scurte
  {
    const ok = (r) => r.distance_km != null && r.duration_min > 0 && r.duration_min <= 180;
    const X = R.filter(ok);
    const BD = [['sub 1 km', 0, 1], ['1–2 km', 1, 2], ['2–3 km', 2, 3], ['3–5 km', 3, 5], ['5–8 km', 5, 8], ['8–12 km', 8, 12], ['peste 12 km', 12, 1e9]];
    const G = [['Pe jos', ['walk'], 'var(--f3)'], ['Bicicletă', ['bike'], 'var(--t3)'], ['Transport public', ['bus', 'tram', 'train', 'multimodal'], 'var(--p3)'], ['Autoturism', ['car', 'taxi', 'moto'], 'var(--u4)']];
    const B = BD.map(([l, a, z]) => { const Y = X.filter((r) => r.distance_km >= a && r.distance_km < z); return { l, n: Y.length, g: G.map(([, m]) => Y.filter((r) => m.includes(r.mode)).length) }; });
    const g1 = (() => { let s = `<svg class="map" viewBox="0 0 640 600" role="img" aria-label="Grafic: modul de transport după distanța drumului"><text x="16" y="28" class="axt">Cu ce mergem, după distanța în linie dreaptă</text>`;
      const x0 = 120, w = 440; [0, 25, 50, 75, 100].forEach((t) => { s += `<line x1="${x0 + (w * t) / 100}" y1="56" x2="${x0 + (w * t) / 100}" y2="${70 + B.length * 62}" class="grid"/><text x="${x0 + (w * t) / 100}" y="${90 + B.length * 62}" text-anchor="middle" class="ax">${t}%</text>`; });
      B.forEach((b, i) => { const y = 70 + i * 62; let x = x0; s += `<text x="${x0 - 8}" y="${y + 22}" text-anchor="end" class="ax-l">${b.l}</text><text x="${x0 - 8}" y="${y + 40}" text-anchor="end" class="sm">n=${b.n}</text>`;
        b.g.forEach((v, j) => { const ww = b.n ? (w * v) / b.n : 0; if (ww > 0) s += `<rect x="${x.toFixed(1)}" y="${y}" width="${ww.toFixed(1)}" height="40" style="fill:${G[j][2]}"/>` + (ww > 34 ? `<text x="${(x + ww / 2).toFixed(1)}" y="${y + 26}" text-anchor="middle" class="sm on-dark">${Math.round((100 * v) / b.n)}%</text>` : ''); x += ww; }); });
      return s + '</svg>'; })();
    const sh = X.filter((r) => r.distance_km < 3);
    const SM = G.map(([l, m, col]) => { const Y = sh.filter((r) => m.includes(r.mode)); return { l, col, n: Y.length, med: median(Y.map((r) => r.duration_min)) }; });
    const g2 = hbarChart({ title: 'Drumuri sub 3 km: durata mediană pe mod (minute)', aria: 'Grafic: durata mediană a drumurilor sub 3 km, pe mod', max: 55, ticks: [0, 10, 20, 30, 40, 50], unit: '', rows: SM.filter((m) => m.n >= 5).map((m) => ({ label: m.l, v: m.med, color: m.col, text: `${fmt(m.med)} min · n=${m.n}` })) });
    const carAll = X.filter((r) => r.mode === 'car'), car3 = carAll.filter((r) => r.distance_km < 3), car5 = carAll.filter((r) => r.distance_km < 5);
    const kids3 = car3.filter((r) => /escort_child/.test(r.stops || '')).length;
    const walk = SM[0], carS = SM[3];
    S.scurte = { auto3: car3.length, auto5: car5.length, auto: carAll.length, medAuto3: carS.med, medJos3: walk.med, sub3: sh.length };
    const body = fig(g1, g2) + '\n' + legend('Mod', G.map(([l, , col]) => [sw(col), l.toLowerCase()])) + '\n' +
      notes([`<b>${nde(car3.length, 'drumuri')} cu mașina</b> (${pct(car3.length / carAll.length)} din toate drumurile cu mașina) au sub 3 km în linie dreaptă, iar ${car5.length} (${pct(car5.length / carAll.length)}) au sub 5 km: distanțe de mers pe jos, cu bicicleta sau câteva stații.`,
        `Pe drumurile sub 3 km, mașina nu e mai rapidă: durează median <b>${nde(carS.med, 'minute')}</b>, iar mersul pe jos ${nde(walk.med, 'minute')}. Transportul public: ${nde(SM[2].med, 'minute')}.`,
        `Sub 1 km, ${pct(B[0].g[0] / B[0].n)} din drumuri se fac pe jos. Între 2 și 3 km, mașina are deja ${pct(B[2].g[3] / B[2].n)}, iar peste 8 km, ${pct(B[5].g[3] / B[5].n)}.`,
        `Din cele ${car3.length} drumuri scurte cu mașina, ${kids3} includ copii lăsați la școală sau grădiniță. Pentru planificare: trasee sigure spre școli și piste pentru biciclete pe distanțe de 1–3 km ar putea scoate din trafic o parte din aceste drumuri. Drumurile scurte sunt însă raportate mai rar, deci ponderea lor reală e probabil mai mare.`]) + '\n' +
      table('Datele graficului', ['Distanța', 'Drumuri', ...G.map((g) => g[0])], B.map((b) => [b.l, b.n, ...b.g.map((v) => (b.n ? `${v} (${Math.round((100 * v) / b.n)}%)` : '–'))]), '<p class="fine">Distanța e în linie dreaptă între punctul de plecare și cel de sosire. Taxiul și motocicleta sunt numărate la autoturism, trenul și drumurile combinate la transport public.</p>');
    sections.push(section('drumuri-scurte', 'Drumuri scurte', 'Graficul', `Unul din ${Math.round(carAll.length / car3.length)} drumuri cu mașina are sub 3 km`, 'Cum se împart drumurile între moduri, în funcție de distanța în linie dreaptă, și cât durează drumurile scurte cu fiecare mod.', body));
  }

  // ---------- Liniile de transport public
  {
    const ok = (r) => r.pt_line && r.duration_min > 0 && r.duration_min <= 180;
    const X = R.filter(ok), by = {};
    X.forEach((r) => { const k = String(r.pt_line).trim().toUpperCase(); (by[k] = by[k] || []).push(r); });
    const Lr = Object.entries(by).map(([k, a]) => ({ k, n: a.length, p: new Set(a.map((r) => r.participant_id)).size, med: median(a.map((r) => r.duration_min)), km: median(a.map((r) => r.distance_km)), v: median(a.filter((r) => r.distance_km >= 0.3).map((r) => r.distance_km / (r.duration_min / 60))), tram: a.filter((r) => r.mode === 'tram').length > a.length / 2 })).sort((a, b) => b.n - a.n);
    const T5 = Lr.filter((l) => l.n >= 5), T10 = Lr.filter((l) => l.n >= 10 && l.p >= 5);
    // metropolitane: traseele AMTPI (101–902, 23, 29) și liniile CTP care ies din municipiu (orarul GTFS: 27, 41, 44 spre Ciurea, 36 spre Breazu – Rediu, tramvaiul 3 spre Dancu – Holboca)
    const AM = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'transport', 'amtpi_trasee.json'), 'utf8')).linii.map((l) => String(l.linie).toUpperCase()));
    const CTPM = { 3: 'Dancu (Holboca)', 27: 'Ciurea', 41: 'Ciurea', 44: 'Ciurea', 36: 'Breazu (Rediu)' };
    const metro = (k) => AM.has(k) || k in CTPM || (/[A-Z]$/.test(k) && AM.has(k.slice(0, -1)));
    const capat = { 201: 'sat Todirel (Bârnova)', 202: 'Păun (Bârnova)', 203: 'Vișan (Bârnova)', 204: 'Vișan (Bârnova)', ...CTPM };
    const colL = (l) => (metro(l.k) ? 'var(--metro)' : 'var(--p3)');
    const lblL = (l) => (l.tram ? 'Tramvai ' : 'Linia ') + l.k;
    const g1 = hbarChart({ title: 'Liniile raportate (cel puțin 5 drumuri)', aria: 'Grafic: liniile de transport public cele mai raportate', max: Math.ceil(T5[0].n / 10) * 10, ticks: [0, 10, 20, 30, 40].filter((t) => t <= Math.ceil(T5[0].n / 10) * 10), unit: '', x0: 110, rows: T5.map((l) => ({ label: lblL(l), v: l.n, color: colL(l), text: `${l.n} · ${fmt(l.med)} min` })) });
    // viteza pe linie: nu din răspunsuri, ci din orarul GTFS și din cursele reale ale vehiculelor (GPS, zile lucrătoare) – scripts/atlas/viteze_linii.py
    const VL = JSON.parse(fs.readFileSync(path.join(STATIC, 'viteze_linii.json'), 'utf8'));
    const VR = T5.filter((l) => VL.linii[l.k] && VL.linii[l.k].v_real != null).map((l) => ({ ...l, g: VL.linii[l.k] })).sort((a, b) => b.g.v_real - a.g.v_real);
    const fara = T5.filter((l) => !(VL.linii[l.k] && VL.linii[l.k].v_real != null));
    const g2 = (() => { const x0 = 110, x1 = 470, mx = 30, top = 70, h = Math.min(26, 490 / VR.length), X = (v) => x0 + ((x1 - x0) * v) / mx;
      let q = `<svg class="map" viewBox="0 0 640 600" role="img" aria-label="Grafic: viteza reală medie a vehiculelor pe fiecare linie, din GPS, față de viteza din orar"><text x="16" y="28" class="axt">Viteza medie a vehiculului, capăt la capăt (km/h)</text><text x="16" y="46" class="sm">bara: reală, din GPS · linia neagră: din orarul GTFS</text>`;
      for (const t of [0, 5, 10, 15, 20, 25, 30]) q += `<line x1="${X(t).toFixed(1)}" y1="${top - 6}" x2="${X(t).toFixed(1)}" y2="${(top + VR.length * h).toFixed(1)}" class="grid"/><text x="${X(t).toFixed(1)}" y="${(top + VR.length * h + 16).toFixed(1)}" text-anchor="middle" class="ax">${t}</text>`;
      VR.forEach((l, i) => { const y = top + i * h, bh = h * 0.66;
        q += `<text x="${x0 - 8}" y="${(y + h * 0.62).toFixed(1)}" text-anchor="end" class="ax-l">${esc(lblL(l))}</text><rect x="${x0}" y="${y.toFixed(1)}" width="${(X(l.g.v_real) - x0).toFixed(1)}" height="${bh.toFixed(1)}" style="fill:${colL(l)}"/>`;
        q += `<line x1="${X(l.g.v_orar).toFixed(1)}" y1="${(y - 2).toFixed(1)}" x2="${X(l.g.v_orar).toFixed(1)}" y2="${(y + bh + 2).toFixed(1)}" style="stroke:var(--ink);stroke-width:2.5"/>`;
        q += `<text x="${(Math.max(X(l.g.v_real), X(l.g.v_orar)) + 6).toFixed(1)}" y="${(y + h * 0.62).toFixed(1)}" class="sm">${fix(l.g.v_real)} · orar ${fix(l.g.v_orar)}</text>`; });
      return q + '</svg>'; })();
    const tpAll = R.filter((r) => ['bus', 'tram'].includes(r.mode)).length;
    const f = [...T10].sort((a, b) => b.v - a.v);
    S.linii = T10.map((l) => ({ linia: l.k, n: l.n, med: l.med, v: l.v }));
    const body = fig(g1, g2) + '\n' + legend('Tip de linie', [[sw('var(--p3)'), 'locală (în municipiul Iași)'], [sw('var(--metro)'), 'metropolitană (ajunge în comunele din jur)']]) + '\n' +
      notes([`Metropolitane (ajung în comunele din jur): ${lista(T5.filter((l) => metro(l.k)).map((l) => `<b>${lblL(l).toLowerCase()}</b>${capat[l.k] ? ' spre ' + capat[l.k] : ''}`))}. Toate celelalte linii din grafic sunt locale, circulă doar în municipiul Iași. Liniile 27, 41 și 44 sunt trasee metropolitane administrate de CTP; liniile 36 și tramvaiul 3 sunt linii CTP care trec în Rediu, respectiv Holboca.`,
        `Din ${nde(tpAll, 'drumuri')} cu autobuzul sau tramvaiul, ${X.length} au linia completată. Cele mai raportate: ${T5.slice(0, 5).map((l) => `<b>${l.k}</b> (${l.n})`).join(', ')}.`,
        (() => { const lent = [...VR].sort((a, b) => a.g.v_real / a.g.v_orar - b.g.v_real / b.g.v_orar); const L0 = lent[0], peste = VR.filter((l) => l.g.v_real >= l.g.v_orar);
          return `Viteza din graficul din dreapta nu vine din răspunsuri, ci de la vehicule: media curselor reale, refăcute din pozițiile GPS ale autobuzelor și tramvaielor (Tranzy), în ${nde(VL.zile, 'zile')} lucrătoare (${VL.perioada.map((d) => `${+d.slice(8)} ${LS[+d.slice(5, 7) - 1]}`).join(' – ')}), față de viteza din orarul GTFS. Pe aproape toate liniile, vehiculul merge mai încet decât în orar; cea mai mare diferență e pe <b>${lblL(L0).toLowerCase()}</b>: ${fix(L0.g.v_real)} km/h față de ${fix(L0.g.v_orar)} în orar.${peste.length ? ` Doar ${lista(peste.map((l) => lblL(l).toLowerCase()))} ${peste.length === 1 ? 'merge' : 'merg'} cel puțin cât în orar.` : ''}${fara.length ? ` Fără date GPS: ${lista(fara.map((l) => lblL(l).toLowerCase()))}.` : ''}`; })(),
        `La ora de vârf de dimineață (plecări între 07:00 și 09:00), viteza reală scade și mai mult: ${lista(VR.filter((l) => l.g.v_real_0709 != null).sort((a, b) => a.g.v_real_0709 - b.g.v_real_0709).slice(0, 3).map((l) => `${lblL(l).toLowerCase()} ${fix(l.g.v_real_0709)} km/h`))}. Viteza e a vehiculului, cu opririle în stații și la semafoare, fără așteptarea la capăt; drumul unui călător, cu mersul la stație și așteptarea, durează mai mult.`,
        'Drumurile raportate sunt puține (cel mult câteva zeci pe linie), deci graficul din stânga e o primă imagine, nu un clasament; vitezele din dreapta vin din mii de curse. Cu mai multe răspunsuri de la călători, putem compara liniile cu și fără bandă dedicată direct din experiența oamenilor, nu doar din GPS-ul vehiculelor.'].filter(Boolean)) + '\n' +
      table('Datele graficului', ['Linia', 'Tip', 'Drumuri raportate', 'Participanți', 'Durata mediană a drumului', 'Viteza din orar', 'Viteza reală (GPS)', 'Reală, 07–09'], T5.map((l) => { const g = VL.linii[l.k] || {}; return [lblL(l), metro(l.k) ? 'metropolitană' + (capat[l.k] ? ', spre ' + capat[l.k] : '') : 'locală', l.n, l.p, fmt(l.med) + ' min', g.v_orar != null ? fix(g.v_orar) + ' km/h' : '–', g.v_real != null ? fix(g.v_real) + ' km/h' : '–', g.v_real_0709 != null ? fix(g.v_real_0709) + ' km/h' : '–']; }), '<p class="fine">Linia e cea declarată de participant (câmp opțional). Sub 10 drumuri: doar semnalare.</p>');
    sections.push(section('linii-tp', 'Liniile de transport public', 'Graficul', 'Ce linii folosesc participanții și cât de repede merg vehiculele', 'Stânga: liniile de autobuz și tramvai declarate de participanți, cu durata mediană a întregului drum. Dreapta: viteza medie a vehiculelor pe aceleași linii, măsurată prin GPS, față de cea din orar. Culoarea arată dacă linia e locală, doar în Iași, sau metropolitană, adică ajunge în comunele din jur. Câmpul e opțional, deci acoperă doar o parte din drumurile cu transportul public.', body));

    // ---------- Viteza pe toate liniile (GPS față de orar): locale și metropolitane
    {
      const all = Object.entries(VL.linii).filter(([, g]) => g.v_real != null && g.v_orar != null).map(([k, g]) => ({ k, tram: g.tip === 'tramvai', g }));
      const loc = all.filter((l) => !metro(l.k)).sort((a, b) => b.g.v_real - a.g.v_real), met = all.filter((l) => metro(l.k)).sort((a, b) => b.g.v_real - a.g.v_real);
      const vChart = (L, title, aria) => { const x0 = 92, x1 = 470, mx = 45, top = 70, h = Math.min(26, 500 / L.length), X = (v) => x0 + ((x1 - x0) * Math.min(v, mx)) / mx;
        let q = `<svg class="map" viewBox="0 0 640 600" role="img" aria-label="${esc(aria)}"><text x="16" y="28" class="axt">${esc(title)}</text><text x="16" y="46" class="sm">bara: reală, din GPS · linia neagră: din orarul GTFS (km/h)</text>`;
        for (const t of [0, 10, 20, 30, 40]) q += `<line x1="${X(t).toFixed(1)}" y1="${top - 6}" x2="${X(t).toFixed(1)}" y2="${(top + L.length * h).toFixed(1)}" class="grid"/><text x="${X(t).toFixed(1)}" y="${(top + L.length * h + 16).toFixed(1)}" text-anchor="middle" class="ax">${t}</text>`;
        L.forEach((l, i) => { const y = top + i * h, bh = h * 0.66;
          q += `<text x="${x0 - 8}" y="${(y + h * 0.66).toFixed(1)}" text-anchor="end" class="ax-l">${esc(lblL(l))}</text><rect x="${x0}" y="${y.toFixed(1)}" width="${(X(l.g.v_real) - x0).toFixed(1)}" height="${bh.toFixed(1)}" style="fill:${colL(l)}"/>`;
          q += `<line x1="${X(l.g.v_orar).toFixed(1)}" y1="${(y - 1).toFixed(1)}" x2="${X(l.g.v_orar).toFixed(1)}" y2="${(y + bh + 1).toFixed(1)}" style="stroke:var(--ink);stroke-width:2.5"/>`;
          q += `<text x="${(Math.max(X(l.g.v_real), X(l.g.v_orar)) + 6).toFixed(1)}" y="${(y + h * 0.66).toFixed(1)}" class="sm">${fix(l.g.v_real)} · orar ${fix(l.g.v_orar)}</text>`; });
        return q + '</svg>'; };
      const r = (L) => L.map((l) => l.g.v_real / l.g.v_orar);
      const sub = (L) => L.filter((l) => l.g.v_real < l.g.v_orar);
      const wL = [...loc].sort((a, b) => a.g.v_real / a.g.v_orar - b.g.v_real / b.g.v_orar).slice(0, 3), fM = met.filter((l) => l.g.v_real > l.g.v_orar * 1.2);
      const mR = (L) => fix(median(L.map((l) => l.g.v_real))), mO = (L) => fix(median(L.map((l) => l.g.v_orar)));
      const body2 = fig(vChart(loc, `Liniile locale (${loc.length}), doar în municipiul Iași`, 'Grafic: viteza reală și viteza din orar pe liniile locale'), vChart(met, `Liniile metropolitane (${met.length}), ajung în comune`, 'Grafic: viteza reală și viteza din orar pe liniile metropolitane')) + '\n' +
        legend('Viteza medie a vehiculului, capăt la capăt', [[sw('var(--p3)'), 'linie locală'], [sw('var(--metro)'), 'linie metropolitană'], ['<span class="sw" style="width:3px;background:var(--ink)"></span>', 'viteza din orar']]) + '\n' +
        notes([`<b>Liniile locale</b>: viteza reală mediană e ${mR(loc)} km/h, față de ${mO(loc)} în orar; ${sub(loc).length} din ${loc.length} merg mai încet decât în orar. Cele mai mari diferențe: ${lista(wL.map((l) => `${lblL(l).toLowerCase()} (${fix(l.g.v_real)} km/h, orar ${fix(l.g.v_orar)})`))}. Tramvaiele sunt cele mai lente, dar și cele mai apropiate de orar.`,
          `<b>Liniile metropolitane</b>: viteza reală mediană e ${mR(met)} km/h, față de ${mO(met)} în orar. ${sub(met).length} din ${met.length} merg mai încet decât în orar, mai ales cele care trec prin oraș, ca ${lista(sub(met).sort((a, b) => a.g.v_real / a.g.v_orar - b.g.v_real / b.g.v_orar).slice(0, 3).map((l) => `${lblL(l).toLowerCase()} (${fix(l.g.v_real)}, orar ${fix(l.g.v_orar)})`))}. Pe ${fM.length} linii, mai ales pe drumurile din afara orașului, vehiculul merge cu cel puțin 20% mai repede decât în orar: orarul lor are rezerve mari de timp.`,
          `Cum citim: pentru fiecare cursă refăcută din pozițiile GPS (Tranzy), de la un capăt la altul, în ${nde(VL.zile, 'zile')} lucrătoare (${VL.perioada.map((d) => `${+d.slice(8)} ${LS[+d.slice(5, 7) - 1]}`).join(' – ')}), am împărțit lungimea traseului la durata reală, apoi am făcut media pe linie. Viteza din orar e lungimea traseului împărțită la durata din orarul GTFS. Viteza e a vehiculului, cu opririle în stații și la semafoare, fără statul la capăt. Pe liniile cu puține curse sau cu trasee în buclă, media e mai puțin sigură.`]) + '\n' +
        table('Datele graficului', ['Linia', 'Tip', 'Curse GPS', 'Viteza din orar', 'Viteza reală', 'Reală, 07–09', 'Reală, 16–19'], [...loc, ...met].map((l) => [lblL(l), metro(l.k) ? 'metropolitană' : 'locală', mii(l.g.curse), fix(l.g.v_orar) + ' km/h', fix(l.g.v_real) + ' km/h', l.g.v_real_0709 != null ? fix(l.g.v_real_0709) + ' km/h' : '–', l.g.v_real_1619 != null ? fix(l.g.v_real_1619) + ' km/h' : '–']));
      sections.push(section('viteze-linii', 'Viteza pe toate liniile', 'Graficul', `În oraș, autobuzul și tramvaiul merg mai încet decât în orar: ${mR(loc)} km/h, față de ${mO(loc)}`, `Toate cele ${all.length} de linii cu date GPS: viteza medie reală a vehiculelor, măsurată din pozițiile GPS, față de viteza din orar. Stânga: liniile locale. Dreapta: liniile metropolitane.`, body2));
    }
  }
  for (const s of ['jurnal-gps', 'tomtom', 'colectare', 'orase', 'izocrone', 'acces', 'piste', 'urgenta', 'regional', 'scenarii']) sections.push(fs.readFileSync(path.join(STATIC, s + '.html'), 'utf8'));

  // ---------- antet, evoluție, cuprins, subsol
  const per = perioada(D.first, D.last);
  const evoRow = (lbl, a, b, fmtv = (v) => v) => { const d = typeof a === 'number' && typeof b === 'number' ? b - a : null; return [lbl, a == null ? '–' : fmtv(a), `<b>${fmtv(b)}</b>`, d == null ? '' : d === 0 ? '<span class="tr eq">neschimbat</span>' : `<span class="tr ${d > 0 ? 'up' : 'dn'}">${d > 0 ? '+' : '−'}${Math.abs(d)}</span>`]; };
  const evo = prev ? `<section class="evo" aria-labelledby="evo-t"><h2 id="evo-t">Cum a evoluat acoperirea</h2><p class="fine">Față de ediția anterioară: ${nde(prev.n, 'deplasări')}, până la ${zi(prev.ultima).d} ${LUNI[zi(prev.ultima).m - 1]} ${zi(prev.ultima).y}</p><div class="tw"><table><thead><tr><th>Indicator</th><th class="n">Anterior</th><th class="n">Acum</th><th class="n">Schimbare</th></tr></thead><tbody>` +
    [evoRow('Deplasări', prev.n, S.n), evoRow('Participanți', prev.participanti, S.participanti), evoRow('Zone din Iași cu cel puțin 10', prev.zone10, S.zone10, (v) => v + ' / 17'), evoRow('Zone din Iași cu cel puțin 50', prev.zone50, S.zone50, (v) => v + ' / 17'),
      evoRow('Comune cu cel puțin 10', prev.com10, S.com10, (v) => v + ' / 27'), evoRow('Comune fără nicio deplasare', prev.com0, S.com0, (v) => v + ' / 27'), evoRow('Relații O–D cu cel puțin 10', prev.rel10, S.rel10)]
      .map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`).join('') + '</tbody></table></div></section>' : '';
  const TOC = [['acoperire', 'Acoperire teritorială'], ['plecari-sosiri', 'Plecări și sosiri'], ['dormitor', 'Cartiere și comune dormitor'], ['dormitor-sate', 'Sate dormitor'], ['dormitor-seara', 'Dormitor · fluxul de seară'], ['dormitor-sate-seara', 'Sate dormitor · seara'], ['fluxuri', 'Fluxuri Origine → Destinație'], ['durata', 'Durata mediană'], ['durata-dest', 'Durata după destinație'], ['durata-od', 'Durata pe relații O–D'], ['durata-od-sate', 'Relații O–D pe sate și cartiere'], ['durata-timp', 'Durata în timp'], ['vacanta', 'Vacanța școlară, 26–30 octombrie'], ['ocupare', 'Persoane în mașină'], ['dotari', 'Dotări publice și sosiri'], ['transport-public', 'Rețeaua de transport public'], ['benzi-dedicate', 'Benzi dedicate · date GPS ale vehiculelor CTP'], ['tp-domiciliu', 'Transportul public după domiciliu'], ['participare', 'Participare și țintă'], ['moduri', 'Cota modală și durata'], ['scop', 'Scopul drumului'], ['viteza', 'Viteza pe tot drumul'], ['drumuri-scurte', 'Drumuri scurte'], ['linii-tp', 'Liniile de transport public'], ['viteze-linii', 'Viteza pe toate liniile'], ['jurnal-gps', 'Jurnal GPS · un participant'], ['tomtom', 'Timp declarat vs. timp de condus'], ['colectare', 'Traficul la vârf, zi de zi'], ['orase', 'Iași față de alte orașe'], ['izocrone', 'Izocrone · accesibilitate'], ['acces', 'Izocrone de acces · pe moduri'], ['piste', 'Piste de lucru pentru planificare'], ['urgenta', 'Accesibilitate · spitalele de urgență'], ['regional', 'Spitalul Regional de Urgență'], ['scenarii', 'Scenariu · inele și radiale']];
  const UNITS = Object.fromEntries(Object.values(U).map((u) => [u.id, { n: u.n, o: u.o, d: u.d, t: u.t, po: u.po, med: u.med, p90: u.p90 == null ? null : Math.round(u.p90 * 10) / 10, c: u.car, occ: u.occ == null ? null : Math.round(u.occ * 10) / 10, tp: u.tp }]));
  const rd = (n) => fs.readFileSync(path.join(STATIC, n), 'utf8');
  const html = `<title>Atlasul deplasărilor ZMI Iași</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Libre+Baskerville:wght@400;700&family=Public+Sans:wght@400;600;700&display=swap">
<style>${rd('atlas.css')}</style>
<div class="wrap">
<header class="mast">
<p class="org">Moldova Vrea Autostradă × Moldova Vrea Infrastructură</p>
<h1>Atlasul deplasărilor<br>Zona Metropolitană Iași</h1>
<p class="sub">Ediție de lucru, din datele studiului participativ Origine–Destinație. Hărțile se refac la fiecare export nou.</p>
<dl class="stamp">
<div><dt>Deplasări</dt><dd>${S.n}</dd></div>
<div><dt>Participanți</dt><dd>${S.participanti}</dd></div>
<div><dt>Perioada</dt><dd>${per}</dd></div>
<div><dt>Unități de hartă</dt><dd>17 zone + 27 comune</dd></div>
</dl>
</header>
<aside class="caveat" aria-label="Cum se citesc hărțile">
<h2>Cum citim hărțile</h2>
<p>Eșantionul este voluntar și încă nu acoperă tot teritoriul: multe unități au sub 10 observații. Hărțile arată <b>unde sunt deja date solide</b> și <b>ce semnale apar</b>, nu harta definitivă a mobilității. Pragurile vin din metodologie:</p>
<ol class="thr"><li><b>sub 10</b> semnalare</li><li><b>10–29</b> volum redus</li><li><b>30–49</b> descriptiv robust</li><li><b>50+</b> comparații</li></ol>
<p class="fine">Satele sunt incluse în comuna lor. Deplasări VALID și de verificat; nu apare niciun punct individual, doar totaluri pe unitate.</p>
</aside>
${evo}
<nav class="toc" aria-label="Hărți">${TOC.map(([id, t], i) => `<a href="#${id}"><span>${i + 1}</span>${t}</a>`).join('')}</nav>
${sections.map((x, i) => x.replace(/<span class="fno">(Harta|Graficul|Tabelul)(?: \d+)?<\/span>/, (m, w) => `<span class="fno">${w} ${i + 1}</span>`)).join('\n')}
<footer class="foot"><p>Studiu participativ O–D · Zona Metropolitană Iași · date preliminare ${per} · ${nde(S.n, 'deplasări')}, ${nde(S.participanti, 'participanți')}. Timpi de condus: TomTom (trafic istoric, marți 10 noiembrie 2026). Inele și radiale: MVA × MVI, rev. 3.3. Limite administrative: ANCPI (UAT), zonare de analiză MVA–MVI.</p><p>mobilitate-iasi.netlify.app · contact@moldovavreainfrastructura.ro</p></footer>
</div>
<div id="tip" class="tip" role="status" hidden></div>
<script>const SCN=${rd('SCN.json')};const REG=${rd('REG.json')};const ACC=${rd('ACC.json')};const TT=${rd('TT.json')};const UNITS=${JSON.stringify(UNITS)};const FLOWS=${JSON.stringify(FLOWS)};
${rd('tooltip.js')}
</script>
`;
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'atlas.html'), html);
  fs.writeFileSync(path.join(out, 'stats.json'), JSON.stringify(S, null, 1));
  console.log(`atlas.html: ${S.n} deplasări, ${S.participanti} participanți, ${per}; ${(html.length / 1e6).toFixed(2)} MB`);
}
main().catch((e) => { console.error(e); process.exit(1); });
