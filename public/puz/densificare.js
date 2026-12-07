/* Densificarea cartierelor prin PUZ-uri: harta celor 17 zone MVA–MVI colorată după creșterea populației, lista
 * zonelor, tabelul și cartierele OSM. Date: ../data/puz_densificare.json (scripts/puz_densificare.py) și conturul
 * zonelor (../data/iasi_17_zone_mva_mvi.geojson). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (v) { return v === null || v === undefined ? '–' : Math.round(v).toLocaleString('ro-RO'); };
  var pc = function (v) {
    return v === null || v === undefined ? '–' : (v < 10 ? v.toLocaleString('ro-RO', { maximumFractionDigits: 1 }) : Math.round(v).toLocaleString('ro-RO')) + '%';
  };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var short = function (n) { return String(n).split(' – ')[0]; };
  var M = {
    pr: { k: 'crestere_realist_pct', add: 'locuitori_realist', l: 'creștere realist', p: 1 },
    pm: { k: 'crestere_maxim_pct', add: 'locuitori_maxim', l: 'creștere maxim', p: 1 },
    p21: { k: 'crestere_din_2021_pct', add: 'locuitori_din_2021', l: 'creștere din PUZ 2021–2026', p: 1 },
    lr: { k: 'locuitori_realist', add: 'locuitori_realist', l: 'locuitori noi', p: 0 }
  };
  var STOPS = [[59, 79, 216], [79, 193, 198], [247, 228, 99], [232, 69, 44]];
  var col = function (t) {
    t = Math.max(0, Math.min(1, t)) * 3;
    var i = Math.min(2, Math.floor(t)), f = t - i, a = STOPS[i], b = STOPS[i + 1];
    return 'rgb(' + a.map(function (x, j) { return Math.round(x + (b[j] - x) * f); }).join(',') + ')';
  };
  var metric = 'pr', sel = 'IAS-Z10', Z = [], T = {}, META = {}, box = $('map');
  var val = function (z) { return z[M[metric].k]; };
  var vmax = function () { return Math.max.apply(null, Z.map(function (z) { return val(z) || 0; })); };
  var show = function (v) { return M[metric].p ? '+' + pc(v) : fmt(v); };

  function rings(g) {
    var polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    return polys.map(function (p) { return p[0]; });
  }

  // proiecție echirectangulară, potrivită în cutie
  var X0, X1, Y0, Y1, kx = Math.cos(47.16 * Math.PI / 180);
  function draw() {
    var W = box.clientWidth, H = box.clientHeight, m = 10;
    if (!W || !H) return;
    var s = Math.min((W - 2 * m) / (X1 - X0), (H - 2 * m) / (Y1 - Y0));
    var ox = (W - (X1 - X0) * s) / 2, oy = (H - (Y1 - Y0) * s) / 2;
    var P = function (p) { return [ox + (p[0] * kx - X0) * s, oy + (Y1 - p[1]) * s]; };
    var mx = vmax(), paths = '', labels = '';
    Z.forEach(function (z) {
      var d = z.r.map(function (r) { return 'M' + r.map(function (p) { var q = P(p); return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join('L') + 'Z'; }).join('');
      var v = val(z);
      paths += '<path class="zone' + (z.id === sel ? ' sel' : '') + '" data-id="' + esc(z.id) + '" d="' + d + '" fill="' +
        (v === null || v === undefined ? '#2a3566' : col(v / mx)) + '"><title>' + esc(z.nume) + ': ' + esc(show(v)) + '</title></path>';
      if (!z.eticheta) return;
      var xs = z.r[0].map(function (p) { return P(p)[0]; }), wpx = Math.max.apply(null, xs) - Math.min.apply(null, xs), c = P(z.eticheta);
      if (wpx > 95) labels += '<text x="' + c[0].toFixed(1) + '" y="' + (c[1] - 8).toFixed(1) + '" text-anchor="middle">' + esc(short(z.nume)) + '</text>';
      labels += '<text class="v" x="' + c[0].toFixed(1) + '" y="' + (c[1] + (wpx > 95 ? 9 : 4)).toFixed(1) + '" text-anchor="middle">' + esc(show(v)) + '</text>';
    });
    box.innerHTML = '<svg role="img">' + paths + labels + '</svg>';
    Array.prototype.forEach.call(box.querySelectorAll('.zone'), function (el) { el.addEventListener('click', function () { select(el.getAttribute('data-id')); }); });
    $('legmax').textContent = show(mx) + (M[metric].p ? '' : ' locuitori');
  }

  function info() {
    var z = Z.filter(function (x) { return x.id === sel; })[0];
    if (!z) return;
    $('info').innerHTML = '<b>' + esc(z.nume) + '</b> · ' + z.puz + ' PUZ-uri aprobate<div class="g">' +
      '<span>Locuitori noi: <strong>' + fmt(z.locuitori_realist) + '</strong> (maxim ' + fmt(z.locuitori_maxim) + ')</span>' +
      '<span>Populație existentă: <strong>' + fmt(z.populatie_existenta) + '</strong></span>' +
      '<span>Creștere: <strong>+' + pc(z.crestere_realist_pct) + '</strong> (din 2021: +' + pc(z.crestere_din_2021_pct) + ')</span>' +
      '<span>Autoturisme vârf: <strong>' + fmt(z.auto_varf) + '</strong></span>' +
      '<span>Locuri de muncă: <strong>' + fmt(z.locuri_munca) + '</strong></span>' +
      '<span>Cu tramvai ≤ 800 m: <strong>' + pc(z.tramvai_800m_pct) + '</strong></span></div>';
  }

  function rank() {
    var add = M[metric].add, mv = vmax();
    var L = Z.slice().sort(function (a, b) { return (val(b) || 0) - (val(a) || 0); });
    var big = Math.max.apply(null, Z.map(function (z) { return (z.populatie_existenta || 0) + (z[add] || 0); }));
    $('rankh').textContent = 'Zonele ordonate după ' + M[metric].l;
    $('rank').innerHTML = L.map(function (z) {
      return '<div class="row' + (z.id === sel ? ' sel' : '') + '" data-id="' + esc(z.id) + '"><span class="nm" title="' + esc(z.nume) + '">' + esc(short(z.nume)) + '</span>' +
        '<span class="trk"><i class="old" style="width:' + (100 * (z.populatie_existenta || 0) / big).toFixed(2) + '%"></i><i style="width:' +
        (100 * (z[add] || 0) / big).toFixed(2) + '%;background:' + col((val(z) || 0) / mv) + '"></i></span>' +
        '<span class="pct">' + esc(show(val(z))) + '</span></div>';
    }).join('');
    Array.prototype.forEach.call(document.querySelectorAll('#rank .row'), function (r) { r.addEventListener('click', function () { select(r.getAttribute('data-id')); }); });
  }

  function select(id) { sel = id; draw(); info(); rank(); }

  function table() {
    var cols = [['Zonă', function (z) { return esc(z.nume); }], ['PUZ', function (z) { return z.puz; }],
      ['Locuitori noi', function (z) { return fmt(z.locuitori_realist); }], ['Populație existentă', function (z) { return fmt(z.populatie_existenta); }],
      ['Creștere realist', function (z) { return '+' + pc(z.crestere_realist_pct); }], ['Creștere maxim', function (z) { return '+' + pc(z.crestere_maxim_pct); }],
      ['Din PUZ 2021–2026', function (z) { return '+' + pc(z.crestere_din_2021_pct); }], ['Autoturisme vârf', function (z) { return fmt(z.auto_varf); }],
      ['Tramvai ≤ 800 m', function (z) { return pc(z.tramvai_800m_pct); }]];
    var rows = Z.slice().sort(function (a, b) { return b.locuitori_realist - a.locuitori_realist; });
    var tot = Object.assign({ nume: 'Municipiul Iași' }, T);
    var tr = function (z) { return '<tr>' + cols.map(function (c) { return '<td data-l="' + c[0] + '">' + c[1](z) + '</td>'; }).join('') + '</tr>'; };
    $('tbl').innerHTML = '<thead><tr>' + cols.map(function (c) { return '<th>' + c[0] + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(tr).join('') + '</tbody><tfoot>' + tr(tot) + '</tfoot>';
  }

  function osm(list) {
    var om = Math.max.apply(null, list.map(function (o) { return o.locuitori_maxim; }));
    $('osm').innerHTML = list.map(function (o) {
      return '<div class="row"><span class="nm">' + esc(o.cartier) + '<small>' + esc(short(o.zona)) + '</small></span>' +
        '<span class="trk"><i style="width:' + (100 * o.locuitori_realist / om).toFixed(2) + '%;background:#f7e463"></i><i style="width:' +
        (100 * (o.locuitori_maxim - o.locuitori_realist) / om).toFixed(2) + '%;background:rgba(247,228,99,.35)"></i></span>' +
        '<span class="pct">' + fmt(o.locuitori_realist) + '</span></div>';
    }).join('');
    if (list.length) $('osmh').textContent = 'Pe cartierele OpenStreetMap, ' + list.filter(function (o) { return o.cartier.charAt(0) !== '('; })[0].cartier + ' concentrează cea mai mare creștere';
  }

  Promise.all([
    fetch('../data/puz_densificare.json').then(function (r) { if (!r.ok) throw new Error('puz_densificare.json: ' + r.status); return r.json(); }),
    fetch('../data/iasi_17_zone_mva_mvi.geojson').then(function (r) { if (!r.ok) throw new Error('zone: ' + r.status); return r.json(); })
  ]).then(function (res) {
    var d = res[0], geo = {};
    res[1].features.forEach(function (f) { geo[f.properties.zone_id] = rings(f.geometry); });
    META = d.metadata; T = d.municipiu;
    Z = d.zone.filter(function (z) { return geo[z.id]; }).map(function (z) { z.r = geo[z.id]; return z; });
    var all = [].concat.apply([], [].concat.apply([], Z.map(function (z) { return z.r; })));
    X0 = Math.min.apply(null, all.map(function (p) { return p[0]; })) * kx; X1 = Math.max.apply(null, all.map(function (p) { return p[0]; })) * kx;
    Y0 = Math.min.apply(null, all.map(function (p) { return p[1]; })); Y1 = Math.max.apply(null, all.map(function (p) { return p[1]; }));

    var top = Z.slice().sort(function (a, b) { return (b.crestere_realist_pct || 0) - (a.crestere_realist_pct || 0); });
    var notram = Z.filter(function (z) { return z.locuitori_realist > 1000 && z.tramvai_800m_pct !== null && z.tramvai_800m_pct < 10; }).map(function (z) { return short(z.nume); });
    $('h1').textContent = short(top[0].nume) + ' și ' + short(top[1].nume) + ' își ' + (top[1].crestere_realist_pct >= 100 ? 'dublează' : 'cresc puternic') + ' populația prin PUZ-uri';
    $('lede').textContent = 'PUZ-urile aprobate de Consiliul Local Iași din 2016 permit, în scenariul realist, aproximativ ' + fmt(T.locuitori_realist) +
      ' de locuitori noi (+' + pc(T.crestere_realist_pct) + ' față de RPL 2021). Creșterea se strânge în câteva cartiere de la margine' +
      (notram.length ? ', iar ' + (notram.length > 1 ? notram.slice(0, -1).join(', ') + ' și ' + notram[notram.length - 1] : notram[0]) + ' cresc aproape fără tramvai.' : '.');
    $('kpis').innerHTML = [
      [fmt(T.locuitori_realist), 'locuitori noi, scenariul realist: +' + pc(T.crestere_realist_pct) + ' față de RPL 2021'],
      [fmt(T.locuitori_maxim), 'în scenariul maxim (CUT integral): +' + pc(T.crestere_maxim_pct)],
      [fmt(T.auto_varf), 'autoturisme în plus în ora de vârf a dimineții (RPL)'],
      [pc(META.tramvai_800m_pct_municipiu), 'din locuitorii noi au tramvai sau tren la ≤ 800 m pe jos']
    ].map(function (k) { return '<div class="kpi"><b>' + esc(k[0]) + '</b><span>' + esc(k[1]) + '</span></div>'; }).join('');
    $('foot2').textContent = 'Bara plină e scenariul realist, cea deschisă adaugă scenariul maxim. Totalul municipal include doar PUZ-urile localizate (' +
      fmt(T.puz) + '); harta PUZ mai numără și câteva PUZ-uri nelocalizate.';

    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) {
      b.addEventListener('click', function () {
        metric = b.getAttribute('data-m');
        Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        draw(); rank();
      });
    });
    new ResizeObserver(draw).observe(box);
    table(); osm(d.cartiere_osm); info(); rank(); draw();
  }).catch(function (e) {
    $('lede').textContent = 'Datele nu s-au putut încărca (' + e.message + ').';
  });
})();
