'use strict';
const test = require('node:test');
const assert = require('node:assert');

test('pornirea TomTom Iași Sud: luni–vineri, din 15 în 15 minute între 06:30 și 09:00 ora României', async () => {
  const { trebuiePornit } = await import('../netlify/functions/tomtom-sud-pornire.mjs');
  // iarna (UTC+2): luni 14 dec. 2026
  assert.strictEqual(trebuiePornit(new Date('2026-12-14T04:15:00Z')), false);  // 06:15
  assert.strictEqual(trebuiePornit(new Date('2026-12-14T04:30:00Z')), true);   // 06:30
  assert.strictEqual(trebuiePornit(new Date('2026-12-14T04:30:07Z')), true);   // 06:30, pornită cu întârziere
  assert.strictEqual(trebuiePornit(new Date('2026-12-14T05:45:00Z')), true);   // 07:45
  assert.strictEqual(trebuiePornit(new Date('2026-12-14T07:00:00Z')), true);   // 09:00
  assert.strictEqual(trebuiePornit(new Date('2026-12-14T07:15:00Z')), false);  // 09:15
  // 11 porniri pe zi, din cele 20 de apeluri programate (03:00–07:45 UTC)
  let n = 0;
  for (let h = 3; h <= 7; h++) for (const m of [0, 15, 30, 45]) {
    if (trebuiePornit(new Date(Date.UTC(2026, 11, 14, h, m)))) n++;
  }
  assert.strictEqual(n, 11);
  // vara (UTC+3): vineri 16 apr. 2027
  assert.strictEqual(trebuiePornit(new Date('2027-04-16T03:30:00Z')), true);   // 06:30
  assert.strictEqual(trebuiePornit(new Date('2027-04-16T06:00:00Z')), true);   // 09:00
  assert.strictEqual(trebuiePornit(new Date('2027-04-16T06:15:00Z')), false);  // 09:15
  // sâmbăta și după 30 aprilie 2027 nu
  assert.strictEqual(trebuiePornit(new Date('2026-12-19T05:30:00Z')), false);
  assert.strictEqual(trebuiePornit(new Date('2027-05-03T04:30:00Z')), false);
});

test('pornirea TomTom Iași Sud apelează workflow-ul ei', async () => {
  const { porneste } = await import('../netlify/functions/tomtom-pornire.mjs');
  let url;
  const r = await porneste('t', async (u) => { url = u; return { status: 204 }; }, 'tomtom-iasi-sud.yml');
  assert.deepStrictEqual(r, { ok: true, status: 204 });
  assert.match(url, /coveadrian83\/gis\/actions\/workflows\/tomtom-iasi-sud\.yml\/dispatches$/);
});
