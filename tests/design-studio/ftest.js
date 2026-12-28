const CFG = require('./cfg.js');
const OUT = require('path').join(__dirname, 'out'); require('fs').mkdirSync(OUT, { recursive: true });
const { chromium } = require('playwright'); const fs = require('fs');
const URL = 'https://solarmason.com/calculators/design-studio/'; const L = (...a) => console.log(...a); const ADDR = process.argv[2] || CFG.flat;
(async () => { const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 1500, height: 950 } }); const p = await ctx.newPage();
  p.on('pageerror', e => L('[PAGEERROR]', e.message)); p.on('dialog', d => d.accept());
  await p.route(u => u.hostname === 'solarmason.com' && !/\.(png|jpg|webp|svg|ico|css|woff2?)$/.test(u.pathname), r => { const u = new (require('url').URL)(r.request().url()); let f = (process.env.SM_ROOT || require('path').resolve(__dirname, '../..')) + decodeURIComponent(u.pathname); if (f.endsWith('/')) f += 'index.html';
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ status: 200, contentType: f.endsWith('.js') ? 'application/javascript' : 'text/html; charset=utf-8', body: fs.readFileSync(f) }); return r.continue(); });
  const pv = []; p.on('request', q => { if (/pvwatts/.test(q.url())) { const u = new (require('url').URL)(q.url()); pv.push(['tilt', 'azimuth', 'array_type', 'gcr'].map(k => k[0] + '=' + u.searchParams.get(k)).join(' ')); } });
  const res = () => p.evaluate(() => { const r = DS_STATE.results; return { kw: +r.systemKw.toFixed(1), kwh: Math.round(r.annualProd), yield: Math.round(r.annualProd / r.systemKw), sub: document.getElementById('r-prod-sub').textContent, shade: r.mountInfo.shade && +r.mountInfo.shade.appliedLossPct.toFixed(1), flat: JSON.stringify(r.mountInfo.flat.map(d => [d.seg, d.system, d.active, +d.gcr.toFixed(2)])) }; });
  await p.goto(URL, { waitUntil: 'load' }); await p.waitForTimeout(2500);
  await p.evaluate(a => { DS_STATE.userViewPreference = '2d'; document.getElementById('ds-addr-input').value = a; return manualGeocode(); }, ADDR); await p.waitForTimeout(13000);
  const segs = await p.evaluate(() => DS_STATE.roofSegments.map((s, i) => ({ i, pitch: +s.pitchDeg.toFixed(1), az: Math.round(s.azimuthDeg), n: DS_STATE.allPanels.filter(q => q.segmentIndex === i).length })).filter(s => s.n > 0).sort((a, b) => b.n - a.n).slice(0, 8));
  L('top segments:', JSON.stringify(segs)); const flat = segs.filter(s => s.pitch <= 7); if (!flat.length) { L('no low-slope segment here'); await b.close(); return; }
  const T = flat[0].i; L('using segment', T + 1, JSON.stringify(flat[0]));
  await p.evaluate(() => { const n = DS_STATE.allPanels.filter(q => !q.isGround).length; applyTopNPanels(n); updateSystemStats(); }); 
  pv.length = 0; await p.evaluate(() => runDesignStudio()); await p.waitForTimeout(7000); L('=== as detected (flat on roof), all panels:', JSON.stringify(await res()), '| requests', pv.length);
  L('  readiness low-slope warning:', await p.evaluate(() => /low-slope/.test(document.getElementById('r-readiness').textContent)));
  for (const [sys, tilt, sb] of [['south', 10, 0], ['south', 10, 4], ['south', 20, 0], ['ew', 10, 0]]) {
    await p.evaluate(([T, sys, tilt, sb]) => { document.getElementById('ds-flat-sys-' + T).value = sys; document.getElementById('ds-flat-tilt-' + T).value = tilt; document.getElementById('ds-flat-setback-' + T).value = sb; applyFlatRoofDesign(T); }, [T, sys, tilt, sb]); await p.waitForTimeout(1500);
    L(`=== ${sys} ${tilt}° clearance ${sb} ft:`, await p.evaluate(T => JSON.stringify(DS_STATE.flatDesign[T], (k, v) => typeof v === 'number' ? +v.toFixed(2) : v), T), '| active', await p.evaluate(() => activeCountForMode()), '| slider max', await p.evaluate(() => document.getElementById('ds-slider').max));
    // geometry check: no two generated panels overlap
    L('  min centre distance between racks (m):', await p.evaluate(T => { const g = DS_STATE.allPanels.filter(q => q.flatRack && q.segmentIndex === T); let m = 1e9; const la = 111320, lo = 111320 * Math.cos(g[0].center.latitude * Math.PI / 180); for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) { const d = Math.hypot((g[i].center.latitude - g[j].center.latitude) * la, (g[i].center.longitude - g[j].center.longitude) * lo); if (d < m) m = d; } return +m.toFixed(2); }, T));
    pv.length = 0; await p.evaluate(() => runDesignStudio()); await p.waitForTimeout(7000); L('  ', JSON.stringify(await res()), '|', [...new Set(pv)].filter(x => /a=0/.test(x)).join(' ; '));
    if (sys === 'south' && tilt === 10 && sb === 0) await p.locator('#ds-map').screenshot({ path: 'flat_south.png' }).catch(e => L('shot', e.message));
    if (sys === 'ew') await p.locator('#ds-map').screenshot({ path: 'flat_ew.png' }).catch(e => L('shot', e.message));
  }
  L('  BOM flat line:', await p.evaluate(() => { const it = computeBOM().find ? null : null; const t = document.body.innerText; const i = t.indexOf('Ballasted flat-roof'); return i < 0 ? 'not in page text' : t.slice(i, i + 90); }));
  L('  segment card:', await p.evaluate(T => { const e = document.getElementById('ds-flat-sys-' + T); return e.closest('div[style]').parentElement.textContent.replace(/\s+/g, ' ').slice(-330); }, T));
  const [pop] = await Promise.all([ctx.waitForEvent('page', { timeout: 30000 }), p.evaluate(() => { DS_STATE._readinessAck = true; exportProposal(); })]); await pop.waitForTimeout(15000);
  const tx = (await pop.evaluate(() => document.body.innerText)).replace(/[ \t]+/g, ' '); let i = tx.indexOf('Production model'); L('  proposal:', tx.slice(i, i + 520).replace(/\n+/g, ' / ')); i = tx.indexOf('Ballasted'); L('  proposal BOM:', i < 0 ? 'MISSING' : tx.slice(i, i + 110).replace(/\n+/g, ' / ')); await pop.close();
  await p.evaluate(T => { document.getElementById('ds-flat-sys-' + T).value = 'flush'; applyFlatRoofDesign(T); }, T); await p.waitForTimeout(1200);
  L('=== back to as-detected: roof panels', await p.evaluate(() => DS_STATE.allPanels.filter(q => !q.isGround).length), 'racked left', await p.evaluate(() => DS_STATE.allPanels.filter(q => q.flatRack).length), 'active', await p.evaluate(() => activeCountForMode()));
  await b.close(); })();
