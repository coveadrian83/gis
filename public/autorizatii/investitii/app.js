/* Investițiile în transporturi pe UAT, județe și regiuni.
   Date: scripts/investitii_transport.py → public/data/investitii_*.geojson, investitii_lucrari.json */
(function () {
  'use strict';
  var NIVELURI = [['uat', 'UAT'], ['judete', 'Județe'], ['regiuni', 'Regiuni']];
  var INDICATORI = [['lei', 'Lei'], ['pct', '% din total'], ['loc', 'Lei / locuitor']];
  var CULORI = ['#ffffb2', '#fed976', '#feb24c', '#fd8d3c', '#fc4e2a', '#e31a1c', '#800026'];
  var CULORI5 = ['#ffffb2', '#fecc5c', '#fd8d3c', '#e31a1c', '#800026'];
  // pragurile hărții originale pe UAT (lei)
  var PRAGURI_UAT = [1e6, 2.5e6, 1e7, 5e7, 1e8, 5e8];
  var DOMENII = [['rutier', '#1f7a99'], ['feroviar', '#4b3f8f'], ['naval', '#2a9d6f'], ['aerian', '#5c6470']];

  var el = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var fold = function (s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
  var nr = function (v, z) { return v.toLocaleString('ro-RO', { minimumFractionDigits: z || 0, maximumFractionDigits: z || 0 }); };
  var lei = function (v) {
    return v >= 1e9 ? nr(v / 1e9, 2) + ' mld.' : v >= 1e6 ? nr(v / 1e6, 1) + ' mil.' : v >= 1e4 ? nr(v / 1e3) + ' mii' : nr(v);
  };
  var arata = function (v) {
    return stare.ind === 'pct' ? nr(v, v < 0.1 ? 3 : 2) + '%' : stare.ind === 'loc' ? nr(v) : lei(v);
  };

  var map = L.map('map', { zoomControl: false });
  var acasa = function () { map.fitBounds([[43.6, 20.2], [48.3, 29.7]], { animate: false }); };
  acasa();
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.control.scale({ imperial: false }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, className: 'basemap',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, limite &copy; EuroGeographics'
  }).addTo(map);
  map.createPane('margini').style.zIndex = 450;
  map.getPane('margini').style.pointerEvents = 'none';
  var legenda = L.control({ position: window.innerWidth <= 760 ? 'topleft' : 'bottomright' });
  legenda.onAdd = function () { this._d = L.DomUtil.create('div', 'legenda'); return this._d; };
  legenda.addTo(map);

  var date = {}, lucrari = { lucrari: {}, uat: {}, fara_valoare: [] }, ani = [], strat = null, contur = null, forme = {}, randuri = [];
  var stare = { nivel: 'uat', ind: 'lei', an1: 0, an2: 0, ascuns: {} };

  function suma(p) {
    return p.v.reduce(function (s, x) {
      return x[0] >= stare.an1 && x[0] <= stare.an2 && !stare.ascuns[x[1]] ? s + x[2] : s;
    }, 0);
  }

  function calculeaza() {
    // totalul național vine de la județe: câteva sume nu au un UAT stabilit
    var total = date.judete.features.reduce(function (s, f) { return s + suma(f.properties); }, 0);
    randuri = date[stare.nivel].features.map(function (f) {
      var p = f.properties, s = suma(p);
      return { p: p, lei: s, pct: total ? s / total * 100 : 0, loc: p.pop ? s / p.pop : 0 };
    }).filter(function (r) { return r.lei > 0; });
    randuri.sort(function (a, b) { return b[stare.ind] - a[stare.ind]; });
    randuri.forEach(function (r, i) { r.loc_clasament = i + 1; });
    return total;
  }

  function rotund(v) { var p = Math.pow(10, Math.floor(Math.log(v) / Math.LN10) - 1); return Math.round(v / p) * p; }
  function praguri() {
    if (stare.nivel === 'uat' && stare.ind === 'lei') return PRAGURI_UAT;
    var v = randuri.map(function (r) { return r[stare.ind]; }).reverse(), l = [];
    [0.2, 0.4, 0.6, 0.8].forEach(function (q) {
      var x = v.length ? rotund(v[Math.min(v.length - 1, Math.floor(q * v.length))]) : 0;
      if (x > 0 && x !== l[l.length - 1]) l.push(x);
    });
    return l;
  }

  function deseneaza() {
    var total = calculeaza(), pr = praguri(), cul = pr.length > 4 ? CULORI : CULORI5, dupaCod = {};
    randuri.forEach(function (r) { dupaCod[r.p.cod] = r; });
    var clasa = function (v) { var i = 0; while (i < pr.length && v >= pr[i]) i++; return cul[i]; };
    if (strat) map.removeLayer(strat);
    if (contur) { map.removeLayer(contur); contur = null; }
    forme = {};
    strat = L.geoJSON(date[stare.nivel], {
      filter: function (f) { return stare.nivel !== 'uat' || !!dupaCod[f.properties.cod]; },
      style: function (f) {
        var r = dupaCod[f.properties.cod];
        return { color: '#444', weight: stare.nivel === 'uat' ? 0.5 : 1.2, fillColor: r ? clasa(r[stare.ind]) : '#fff', fillOpacity: r ? 0.82 : 0.4 };
      },
      onEachFeature: function (f, l) {
        var r = dupaCod[f.properties.cod], p = f.properties;
        forme[p.cod] = l;
        l.bindTooltip('<b>' + esc(p.nume) + '</b>' + (p.judet ? ' (' + esc(p.judet) + ')' : '') + '<br>' +
          (r ? arata(r[stare.ind]) + (stare.ind === 'pct' ? '' : ' lei') + (stare.ind === 'loc' ? '/locuitor' : '') : 'nicio valoare în selecție'), { sticky: true });
        l.bindPopup(function () { return fisa(p, r); }, { maxWidth: 340, maxHeight: 340 });
      }
    }).addTo(map);
    if (stare.nivel === 'uat') {
      contur = L.geoJSON(date.judete, { pane: 'margini', interactive: false, style: { color: '#222', weight: 1.1, fill: false } }).addTo(map);
    }

    var titlu = stare.ind === 'lei' ? 'Lucrări autorizate (lei)' : stare.ind === 'pct' ? '% din totalul selecției' : 'Lei pe locuitor';
    legenda._d.innerHTML = '<b>' + titlu + '</b>' + cul.slice(0, pr.length + 1).map(function (c, i) {
      var t = !pr.length ? 'toate' : i === 0 ? 'sub ' + arata(pr[0]) : i === pr.length ? 'peste ' + arata(pr[i - 1]) : arata(pr[i - 1]) + ' – ' + arata(pr[i]);
      return '<div><i style="background:' + c + '"></i>' + t + '</div>';
    }).join('');

    var numeNivel = { uat: 'UAT-uri cu lucrări, din 3.181', judete: 'județe cu lucrări, din 42', regiuni: 'regiuni cu lucrări, din 8' }[stare.nivel];
    var prim = randuri[0];
    el('summary').innerHTML = '<div><b>' + lei(total) + ' lei</b><small>valoare autorizată în selecție</small></div>' +
      '<div><b>' + nr(randuri.length) + '</b><small>' + numeNivel + '</small></div>' +
      (prim ? '<div><b>' + esc(prim.p.nume) + '</b><small>valoarea cea mai mare: ' + arata(prim[stare.ind]) + '</small></div>' : '') +
      (prim ? '<div><b>' + nr(randuri.slice(0, 5).reduce(function (s, r) { return s + r.pct; }, 0), 1) + '%</b><small>din total, în primele 5</small></div>' : '');
    lista();
    salveaza();
  }

  function fisa(p, r) {
    var h = '<div class="pop"><h3>' + esc(p.nume) + '</h3><p class="scop">' + esc(p.judet ? 'județul ' + p.judet : p.regiune ? 'regiunea ' + p.regiune : 'regiune de dezvoltare') + '</p>';
    if (!r) return h + '<p>Nicio valoare în selecție.</p></div>';
    h += '<table><tr><td>Lucrări autorizate</td><td>' + nr(r.lei) + ' lei</td></tr><tr><td>Din totalul selecției</td><td>' + nr(r.pct, r.pct < 0.1 ? 3 : 2) + '%</td></tr>' +
      (p.pop ? '<tr><td>Pe locuitor</td><td>' + nr(r.loc) + ' lei</td></tr><tr><td>Populație (2022)</td><td>' + nr(p.pop) + '</td></tr>' : '');
    DOMENII.forEach(function (d, i) {
      var s = p.v.reduce(function (t, x) { return x[1] === i && x[0] >= stare.an1 && x[0] <= stare.an2 && !stare.ascuns[i] ? t + x[2] : t; }, 0);
      if (s) h += '<tr><td>' + d[0] + '</td><td>' + lei(s) + ' lei</td></tr>';
    });
    h += '</table>';
    var l = (stare.nivel === 'uat' && lucrari.uat[p.cod] || []).filter(function (x) {
      var a = +x[0].slice(-4), w = lucrari.lucrari[x[0]];
      return a >= stare.an1 && a <= stare.an2 && w && !stare.ascuns[w[1]];
    }).sort(function (a, b) { return b[1] - a[1]; });
    if (l.length) {
      h += '<table class="acuri"><tr><th>Autorizația</th><th>Lei în acest UAT</th></tr>' + l.map(function (x) {
        var w = lucrari.lucrari[x[0]], ok = /^https?:\/\//.test(w[2]);
        return '<tr><td>' + (ok ? '<a href="' + esc(w[2]) + '" target="_blank" rel="noopener">AC ' + esc(x[0]) + '</a>' : 'AC ' + esc(x[0])) +
          ' ' + esc(w[0].length > 140 ? w[0].slice(0, 140) + '…' : w[0]) + '</td><td>' + lei(x[1]) + '</td></tr>';
      }).join('') + '</table>';
    }
    return h + '</div>';
  }

  function lista() {
    var q = fold(el('q').value).trim();
    var l = randuri.filter(function (r) { return !q || fold(r.p.nume + ' ' + (r.p.judet || '')).indexOf(q) >= 0; });
    el('nr').textContent = nr(l.length);
    el('cap').textContent = INDICATORI.filter(function (x) { return x[0] === stare.ind; })[0][1];
    el('lista').tBodies[0].innerHTML = l.slice(0, 300).map(function (r) {
      return '<tr data-id="' + esc(r.p.cod) + '" tabindex="0"><td>' + r.loc_clasament + '</td><td>' + esc(r.p.nume) +
        (r.p.judet ? ' <small>' + esc(r.p.judet) + '</small>' : '') + '</td><td>' + arata(r[stare.ind]) + '</td></tr>';
    }).join('') + (l.length > 300 ? '<tr class="fara"><td colspan="3">… primele 300; restul sunt în CSV</td></tr>' : '');
  }

  function butoane() {
    var fa = function (id, lista, cheie, blocat) {
      el(id).innerHTML = lista.map(function (x) {
        var b = blocat && blocat(x[0]);
        return '<button type="button" data-v="' + x[0] + '" aria-pressed="' + (stare[cheie] === x[0]) + '"' +
          (b ? ' disabled title="Doar la județe și regiuni"' : '') + '>' + x[1] + '</button>';
      }).join('');
    };
    fa('niveluri', NIVELURI, 'nivel');
    fa('indicatori', INDICATORI, 'ind', function (v) { return v === 'loc' && stare.nivel === 'uat'; });
    el('domenii').innerHTML = DOMENII.map(function (d, i) {
      return '<button type="button" data-i="' + i + '" class="' + (stare.ascuns[i] ? 'off' : '') + '" aria-pressed="' + !stare.ascuns[i] + '"><span class="sw" style="background:' + d[1] + '"></span>' + d[0] + '</button>';
    }).join('');
    el('an1').value = stare.an1; el('an2').value = stare.an2;
  }
  function tot() { butoane(); deseneaza(); }

  function salveaza() {
    var h = ['nivel=' + stare.nivel, 'ind=' + stare.ind], f = Object.keys(stare.ascuns).filter(function (k) { return stare.ascuns[k]; });
    if (stare.an1 !== ani[0] || stare.an2 !== ani[ani.length - 1]) h.push('ani=' + stare.an1 + '-' + stare.an2);
    if (f.length) h.push('fara=' + f.join('.'));
    history.replaceState(null, '', '#' + h.join('&'));
  }
  function dinAdresa() {
    var p = {};
    location.hash.slice(1).split('&').forEach(function (x) { var i = x.indexOf('='); if (i > 0) p[x.slice(0, i)] = x.slice(i + 1); });
    var are = function (l, v) { return l.some(function (x) { return x[0] === v; }); };
    if (are(NIVELURI, p.nivel)) stare.nivel = p.nivel;
    if (are(INDICATORI, p.ind) && !(p.ind === 'loc' && stare.nivel === 'uat')) stare.ind = p.ind;
    var a = (p.ani || '').split('-').map(Number);
    if (ani.indexOf(a[0]) >= 0 && ani.indexOf(a[1]) >= a[0] - ani[0]) { stare.an1 = a[0]; stare.an2 = a[1]; }
    (p.fara || '').split('.').forEach(function (i) { if (DOMENII[i]) stare.ascuns[i] = true; });
  }

  el('niveluri').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    stare.nivel = b.dataset.v;
    if (stare.nivel === 'uat' && stare.ind === 'loc') stare.ind = 'lei';
    map.closePopup(); tot();
  });
  el('indicatori').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (b && !b.disabled) { stare.ind = b.dataset.v; tot(); }
  });
  el('domenii').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (b) { stare.ascuns[b.dataset.i] = !stare.ascuns[b.dataset.i]; tot(); }
  });
  ['an1', 'an2'].forEach(function (id) {
    el(id).addEventListener('change', function () {
      stare[id] = +el(id).value;
      if (stare.an1 > stare.an2) stare[id === 'an1' ? 'an2' : 'an1'] = stare[id];
      tot();
    });
  });
  el('reset').addEventListener('click', function () {
    stare.an1 = ani[0]; stare.an2 = ani[ani.length - 1]; stare.ascuns = {}; el('q').value = ''; map.closePopup(); acasa(); tot();
  });
  el('q').addEventListener('input', lista);
  function deschide(e) {
    var tr = e.target.closest('tr[data-id]'), l = tr && forme[tr.dataset.id];
    if (!l) return;
    map.fitBounds(l.getBounds(), { maxZoom: stare.nivel === 'uat' ? 10 : 8, animate: false });
    l.openPopup();
  }
  el('lista').addEventListener('click', deschide);
  el('lista').addEventListener('keydown', function (e) { if (e.key === 'Enter') deschide(e); });
  el('csv').addEventListener('click', function () {
    var c = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var t = ['cod,nume,judet_sau_regiune,lei,procent_din_total,populatie_2022,lei_pe_locuitor'].concat(randuri.map(function (r) {
      return [c(r.p.cod), c(r.p.nume), c(r.p.judet || r.p.regiune), Math.round(r.lei), r.pct.toFixed(4), r.p.pop || '', r.p.pop ? r.loc.toFixed(1) : ''].join(',');
    })).join('\r\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + t], { type: 'text/csv;charset=utf-8' }));
    a.download = 'investitii_transport_' + stare.nivel + '_' + stare.an1 + '-' + stare.an2 + '.csv';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });

  var ia = function (n) { return fetch('../../data/' + n).then(function (r) { if (!r.ok) throw new Error(n + ': ' + r.status); return r.json(); }); };
  Promise.all([ia('investitii_uat.geojson'), ia('investitii_judete.geojson'), ia('investitii_regiuni.geojson'), ia('investitii_lucrari.json')]).then(function (r) {
    date = { uat: r[0], judete: r[1], regiuni: r[2] }; lucrari = r[3];
    var a = {};
    date.judete.features.forEach(function (f) { f.properties.v.forEach(function (x) { a[x[0]] = 1; }); });
    ani = Object.keys(a).map(Number).sort();
    stare.an1 = ani[0]; stare.an2 = ani[ani.length - 1];
    ['an1', 'an2'].forEach(function (id) { el(id).innerHTML = ani.map(function (x) { return '<option>' + x + '</option>'; }).join(''); });
    if (lucrari.fara_valoare.length) el('fara').textContent = 'Fără valoare în inventar, deci neincluse: AC ' + lucrari.fara_valoare.join(', ') + '.';
    dinAdresa(); tot();
  }).catch(function (e) { el('summary').innerHTML = '<div>Datele nu s-au putut încărca (' + esc(e.message) + ').</div>'; });
})();
