/* Solar Mason Pro Directory — menu, contact form, profile map, search. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var yr = $('yr'); if (yr) yr.textContent = new Date().getFullYear();

  var top = document.querySelector('.top');
  if (top) { var onS = function () { top.classList.toggle('scrolled', window.scrollY > 8); }; window.addEventListener('scroll', onS, { passive: true }); onS(); }
  Array.prototype.forEach.call(document.querySelectorAll('.nav a:not(.btn)'), function (a) { var h = a.getAttribute('href'); if (h === location.pathname || (h.length > 5 && h.split('/').length > 3 && location.pathname.indexOf(h) === 0)) a.setAttribute('aria-current', 'page'); });

  // ---- mobile menu
  var burger = document.querySelector('.burger'), nav = $('topnav');
  if (burger && nav) {
    var setMenu = function (open) { nav.classList.toggle('open', open); burger.setAttribute('aria-expanded', open ? 'true' : 'false'); burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); };
    burger.addEventListener('click', function () { setMenu(!nav.classList.contains('open')); });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') setMenu(false); });
  }

  // ---- contact form: opens the visitor's email app (nothing is stored here)
  var cf = $('cform');
  if (cf) cf.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var f = cf.elements, body = 'Name: ' + f.name.value + '\nEmail: ' + f.email.value + '\nPhone: ' + f.phone.value + '\n\n' + f.message.value;
    location.href = 'mailto:' + cf.dataset.mail + '?subject=' + encodeURIComponent('Pro Directory question from ' + f.name.value) + '&body=' + encodeURIComponent(body);
    $('cform-note').textContent = 'Your email app should now be open with the message ready to send. If nothing opened, email ' + cf.dataset.mail + ' directly.';
  });

  function loadLeaflet(cb) {
    if (window.L) return cb();
    var s = document.querySelector('script[src*="leaflet.js"]');
    if (!s) { s = document.createElement('script'); s.src = (window.PRO_BASE || (document.querySelector('link[href*="/assets/pro.css"]').getAttribute('href').split('/assets/')[0])) + '/assets/leaflet/leaflet.js'; document.head.appendChild(s); }
    s.addEventListener('load', cb); s.addEventListener('error', function () { cb(new Error('map')); });
  }
  function tiles(map) {
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
  }

  // ---- profile map (loads only when asked)
  var pm = $('pmap'), pb = $('pmap-btn');
  if (pm && pb) pb.addEventListener('click', function () {
    pb.disabled = true; pb.textContent = 'Loading map…';
    loadLeaflet(function (err) {
      if (err || !window.L) { pb.disabled = false; pb.textContent = 'Map could not load. Try again'; return; }
      pm.textContent = ''; pm.classList.add('on');
      var ll = [parseFloat(pm.dataset.lat), parseFloat(pm.dataset.lng)], map = L.map(pm, { scrollWheelZoom: false }).setView(ll, 13);
      tiles(map); L.marker(ll).addTo(map).bindPopup(document.createTextNode(pm.dataset.name)).openPopup();
    });
  });

  // ---- search
  var list = $('s-list'); if (!list) return;
  var PER = 12, D = null, rows = [], state = { q: '', loc: '', cat: '', state: '', rad: '25', sort: '', page: 1, me: null }, map = null, layer = null, mapOn = false;
  var form = document.querySelector('.sf'), count = $('s-count'), note = $('s-note'), pages = $('s-pages');
  var els = { cat: $('s-cat'), state: $('s-state'), rad: $('s-rad'), sort: $('s-sort') };
  var base = document.querySelector('link[href*="/assets/pro.css"]').getAttribute('href').split('/assets/')[0];

  function norm(s) { return (s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function miles(a, b, c, d) { var r = Math.PI / 180, x = (d - b) * r * Math.cos((a + c) * r / 2), y = (c - a) * r; return Math.sqrt(x * x + y * y) * 3958.8; }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function fmtPhone(t) { var d = t.replace(/\D/g, '').slice(-10); return d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : t; }
  function url(r) { return base + '/united-states/' + r[11] + '/' + D.cats[r[2]][0] + '/' + r[12] + '/'; }

  function readParams() {
    var p = new URLSearchParams(location.search);
    ['q', 'loc', 'cat', 'state', 'rad', 'sort'].forEach(function (k) { if (p.get(k) != null) state[k] = p.get(k); });
    state.page = Math.max(1, parseInt(p.get('page') || '1', 10) || 1);
  }
  function writeParams() {
    var p = new URLSearchParams();
    ['q', 'loc', 'cat', 'state', 'sort'].forEach(function (k) { if (state[k]) p.set(k, state[k]); });
    if (state.loc && state.rad !== '25') p.set('rad', state.rad);
    if (state.page > 1) p.set('page', state.page);
    var s = p.toString(); history.replaceState(null, '', location.pathname + (s ? '?' + s : ''));
  }
  function syncInputs() {
    form.elements.q.value = state.q; form.elements.loc.value = state.me ? 'My location' : state.loc;
    Object.keys(els).forEach(function (k) { els[k].value = state[k]; if (els[k].value !== state[k]) { state[k] = ''; els[k].value = ''; } });
    if (!els.rad.value) { els.rad.value = '25'; state.rad = '25'; }
  }

  // Work out what the location text means using the directory's own places.
  function resolveLoc(text) {
    var t = norm(text); if (!t) return null;
    var codes = D.states, st = null, k;
    for (k in codes) if (norm(codes[k]) === t || k.toLowerCase() === t) return { type: 'state', state: k, label: codes[k] };
    var zip = /^\d{5}$/.test(t) ? t : null, pts = [], i, r;
    if (zip) {
      for (i = 0; i < rows.length; i++) if (rows[i][5] === zip && rows[i][6] != null) pts.push(rows[i]);
      if (!pts.length) for (i = 0; i < rows.length; i++) if (rows[i][5].slice(0, 3) === zip.slice(0, 3) && rows[i][6] != null) pts.push(rows[i]);
      if (!pts.length) return { type: 'none' };
      return center(pts, 'ZIP ' + zip);
    }
    var parts = text.split(','), city = norm(parts[0]), tail = norm(parts.slice(1).join(' '));
    if (!tail) { var w = t.split(' '), last = w[w.length - 1]; if (w.length > 1 && codes[last.toUpperCase()]) { tail = last; city = w.slice(0, -1).join(' '); } }
    if (tail) for (k in codes) if (k.toLowerCase() === tail || norm(codes[k]) === tail) st = k;
    for (i = 0; i < rows.length; i++) { r = rows[i]; if (r[6] != null && norm(r[3]) === city && (!st || r[4] === st)) pts.push(r); }
    if (!pts.length) return { type: 'text', text: t };
    if (!st) { var by = {}; pts.forEach(function (r) { by[r[4]] = (by[r[4]] || 0) + 1; }); st = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; })[0]; pts = pts.filter(function (r) { return r[4] === st; }); }
    return center(pts, pts[0][3] + ', ' + st);
  }
  function center(pts, label) { var a = 0, b = 0; pts.forEach(function (r) { a += r[6]; b += r[7]; }); return { type: 'point', lat: a / pts.length, lng: b / pts.length, label: label }; }

  function run() {
    var q = norm(state.q), words = q ? q.split(' ') : [], out = [], i, r, place = state.me ? { type: 'point', lat: state.me[0], lng: state.me[1], label: 'your location' } : resolveLoc(state.loc), rad = parseFloat(state.rad) || 25, msg = '';
    // a keyword that is exactly a category name acts as the category filter
    var qcat = -1; if (q) D.cats.forEach(function (c, n) { if (norm(c[1]) === q || norm(c[2]) === q) qcat = n; });
    var catIdx = -1; if (state.cat) D.cats.forEach(function (c, n) { if (c[0] === state.cat) catIdx = n; });
    for (i = 0; i < rows.length; i++) {
      r = rows[i];
      if (catIdx >= 0 && r[2] !== catIdx) continue;
      if (state.state && r[4] !== state.state) continue;
      var score = 0;
      if (qcat >= 0) { if (r[2] !== qcat) continue; }
      else if (words.length) {
        var name = r._n, hay = r._h, ok = true, w;
        for (w = 0; w < words.length; w++) { if (hay.indexOf(words[w]) < 0) { ok = false; break; } if (name.indexOf(words[w]) >= 0) score += 2; }
        if (!ok) continue; if (name.indexOf(q) === 0) score += 5;
      }
      var d = null;
      if (place) {
        if (place.type === 'none') continue;
        if (place.type === 'state') { if (r[4] !== place.state) continue; }
        else if (place.type === 'text') { if (r._l.indexOf(place.text) < 0) continue; }
        else { if (r[6] == null) continue; d = miles(place.lat, place.lng, r[6], r[7]); if (d > rad) continue; }
      }
      out.push({ r: r, s: score, d: d, i: i });
    }
    var sort = state.sort; if (sort === 'near' && !(place && place.type === 'point')) { sort = ''; msg = 'Nearest first needs a place. Type a city or ZIP code, or press Use my location.'; }
    if (!sort && place && place.type === 'point') sort = 'near';
    out.sort(sort === 'az' ? function (a, b) { return a.r._n < b.r._n ? -1 : a.r._n > b.r._n ? 1 : 0; } : sort === 'za' ? function (a, b) { return a.r._n > b.r._n ? -1 : a.r._n < b.r._n ? 1 : 0; } :
      sort === 'near' ? function (a, b) { return a.d - b.d; } : function (a, b) { return (b.s - a.s) || (a.i - b.i); });
    if (place && place.type === 'none') msg = 'We have no pros listed near ZIP ' + state.loc + ' yet. Try a nearby city or the state name.';
    else if (place && place.type === 'point' && !out.length) msg = 'No matches within ' + rad + ' miles of ' + place.label + '. Try a wider distance.';
    else if (place && place.type === 'text' && !out.length) msg = 'We could not find "' + state.loc + '" in the directory. Try a city and state, such as Scranton, PA.';
    if (!out.length && !msg) msg = 'Nothing matches that search. Try fewer words, a different category, or press Clear to start over.';
    render(out, place, msg);
  }

  function render(out, place, msg) {
    var total = out.length, last = Math.max(1, Math.ceil(total / PER)); if (state.page > last) state.page = last;
    var from = (state.page - 1) * PER, slice = out.slice(from, from + PER);
    var where = place && place.type === 'point' ? ' within ' + state.rad + ' miles of ' + place.label : place && place.type === 'state' ? ' in ' + place.label : '';
    count.textContent = total ? 'Showing ' + (from + 1).toLocaleString() + ' – ' + (from + slice.length).toLocaleString() + ' of ' + total.toLocaleString() + ' results' + where : 'No results' + where;
    note.hidden = !msg; note.textContent = msg || '';
    list.textContent = '';
    slice.forEach(function (o) {
      var r = o.r, u = url(r), a = el('article', 'card'), av = el('a', 'card-av'); av.href = u; av.tabIndex = -1; av.setAttribute('aria-hidden', 'true');
      if (r[9]) { var im = el('img', 'av'); im.src = base + '/img/p/' + r[0] + '.webp'; im.alt = ''; im.width = 96; im.height = 96; im.loading = 'lazy'; av.appendChild(im); }
      else { var w = r[1].split(/[^A-Za-z0-9]+/).filter(Boolean); av.appendChild(el('span', 'av av-i', ((w[0] || 'S')[0] + (w[1] ? w[1][0] : '')).toUpperCase())); }
      var b = el('div', 'card-b'), h = el('h3'), ha = el('a', '', r[1]); ha.href = u; h.appendChild(ha); b.appendChild(h);
      var m = el('p', 'meta'); m.appendChild(el('span', 'pill', D.cats[r[2]][1])); m.appendChild(el('span', 'loc', r[3] + ', ' + r[4])); if (o.d != null) m.appendChild(el('span', 'dist', (o.d < 10 ? o.d.toFixed(1) : Math.round(o.d)) + ' mi away'));
      b.appendChild(m); b.appendChild(el('p', 'sum', r[10]));
      var acts = el('div', 'card-acts'), v = el('a', 'btn', 'View Listing'); v.href = u; acts.appendChild(v);
      if (r[8]) { var c = el('a', 'btn btn-line', 'Call ' + fmtPhone(r[8])); c.href = 'tel:' + r[8]; acts.appendChild(c); }
      b.appendChild(acts); a.appendChild(av); a.appendChild(b); list.appendChild(a);
    });
    pages.textContent = '';
    if (last > 1) {
      var add = function (label, p, cur, dis) { var bt = el('button', '', label); bt.type = 'button'; if (cur) bt.setAttribute('aria-current', 'page'); bt.disabled = !!dis; bt.setAttribute('aria-label', typeof label === 'number' ? 'Page ' + label : label === '‹' ? 'Previous page' : 'Next page'); bt.addEventListener('click', function () { state.page = p; writeParams(); run(); window.scrollTo({ top: $('s-count').getBoundingClientRect().top + window.scrollY - 90 }); }); pages.appendChild(bt); };
      add('‹', state.page - 1, false, state.page === 1);
      var shown = [1, last], n; for (n = state.page - 2; n <= state.page + 2; n++) if (n > 1 && n < last) shown.push(n);
      shown.sort(function (a, b) { return a - b; }).forEach(function (n, k, arr) { if (k && n - arr[k - 1] > 1) pages.appendChild(el('span', '', '…')); add(n, n, n === state.page); });
      add('›', state.page + 1, false, state.page === last);
    }
    if (mapOn) drawMap(slice);
    writeParams();
  }

  function drawMap(slice) {
    var box = $('s-mapbox');
    loadLeaflet(function (err) {
      if (err || !window.L) { note.hidden = false; note.textContent = 'The map could not load. The list below still works.'; box.hidden = true; mapOn = false; $('s-map').setAttribute('aria-pressed', 'false'); $('s-map').textContent = 'Show map'; return; }
      if (!map) { map = L.map(box).setView([39.5, -98.35], 4); tiles(map); layer = L.layerGroup().addTo(map); }
      layer.clearLayers(); var pts = [];
      slice.forEach(function (o) { var r = o.r; if (r[6] == null) return; var a = document.createElement('a'); a.href = url(r); a.textContent = r[1]; var d = document.createElement('div'); d.appendChild(a); d.appendChild(document.createElement('br')); d.appendChild(document.createTextNode(r[3] + ', ' + r[4])); L.marker([r[6], r[7]]).bindPopup(d).addTo(layer); pts.push([r[6], r[7]]); });
      map.invalidateSize(); if (pts.length) map.fitBounds(pts, { padding: [30, 30], maxZoom: 12 });
    });
  }

  function change() { state.page = 1; run(); }
  form.addEventListener('submit', function (ev) { ev.preventDefault(); state.q = form.elements.q.value.trim(); var l = form.elements.loc.value.trim(); if (l !== 'My location') { state.loc = l; state.me = null; } change(); });
  Object.keys(els).forEach(function (k) { els[k].addEventListener('change', function () { state[k] = els[k].value; change(); }); });
  $('s-clear').addEventListener('click', function () { state = { q: '', loc: '', cat: '', state: '', rad: '25', sort: '', page: 1, me: null }; syncInputs(); run(); });
  $('s-map').addEventListener('click', function () { mapOn = !mapOn; this.setAttribute('aria-pressed', mapOn ? 'true' : 'false'); this.textContent = mapOn ? 'Hide map' : 'Show map'; $('s-mapbox').hidden = !mapOn; if (mapOn) run(); });
  $('s-near').addEventListener('click', function () {
    var b = this; if (!navigator.geolocation) { note.hidden = false; note.textContent = 'This browser cannot share a location. Type a city or ZIP code instead.'; return; }
    b.disabled = true; b.textContent = 'Finding you…';
    navigator.geolocation.getCurrentPosition(function (pos) { b.disabled = false; b.textContent = 'Use my location'; state.me = [pos.coords.latitude, pos.coords.longitude]; state.loc = ''; syncInputs(); change(); },
      function () { b.disabled = false; b.textContent = 'Use my location'; note.hidden = false; note.textContent = 'Location was not shared. Type a city or ZIP code instead.'; }, { timeout: 10000, maximumAge: 600000 });
  });

  readParams();
  fetch(base + '/data/index.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
    D = d; rows = d.rows;
    rows.forEach(function (r) { r._n = norm(r[1]); r._l = norm(r[3] + ' ' + r[4] + ' ' + d.states[r[4]] + ' ' + r[5]); r._h = r._n + ' ' + norm(d.cats[r[2]][1]) + ' ' + norm(r[10]) + ' ' + r._l; });
    syncInputs(); run();
  }).catch(function () {
    count.textContent = 'The directory could not load.'; note.hidden = false; note.textContent = 'Check your connection and reload the page. You can also browse by category or state from the menu.';
  });
})();
