/* Cum se deplasează locuitorii – rezultate agregate ale studiului O–D (data/od_detaliu.json, scripts/livabilitate_od.js). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var RAMP = ['#cde2fb', '#9ec5f4', '#6da7ec', '#3987e5', '#256abf', '#184f95', '#0d366b'];
  var MODES = [['car', 'Mașină', 'var(--car)'], ['pt', 'Transport public', 'var(--pt)'], ['walk', 'Pe jos', 'var(--walk)'], ['bike', 'Bicicletă', 'var(--bike)']];
  var SLOTS = ['< 5:00', '5:00', '5:30', '6:00', '6:30', '7:00', '7:30', '8:00', '8:30', '9:00', '9:30', '≥ 10:00'];
  var nf = function (x, d) { return x == null ? '–' : x.toLocaleString('ro-RO', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); };
  var D, zones, map, layers = {}, cur = 'ALL';
  var tip = $('tip');
  function showTip(e, html) { tip.innerHTML = html; tip.hidden = false; tip.style.left = (e.clientX + 12) + 'px'; tip.style.top = (e.clientY + 12) + 'px'; }
  function hideTip() { tip.hidden = true; }

  function hex2rgb(h) { return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }
  function color(t) {
    if (t == null) return '#e3e0d8';
    t = Math.max(0, Math.min(1, t)) * (RAMP.length - 1);
    var i = Math.min(RAMP.length - 2, Math.floor(t)), f = t - i, a = hex2rgb(RAMP[i]), b = hex2rgb(RAMP[i + 1]);
    return 'rgb(' + a.map(function (v, j) { return Math.round(v + (b[j] - v) * f); }).join(',') + ')';
  }
  function name(id) { return D.names[id] || id; }

  // „Toate” = suma grupurilor (destinațiile sub prag rămân la „altele”)
  function homeData(id) {
    if (id !== 'ALL') return D.homes.filter(function (h) { return h.id === id; })[0];
    var dest = {}, other = 0, n = 0;
    D.homes.forEach(function (h) { n += h.n; other += h.other; h.dest.forEach(function (d) { dest[d[0]] = (dest[d[0]] || 0) + d[1]; }); });
    return { id: 'ALL', n: n, dest: Object.keys(dest).map(function (k) { return [k, dest[k]]; }).sort(function (a, b) { return b[1] - a[1]; }),
      other: other, dep: D.city_dep, dep_med: D.city_dep_med, n_out: D.city_dep.reduce(function (s, x) { return s + x; }, 0) };
  }

  function render() {
    var h = homeData(cur);
    $('homeNote').textContent = cur === 'ALL' ? '' : nf(h.n) + ' deplasări de la ' + nf(h.part) + ' participanți' + (h.n < D.min_trips ? ' – eșantion mic, citiți cu prudență' : '');
    // indicatori
    var top = h.dest[0];
    var k = '<div><b>' + nf(h.n) + '</b><small>deplasări spre muncă / școală și înapoi</small></div>' +
      '<div><b>' + (top ? name(top[0]) : '–') + '</b><small>cea mai frecventă destinație' + (top ? ' (' + nf(top[1] / h.n * 100) + '%)' : '') + '</small></div>' +
      '<div><b>' + (h.dep_med || '–') + '</b><small>ora mediană de plecare spre muncă / școală</small></div>';
    if (h.car) k += '<div><b>' + nf(h.car.med) + ' / ' + nf(h.pt.med) + ' min</b><small>durata mediană cu mașina / cu transportul public</small></div>';
    $('kpis').innerHTML = k;
    // hartă
    var share = {}, mx = 0;
    h.dest.forEach(function (d) { share[d[0]] = d[1] / h.n; mx = Math.max(mx, d[1] / h.n); });
    Object.keys(layers).forEach(function (id) {
      var s = share[id];
      layers[id].setStyle({ fillColor: s ? color(s / (mx || 1)) : '#f1efe9', fillOpacity: s ? .8 : .35, color: id === cur ? '#15171a' : '#fff', weight: id === cur ? 3 : 1.2 });
      layers[id].unbindTooltip().bindTooltip(name(id) + (s ? ': ' + nf(s * 100, 1) + '%' : ': sub 5 deplasări sau niciuna'), { sticky: true });
    });
    // tabel destinații
    var tb = $('dest').tBodies[0]; tb.innerHTML = '';
    h.dest.concat(h.other ? [['__other', h.other]] : []).forEach(function (d) {
      var tr = document.createElement('tr'), p = d[1] / h.n * 100;
      tr.innerHTML = '<td>' + (d[0] === '__other' ? '<i>altele (sub 5 deplasări fiecare)</i>' : name(d[0])) + '</td><td>' + nf(d[1]) + '</td><td><span class="bar" style="width:' + Math.round(p * 1.2) + 'px"></span>' + nf(p, 1) + '</td>';
      tb.appendChild(tr);
    });
    depChart(h);
    Array.prototype.forEach.call($('homes').tBodies[0].rows, function (r) { r.className = r.dataset.id === cur ? 'sel' : ''; });
  }

  function depChart(h) {
    var svg = $('dep'), W = svg.clientWidth || 700, H = 230, L = 34, R = 8, T = 10, B = 28;
    var city = D.city_dep, ct = city.reduce(function (s, x) { return s + x; }, 0);
    var own = h.dep, ot = own ? own.reduce(function (s, x) { return s + x; }, 0) : 0;
    var cs = city.map(function (x) { return x / ct * 100; }), os = own ? own.map(function (x) { return x / ot * 100; }) : null;
    var mx = Math.max.apply(null, cs.concat(os || [])), y = function (v) { return T + (H - T - B) * (1 - v / (Math.ceil(mx / 5) * 5)); };
    var bw = (W - L - R) / SLOTS.length, s = '';
    for (var g = 0; g <= Math.ceil(mx / 5) * 5; g += 5) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(g) + '" y2="' + y(g) + '" stroke="#e6e1d6"/><text x="' + (L - 6) + '" y="' + (y(g) + 4) + '" text-anchor="end">' + g + '%</text>';
    SLOTS.forEach(function (lab, i) {
      var x = L + i * bw;
      if (os) s += '<rect x="' + (x + 3) + '" y="' + y(os[i]) + '" width="' + Math.max(1, bw - 6) + '" height="' + (y(0) - y(os[i])) + '" rx="3" fill="var(--car)" data-i="' + i + '"/>';
      s += '<rect x="' + x + '" y="' + T + '" width="' + bw + '" height="' + (H - T - B) + '" fill="transparent" data-i="' + i + '"/>';
      if (bw >= 34 || i % 2 === 1) s += '<text x="' + (x + bw / 2) + '" y="' + (H - 10) + '" text-anchor="middle">' + lab + '</text>';
    });
    s += '<polyline fill="none" stroke="#15171a" stroke-width="2" points="' + cs.map(function (v, i) { return (L + i * bw + bw / 2) + ',' + y(v); }).join(' ') + '"/>';
    if (!os) s += '<text x="' + (W / 2) + '" y="' + (T + 16) + '" text-anchor="middle">Prea puține plecări spre muncă / școală pentru zona aleasă (sub ' + D.min_trips + ')</text>';
    svg.innerHTML = s;
    svg.onmousemove = function (e) {
      var i = e.target.dataset && e.target.dataset.i; if (i == null) { hideTip(); return; }
      showTip(e, '<b>' + SLOTS[i] + (i > 0 && i < 11 ? '–' + SLOTS[+i + 1] : '') + '</b><br>' + (os ? (cur === 'ALL' ? '' : name(cur) + ': ' + nf(os[i], 1) + '% (' + own[i] + ')<br>') : '') + 'Toate: ' + nf(cs[i], 1) + '%');
    };
    svg.onmouseleave = hideTip;
  }

  function modesChart() {
    var svg = $('modes'), W = svg.clientWidth || 700, H = 260, L = 40, R = 8, T = 10, B = 30;
    var bands = D.bands, mx = 0;
    bands.forEach(function (b) { MODES.forEach(function (m) { if (b[m[0]].med != null) mx = Math.max(mx, b[m[0]].med); }); });
    var top = Math.ceil(mx / 20) * 20, y = function (v) { return T + (H - T - B) * (1 - v / top); }, gw = (W - L - R) / bands.length, bw = Math.min(26, (gw - 16) / 4), s = '';
    for (var g = 0; g <= top; g += 20) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(g) + '" y2="' + y(g) + '" stroke="#e6e1d6"/><text x="' + (L - 6) + '" y="' + (y(g) + 4) + '" text-anchor="end">' + g + '</text>';
    s += '<text x="' + (L + 4) + '" y="' + (T + 2) + '" dominant-baseline="hanging">minute</text>';
    bands.forEach(function (b, i) {
      var x0 = L + i * gw + (gw - bw * 4 - 6) / 2;
      MODES.forEach(function (m, j) {
        var v = b[m[0]];
        if (v.med == null) return;
        s += '<rect x="' + (x0 + j * (bw + 2)) + '" y="' + y(v.med) + '" width="' + bw + '" height="' + (y(0) - y(v.med)) + '" rx="3" fill="' + m[2] + '" data-b="' + i + '" data-m="' + j + '"/>';
      });
      s += '<text x="' + (L + i * gw + gw / 2) + '" y="' + (H - 10) + '" text-anchor="middle">' + b.from + (b.to ? '–' + b.to : '+') + ' km</text>';
    });
    svg.innerHTML = s;
    svg.onmousemove = function (e) {
      var d = e.target.dataset; if (!d || d.b == null) { hideTip(); return; }
      var b = bands[d.b], m = MODES[d.m], v = b[m[0]];
      showTip(e, '<b>' + m[1] + ', ' + b.from + (b.to ? '–' + b.to : '+') + ' km</b><br>' + nf(v.med) + ' min (mediana), ' + nf(v.spd, 1) + ' km/h în linie dreaptă<br>' + nf(v.n) + ' deplasări');
    };
    svg.onmouseleave = hideTip;
    var tb = $('bands').tBodies[0]; tb.innerHTML = '';
    bands.forEach(function (b) {
      var c = function (v) { return v.med == null ? '<span class="note">n=' + v.n + '</span>' : nf(v.med) + ' min <span class="note">· ' + nf(v.spd, 1) + ' km/h · n=' + v.n + '</span>'; };
      var r = b.car.med && b.pt.med ? nf(b.pt.med / b.car.med, 1) + '×' : '–';
      var tr = document.createElement('tr');
      tr.innerHTML = '<td>' + b.from + (b.to ? '–' + b.to : '+') + ' km</td><td>' + c(b.car) + '</td><td>' + c(b.pt) + '</td><td>' + c(b.walk) + '</td><td>' + c(b.bike) + '</td><td><b>' + r + '</b></td>';
      tb.appendChild(tr);
    });
  }

  function homesTable() {
    var tb = $('homes').tBodies[0]; tb.innerHTML = '';
    D.homes.slice().sort(function (a, b) {
      var ra = a.car.med && a.pt.med ? a.pt.med / a.car.med : -1, rb = b.car.med && b.pt.med ? b.pt.med / b.car.med : -1; return rb - ra;
    }).forEach(function (h) {
      var tr = document.createElement('tr'); tr.dataset.id = h.id; tr.style.cursor = 'pointer';
      var r = h.car.med && h.pt.med ? nf(h.pt.med / h.car.med, 1) + '×' : '–';
      tr.innerHTML = '<td>' + name(h.id) + '</td><td>' + nf(h.n) + '</td><td>' + (h.car.med == null ? '<span class="note">n=' + h.car.n + '</span>' : nf(h.car.med) + ' min') + '</td><td>' +
        (h.pt.med == null ? '<span class="note">n=' + h.pt.n + '</span>' : nf(h.pt.med) + ' min') + '</td><td><b>' + r + '</b></td><td>' + (h.dep_med || '–') + '</td>';
      tr.onclick = function () { setHome(h.id); window.scrollTo({ top: 0, behavior: 'smooth' }); };
      tb.appendChild(tr);
    });
  }

  function setHome(id) { cur = id; $('home').value = id; render(); try { history.replaceState(null, '', '#' + id); } catch (e) { /* fără istoric */ } }

  function init(d, z) {
    D = d; zones = z.features;
    $('status').textContent = 'Rezultate preliminare: ' + nf(D.homes.reduce(function (s, h) { return s + h.n; }, 0)) + ' deplasări spre muncă și școală și înapoi acasă, din ' + nf(D.bands.reduce(function (s, b) { return s + MODES.reduce(function (t, m) { return t + b[m[0]].n; }, 0); }, 0)) + ' deplasări valide. Eșantionul e voluntar și crește pe parcursul colectării.';
    Array.prototype.forEach.call(document.querySelectorAll('.mc'), function (e) { e.textContent = D.min_cell; });
    var sel = $('home');
    var opt = function (id, label) { var o = document.createElement('option'); o.value = id; o.textContent = label; return o; };
    sel.appendChild(opt('ALL', 'Toate zonele și comunele'));
    var g1 = document.createElement('optgroup'); g1.label = 'Zonele municipiului Iași';
    var g2 = document.createElement('optgroup'); g2.label = 'Comunele ZMI';
    D.homes.slice().sort(function (a, b) { return name(a.id).localeCompare(name(b.id), 'ro'); }).forEach(function (h) {
      (h.id.indexOf('IAS-') === 0 ? g1 : g2).appendChild(opt(h.id, name(h.id) + ' (' + h.n + ')'));
    });
    sel.appendChild(g1); sel.appendChild(g2);
    sel.onchange = function () { setHome(sel.value); };

    map = L.map('map', { zoomSnap: .25, scrollWheelZoom: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, className: 'basemap',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">contribuitorii OpenStreetMap</a>' }).addTo(map);
    var all = L.featureGroup().addTo(map);
    zones.forEach(function (f) {
      var l = L.geoJSON(f).getLayers()[0], id = f.properties.zone_id;
      l.on('click', function () { if (D.homes.some(function (h) { return h.id === id; })) setHome(id); });
      l.addTo(all); layers[id] = l;
    });
    map.fitBounds(all.getBounds(), { padding: [8, 8] });
    modesChart(); homesTable();
    var h = location.hash.slice(1);
    setHome(D.homes.some(function (x) { return x.id === h; }) ? h : 'ALL');
    $('foot').textContent = 'Date agregate generate la ' + new Date(D.generated).toLocaleString('ro-RO') + '.';
    var t; window.addEventListener('resize', function () { clearTimeout(t); t = setTimeout(function () { modesChart(); depChart(homeData(cur)); }, 150); });
  }

  Promise.all([fetch('data/od_detaliu.json').then(function (r) { if (!r.ok) throw 0; return r.json(); }), fetch('../data/iasi_17_zone_mva_mvi.geojson').then(function (r) { return r.json(); })])
    .then(function (a) { init(a[0], a[1]); })
    .catch(function () { $('status').textContent = 'Datele nu sunt încă generate (scripts/livabilitate_od.js).'; });
})();
