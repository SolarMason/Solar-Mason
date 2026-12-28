const CFG = require('./cfg.js');
const OUT = require('path').join(__dirname, 'out'); require('fs').mkdirSync(OUT, { recursive: true });
const { chromium } = require('playwright'); const fs = require('fs'); const L = (...a) => console.log(...a);
const CASE = process.argv[2] || 'micro';
(async () => { const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 1400, height: 900 } }); const p = await ctx.newPage(); p.on('pageerror', e => L('[PAGEERROR]', e.message)); p.on('dialog', d => d.accept());
  p.on('console', m => { if (m.type() === 'error' && !/favicon|ERR_FAILED|403|404/.test(m.text())) L('[console.error]', m.text().slice(0, 200)); });
  const route = r => { const u = new (require('url').URL)(r.request().url()); let f = (process.env.SM_ROOT || require('path').resolve(__dirname, '../..')) + decodeURIComponent(u.pathname); if (f.endsWith('/')) f += 'index.html';
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ status: 200, contentType: f.endsWith('.js') ? 'application/javascript' : 'text/html; charset=utf-8', body: fs.readFileSync(f) }); return r.continue(); };
  await ctx.route(u => u.hostname === 'solarmason.com' && !/\.(png|jpg|webp|svg|ico|css|woff2?)$/.test(u.pathname), route);
  await p.goto('https://solarmason.com/calculators/design-studio/', { waitUntil: 'load' }); await p.waitForTimeout(2000);
  const addr = CASE === 'flat' ? CFG.flat : CFG.home;
  await p.evaluate(a => { DS_STATE.userViewPreference = '2d'; document.getElementById('ds-addr-input').value = a; return manualGeocode(); }, addr); await p.waitForTimeout(12000);
  if (CASE === 'micro') await p.evaluate(() => { applyTopNPanels(24); updateSystemStats(); });
  if (CASE === 'string') await p.evaluate(() => { applyTopNPanels(30); setInverterType('string'); updateSystemStats(); });
  if (CASE === 'flat') await p.evaluate(() => { document.getElementById('ds-flat-sys-0').value = 'ew'; applyFlatRoofDesign(0); const fl = DS_STATE.allPanels.filter(q => q.flatRack).map(q => q.idx); DS_STATE.activePanels = new Set(fl.slice(0, 200)); if (typeof setCustomerClass === 'function') setCustomerClass('commercial'); document.getElementById('ds-mpu-voltage').value = '120/208'; document.getElementById('ds-mpu-existing').value = 800; onMpuChange(); renderPanels(); updateSystemStats(); });
  if (process.env.BAT) L('battery:', await p.evaluate(k => { const e = document.querySelector('#ds-bat-select, select[onchange="onBatteryChange()"]'); e.value = k; onBatteryChange(); return JSON.stringify([DS_STATE.batterySelection && DS_STATE.batterySelection.model, DS_STATE.batterySizing && DS_STATE.batterySizing.count]); }, process.env.BAT));
  if (process.env.LEN) await p.evaluate(v => { window.__len = v.split(','); }, process.env.LEN);
  if (CASE === 'ground') { await p.evaluate(() => setMountMode('ground')); await p.waitForTimeout(800); await p.evaluate(() => { const c = DS_STATE.coords; placeAvansArray({ latitude: c.lat - 0.00035, longitude: c.lng + 0.0002 }, 'AVANS_8'); setAvansType('AVANS_8'); setAvansType('AVANS_8'); const nr = _startNewRowSouthOf(_currentRowOrNew()); _deploySectionInRow(nr, 'AVANS_8', 0); _deploySectionInRow(nr, 'AVANS_8', 1); updateSystemStats(); }); }
  await p.waitForTimeout(800); await p.evaluate(() => runDesignStudio()); await p.waitForTimeout(9000);
  if (process.argv[3] !== 'blank') L('marks:', await p.evaluate(() => { const set = (id, v) => { const e = document.getElementById('ds-ps-' + id); e.value = v; }; set('contractor', 'Solar Mason'); set('license', 'PA000000'); set('cphone', '570-555-0100'); set('designer', 'N. Test'); set('parcel', '123-45-678'); set('ahj', 'City of Scranton'); set('frame', '2x6 rafters'); set('fspacing', '16'); psSaveForm();
    const c = psArrayCenter(), d = (dn, de) => ({ lat: c.lat + dn / 110540, lng: c.lng + de / (111320 * Math.cos(c.lat * Math.PI / 180)) });
    if (!psMapReady()) return 'map not ready'; psSetMarker('meter', d(-9, -12)); psSetMarker('disc', d(-9, -11.4)); psSetMarker('panel', d(-8, -10)); psSetMarker('inv', d(-7, -9));
    DS_STATE._psParcelPts = [d(22, -20), d(22, 24), d(-26, 24), d(-26, -20)]; psFinishParcel();
    return document.getElementById('ds-ps-mapmsg').textContent + ' | ' + document.getElementById('ds-ps-progress').textContent + ' | len ' + document.getElementById('ds-ps-len-array').value + '/' + document.getElementById('ds-ps-len-service').value; }));
  L('card visible:', await p.evaluate(() => getComputedStyle(document.getElementById('ds-planset-card')).display), '| mpu pv breaker:', await p.evaluate(() => DS_STATE.mpu.result && DS_STATE.mpu.result.pvBreakerAmps));
  if (process.env.LEN) await p.evaluate(v => { const q = v.split(','); document.getElementById('ds-ps-len-array').value = q[0]; document.getElementById('ds-ps-len-service').value = q[1]; }, process.env.LEN);
  const [pop] = await Promise.all([ctx.waitForEvent('page', { timeout: 60000 }), p.evaluate(() => openPlanSet())]);
  await pop.waitForSelector('.pg svg', { timeout: 60000 }); await pop.waitForTimeout(4000);
  L('msg:', await p.evaluate(() => document.getElementById('ds-planset-msg').textContent)); L('aerial:', await p.evaluate(() => { const a = SMPlanSet.last.site.aerial; return JSON.stringify({ z: a.z, err: a.error, url: a.url, len: a.data && a.data.length, head: a.data && a.data.slice(0, 30) }); }));
  const info = await p.evaluate(() => { const r = SMPlanSet.last, E = r.E; return { n: r.D.n, kw: +r.D.kw.toFixed(2), T: [+r.T0.low.toFixed(1), +r.T0.high.toFixed(1), r.T0.recordLow && +r.T0.recordLow.toFixed(1), r.T0.years, !!r.T0.fallback], inv: E.inverter.label, Itot: +E.Itot.toFixed(1), pvOcpd: E.pvOcpd, ic: E.interconnect.method, groups: E.groups.map(g => g.id + ':' + g.n).join(' '), combiner: E.combiner && E.combiner.label,
    circuits: E.circuits.map(c => `${c.tag}| ${c.I.toFixed(1)}A ocpd ${c.ocpd} | ${c.wire} | egc ${c.egc} | ${c.conduit} | vd ${isFinite(c.vd) ? c.vd.toFixed(2) : '-'}%`), checks: E.checks.map(c => `${c.pass === null ? '??' : c.pass ? 'OK' : 'XX'} ${c.name}: ${c.value} / ${c.limit}`), notes: E.notes, assume: E.assumptions.length,
    site: { src: r.site.source, outlines: r.site.outlines.map(o => o.pts.length + 'pts/' + Math.round(o.area) + 'm2'), obstructions: r.site.obstructions.map(o => (o.e1 - o.e0).toFixed(1) + 'x' + (o.n1 - o.n0).toFixed(1) + 'm h' + o.h.toFixed(1)), overlaps: r.site.overlaps, err: r.site.error }, struct: r.ST.rows.map(x => x.join(' | ').slice(0, 260)) }; });
  L('circuits:', await p.evaluate(() => SMPlanSet.last.E.circuits.map(c => c.tag + ':' + (c.wire || '').replace(/ Cu.*/, '') + ' g' + c.egc + ' ' + c.len + 'ft ' + (isFinite(c.vd) ? c.vd.toFixed(2) + '%' : '-') + (c.base ? ' (was #' + c.base + ' ' + c.baseVd.toFixed(2) + '%)' : '')).join(' | ') + ' || total ' + SMPlanSet.last.E.vdTotal.toFixed(2) + '% ocpd ' + SMPlanSet.last.E.pvOcpd + ' ' + SMPlanSet.last.E.interconnect.method + (SMPlanSet.last.E.battery ? ' || BAT ' + JSON.stringify({ l: SMPlanSet.last.E.battery.label, dc: SMPlanSet.last.E.battery.dc, I: SMPlanSet.last.E.battery.I, o: SMPlanSet.last.E.battery.ocpd, comb: SMPlanSet.last.E.combiner && SMPlanSet.last.E.combiner.label }) : '')));
  L('fails:', await p.evaluate(() => (SMPlanSet.last.E.checks.filter(c => c.pass === false).map(c => c.name + ' = ' + c.value).join(' ; ') || 'none') + ' | notes: ' + (SMPlanSet.last.E.notes.join(' ; ').slice(0, 300) || 'none')));
  L('sheets:', await p.evaluate(() => SMPlanSet.last.index.map(i => i[0]).join(' ')), '| missing:', await p.evaluate(() => SMPlanSet.last.missing.join(', ') || 'none'));
  L('planes:', await p.evaluate(() => JSON.stringify(SMPlanSet.last.site.planes.map(q => ['roof ' + (q.seg + 1), q.n, +(q.clearM / 0.0254).toFixed(0) + ' in', q.pitch.toFixed(0) + '°'])) + ' coverage ' + (SMPlanSet.last.site.coverage * 100).toFixed(0) + '%'));
  L('datasheets:', await p.evaluate(() => JSON.stringify(SMPlanSet.last.ds.list.map(i => [i.label.slice(0, 40), i.error || 'ok'])) + ' pages ' + SMPlanSet.last.ds.pages.length));
  if (process.argv[4] === 'full') L(JSON.stringify(info, null, 1));
  const svgs = await pop.evaluate(() => [...document.querySelectorAll('.pg svg')].map(s => new XMLSerializer().serializeToString(s)));
  svgs.forEach((s, i) => fs.writeFileSync(`${OUT}/${CASE}-${i}.svg`, s));
  const pgs = await pop.$$('.pg'); await pop.setViewportSize({ width: 1700, height: 1100 }); for (let i = 0; i < pgs.length; i++) await pgs[i].screenshot({ path: `${OUT}/${CASE}-${i}.png` });
  // well-formedness of each SVG
  L('svg parse errors:', await pop.evaluate(() => [...document.querySelectorAll('.pg svg')].map(s => new DOMParser().parseFromString(new XMLSerializer().serializeToString(s), 'image/svg+xml').querySelector('parsererror') ? 1 : 0).join('')));
  await b.close(); })();
