/* Harta autorizațiilor de construire MTI. Date: scripts/mt_harta.py → public/data/mt_autorizatii*.geojson */
(function () {
  'use strict';
  var DOMENII = [
    ['autostrăzi și drumuri expres', '#c0392b'],
    ['variante de ocolire și centuri', '#e08a1e'],
    ['drumuri naționale și alte drumuri', '#1f7a99'],
    ['feroviar', '#4b3f8f'],
    ['metrou și tramvai', '#b0509b'],
    ['naval', '#2a9d6f'],
    ['aerian', '#5c6470']
  ];
  var PRECIZII = [
    ['km', 'la poziția kilometrică, pe traseu'],
    ['obiect', 'la gara, portul, nodul sau clădirea numită'],
    ['tronson', 'la mijlocul lotului sau tronsonului'],
    ['localitate', 'aproximativ, lângă localitatea numită'],
    ['nelocalizată', 'textul nu spune unde']
  ];
  var CULOARE = {};
  DOMENII.forEach(function (d) { CULOARE[d[0]] = d[1]; });

  var el = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var fold = function (s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[–—]/g, '-').toLowerCase();
  };
  var data = function (s) { return /^\d{4}-/.test(s || '') ? s.split('-').reverse().join('.') : (s || ''); };
  var leg = function (u, t) {
    return /^https?:\/\//.test(u || '') ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + t + '</a>' : '';
  };

  var map = L.map('map', { zoomControl: false, preferCanvas: false });
  var acasa = function () { map.fitBounds([[43.6, 20.2], [48.3, 29.7]], { animate: false }); };
  acasa();
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.control.scale({ imperial: false }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, className: 'basemap',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map);
  var straLinii = L.layerGroup().addTo(map), straPuncte = L.layerGroup().addTo(map);

  var toate = [], linii = {}, stare = { ascuns: {}, an1: 0, an2: 0, q: '' }, selectie = [], ani = [];
  var marcaje = {};

  function filtreaza() {
    var cuvinte = fold(stare.q).replace(/\b(dn|dj|a) (?=\d)/g, '$1').split(/\s+/).filter(Boolean);
    return toate.filter(function (f) {
      var p = f.properties;
      if (p.an < stare.an1 || p.an > stare.an2 || stare.ascuns[p.domeniu]) return false;
      if (!el('aprox').checked && p.precizie === 'localitate') return false;
      return cuvinte.every(function (c) { return f._t.indexOf(c) >= 0; });
    });
  }

  function fisa(p) {
    var r = function (n, v) { return v ? '<tr><td>' + n + '</td><td>' + esc(v) + '</td></tr>' : ''; };
    var prec = PRECIZII.filter(function (x) { return x[0] === p.precizie; })[0];
    return '<div class="fisa"><h3>AC ' + esc(p.id) + ' · ' + esc(data(p.data)) + '</h3>' +
      '<span class="st" style="background:' + CULOARE[p.domeniu] + '">' + esc(p.domeniu) + '</span>' +
      '<p class="scop">' + esc(p.obiect) + '</p><table>' +
      r('Beneficiar', p.solicitant) + r('Amplasament', p.amplasament) + r('Valoare (lei, fără TVA)', p.valoare_lei) +
      r('Valabilitate', p.valabilitate) + r('Durata execuției', p.durata) + r('Poziția', prec && prec[1]) + '</table><p>' +
      [leg(p.pdf, 'Autorizația (PDF)'), leg(p.anexa, 'Anexa (PDF)'), leg(p.url, 'Pagina mt.ro')].filter(Boolean).join(' · ') +
      '</p></div>';
  }

  function deseneaza() {
    selectie = filtreaza();
    straLinii.clearLayers(); straPuncte.clearLayers(); marcaje = {};
    // autorizațiile din același loc (etape ale aceleiași lucrări) împart un singur cerc
    var grupuri = {};
    selectie.forEach(function (f) {
      var g = f.geometry;
      if (!g) return;
      (g.type === 'Point' ? [g.coordinates] : g.coordinates).forEach(function (c) {
        var k = c[0].toFixed(2) + ',' + c[1].toFixed(2) + f.properties.domeniu;
        var gr = grupuri[k] = grupuri[k] || { c: c, l: [], aprox: true };
        if (gr.l.indexOf(f) < 0) gr.l.push(f);
        if (f.properties.precizie !== 'localitate') gr.aprox = false;
      });
    });
    var cheie = {};
    Object.keys(grupuri).map(function (k) { return grupuri[k]; })
      .sort(function (a, b) { return b.l.length - a.l.length; })
      .forEach(function (gr) {
        gr.l.sort(function (a, b) { return a.properties.data < b.properties.data ? 1 : -1; });
        var n = gr.l.length, dom = gr.l[0].properties.domeniu, raza = 5 + 2.6 * Math.sqrt(n - 1);
        // domenii diferite în același punct: le decalăm puțin, ca să se vadă toate
        var loc = gr.c[0].toFixed(2) + ',' + gr.c[1].toFixed(2), i = cheie[loc] = (cheie[loc] || 0) + 1;
        var m = L.circleMarker([gr.c[1], gr.c[0] + (i - 1) * 0.008], {
          radius: raza, color: gr.aprox ? CULOARE[dom] : '#fff', weight: gr.aprox ? 1.5 : 1, dashArray: gr.aprox ? '3 3' : null,
          fillColor: CULOARE[dom], fillOpacity: gr.aprox ? 0.35 : 0.85
        });
        m.bindTooltip(n > 1 ? n + ' autorizații · ' + esc(dom) : 'AC ' + esc(gr.l[0].properties.id) + ' · ' + esc(gr.l[0].properties.obiect.slice(0, 90)));
        m.bindPopup(function () {
          return '<div class="pop">' + (n > 1 ? '<p class="cate"><b>' + n + ' autorizații aici</b></p>' : '') +
            gr.l.map(function (f) { return fisa(f.properties); }).join('') + '</div>';
        }, { maxWidth: 330, maxHeight: 340 });
        m.addTo(straPuncte);
        gr.l.forEach(function (f) { marcaje[f.properties.id] = marcaje[f.properties.id] || m; });
      });
    if (el('trasee').checked) {
      var vazute = {};
      selectie.forEach(function (f) {
        var g = linii[f.properties.id], k = g && JSON.stringify(g.coordinates);
        if (!g || vazute[k]) return;
        vazute[k] = 1;
        L.geoJSON(g, { interactive: false, style: { color: CULOARE[f.properties.domeniu], weight: 4, opacity: 0.55 } }).addTo(straLinii);
      });
    }
    rezumat();
    lista();
    scrieHash();
  }

  function rezumat() {
    var peHarta = selectie.filter(function (f) { return f.geometry; }).length;
    var aprox = selectie.filter(function (f) { return f.properties.precizie === 'localitate'; }).length;
    var tronson = selectie.filter(function (f) { return f.properties.precizie === 'tronson'; }).length;
    var t = function (v, n) { return '<div><b>' + v + '</b><small>' + n + '</small></div>'; };
    el('summary').innerHTML = t(selectie.length, 'autorizații în selecție') + t(peHarta, 'puse pe hartă') +
      t(tronson, 'la mijlocul tronsonului') + t(aprox, 'doar aproximativ');
    DOMENII.forEach(function (d) {
      var n = toate.filter(function (f) { return f.properties.domeniu === d[0] && f.properties.an >= stare.an1 && f.properties.an <= stare.an2; }).length;
      el('domenii').querySelector('[data-d="' + d[0] + '"] i').textContent = n;
    });
  }

  function lista() {
    el('nr').textContent = selectie.length;
    el('lista').tBodies[0].innerHTML = selectie.slice().sort(function (a, b) {
      return b.properties.an - a.properties.an || b.properties.nr - a.properties.nr;
    }).map(function (f) {
      var p = f.properties;
      return '<tr data-id="' + esc(p.id) + '" tabindex="0"' + (f.geometry ? '' : ' class="fara"') + '><td>' + esc(p.id) + '</td><td>' + esc(data(p.data)) +
        '</td><td><span class="sw" style="background:' + CULOARE[p.domeniu] + '"></span>' + esc(p.obiect.slice(0, 140)) + (p.obiect.length > 140 ? '…' : '') + '</td></tr>';
    }).join('') || '<tr><td colspan="3">Nicio autorizație nu corespunde filtrelor.</td></tr>';
  }

  function mergiLa(id) {
    var f = toate.filter(function (x) { return x.properties.id === id; })[0];
    if (!f) return;
    if (!f.geometry) { window.open(f.properties.url, '_blank', 'noopener'); return; }
    var g = L.geoJSON(linii[id] || f.geometry);
    map.fitBounds(g.getBounds().pad(0.2), { maxZoom: 12, animate: false });
    var c = f.geometry.type === 'Point' ? f.geometry.coordinates : f.geometry.coordinates[0];
    L.popup({ maxWidth: 330, maxHeight: 340 }).setLatLng([c[1], c[0]]).setContent('<div class="pop">' + fisa(f.properties) + '</div>').openOn(map);
  }

  function scrieHash() {
    var h = [];
    if (stare.an1 !== ani[0] || stare.an2 !== ani[ani.length - 1]) h.push('ani=' + stare.an1 + '-' + stare.an2);
    if (stare.q) h.push('q=' + encodeURIComponent(stare.q));
    var asc = DOMENII.map(function (d, i) { return stare.ascuns[d[0]] ? i : ''; }).filter(function (x) { return x !== ''; });
    if (asc.length) h.push('fara=' + asc.join('.'));
    history.replaceState(null, '', h.length ? '#' + h.join('&') : location.pathname + location.search);
  }

  function citesteHash() {
    location.hash.slice(1).split('&').forEach(function (x) {
      var k = x.split('=')[0], v = x.slice(k.length + 1);
      if (k === 'ani' && /^\d{4}-\d{4}$/.test(v)) {
        var a = v.split('-').map(Number);
        if (ani.indexOf(a[0]) >= 0 && ani.indexOf(a[1]) >= a[0] - ani[0]) { stare.an1 = a[0]; stare.an2 = a[1]; }
      }
      if (k === 'q') { try { stare.q = decodeURIComponent(v); } catch (e) { /* hash stricat */ } }
      if (k === 'fara') v.split('.').forEach(function (i) { if (DOMENII[i]) stare.ascuns[DOMENII[i][0]] = true; });
    });
  }

  function sincronizeaza() {
    el('an1').value = stare.an1; el('an2').value = stare.an2; el('q').value = stare.q;
    [].forEach.call(el('domenii').children, function (b) {
      var asc = !!stare.ascuns[b.getAttribute('data-d')];
      b.className = asc ? 'off' : ''; b.setAttribute('aria-pressed', String(!asc));
    });
  }

  function csv() {
    var col = ['id', 'data', 'domeniu', 'obiect', 'solicitant', 'amplasament', 'valabilitate', 'durata', 'precizie', 'lat', 'lon', 'pdf', 'anexa', 'url'];
    var rand = selectie.map(function (f) {
      var c = !f.geometry ? ['', ''] : f.geometry.type === 'Point' ? f.geometry.coordinates : f.geometry.coordinates[0];
      return col.map(function (k) {
        var v = k === 'lat' ? c[1] : k === 'lon' ? c[0] : f.properties[k];
        v = String(v == null ? '' : v);
        if (/^[=+@-]/.test(v) && isNaN(v)) v = "'" + v;
        return '"' + v.replace(/"/g, '""') + '"';
      }).join(',');
    });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + col.join(',') + '\r\n' + rand.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = 'autorizatii_mti.csv';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  function porneste(rez) {
    toate = rez[0].features;
    rez[1].features.forEach(function (f) { linii[f.properties.id] = f.geometry; });
    toate.forEach(function (f) {
      var p = f.properties;
      f._t = fold([p.id, p.obiect, p.solicitant, p.amplasament, p.domeniu].join(' '));
      f._t += ' ' + f._t.replace(/\b(dn|dj|a) (?=\d)/g, '$1');
      if (ani.indexOf(p.an) < 0) ani.push(p.an);
    });
    ani.sort();
    stare.an1 = ani[0]; stare.an2 = ani[ani.length - 1];
    el('perioada').textContent = stare.an1 + '–' + stare.an2;
    ['an1', 'an2'].forEach(function (id) {
      el(id).innerHTML = ani.map(function (a) { return '<option>' + a + '</option>'; }).join('');
    });
    el('domenii').innerHTML = DOMENII.map(function (d) {
      return '<button type="button" data-d="' + d[0] + '"><span class="sw" style="background:' + d[1] + '"></span>' + d[0] + ' <i></i></button>';
    }).join('');
    el('precizii').innerHTML = PRECIZII.map(function (x) {
      return '<tr><td>' + x[1] + '</td><td>' + toate.filter(function (f) { return f.properties.precizie === x[0]; }).length + '</td></tr>';
    }).join('');
    var fara = toate.filter(function (f) { return !f.geometry; });
    el('lipsa').innerHTML = fara.length ? 'Nelocalizate: ' + fara.map(function (f) { return leg(f.properties.url, 'AC ' + esc(f.properties.id)); }).join(', ') + '.' : '';
    citesteHash(); sincronizeaza(); deseneaza();
  }

  el('an1').onchange = function () { stare.an1 = +this.value; if (stare.an2 < stare.an1) stare.an2 = stare.an1; sincronizeaza(); deseneaza(); };
  el('an2').onchange = function () { stare.an2 = +this.value; if (stare.an1 > stare.an2) stare.an1 = stare.an2; sincronizeaza(); deseneaza(); };
  var ceas;
  el('q').oninput = function () { stare.q = this.value; clearTimeout(ceas); ceas = setTimeout(deseneaza, 200); };
  el('trasee').onchange = el('aprox').onchange = deseneaza;
  el('csv').onclick = csv;
  el('reset').onclick = function () {
    stare = { ascuns: {}, an1: ani[0], an2: ani[ani.length - 1], q: '' };
    el('trasee').checked = el('aprox').checked = true;
    sincronizeaza(); deseneaza(); map.closePopup(); acasa();
  };
  el('domenii').onclick = function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var d = b.getAttribute('data-d');
    stare.ascuns[d] = !stare.ascuns[d];
    sincronizeaza(); deseneaza();
  };
  var alege = function (e) {
    var tr = e.target.closest('tr[data-id]');
    if (tr && (e.type === 'click' || e.key === 'Enter')) mergiLa(tr.getAttribute('data-id'));
  };
  el('lista').addEventListener('click', alege);
  el('lista').addEventListener('keydown', alege);

  Promise.all(['mt_autorizatii.geojson', 'mt_autorizatii_trasee.geojson'].map(function (f) {
    return fetch('../data/' + f).then(function (r) { if (!r.ok) throw new Error(f + ': ' + r.status); return r.json(); });
  })).then(porneste).catch(function (e) {
    el('summary').innerHTML = '<p class="note">Datele nu au putut fi încărcate (' + esc(e.message) + ').</p>';
  });
}());
