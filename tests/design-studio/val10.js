const CFG = require('./cfg.js');
const OUT = require('path').join(__dirname, 'out'); require('fs').mkdirSync(OUT, { recursive: true });
const { chromium } = require('playwright'); const fs = require('fs');
const URL = 'https://solarmason.com/calculators/design-studio/';
const SITES = CFG.sites;
(async () => { const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 1400, height: 900 } }); const out = [];
  for (const [kind, addr] of SITES) { const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
    await p.route(u => u.hostname === 'solarmason.com' && !/\.(png|jpg|webp|svg|ico|css|woff2?)$/.test(u.pathname), r => { const u = new (require('url').URL)(r.request().url()); let f = (process.env.SM_ROOT || require('path').resolve(__dirname, '../..')) + decodeURIComponent(u.pathname); if (f.endsWith('/')) f += 'index.html';
      if (fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ status: 200, contentType: f.endsWith('.js') ? 'application/javascript' : 'text/html; charset=utf-8', body: fs.readFileSync(f) }); return r.continue(); });
    try { await p.goto(URL, { waitUntil: 'load' }); await p.waitForTimeout(2000);
      await p.evaluate(a => { DS_STATE.userViewPreference = '2d'; document.getElementById('ds-addr-input').value = a; return manualGeocode(); }, addr); await p.waitForTimeout(12000);
      const n = await p.evaluate(() => activeCountForMode());
      if (!n) { out.push({ kind, addr, note: 'no Google roof data' }); await p.close(); continue; }
      await p.evaluate(() => runDesignStudio()); await p.waitForTimeout(kind === 'business' ? 9000 : 6000);
      const r = await p.evaluate(async () => { const R = DS_STATE.results, losses = parseFloat(document.getElementById('ds-losses').value), pw = parseFloat(document.getElementById('ds-panel-w').value);
        // independent check 1: every active panel at its exact plane angles (2° rounding), straight from NREL, no bucketing, no shade
        const groups = new Map(); let gKwh = 0, cnt = 0;
        for (const q of DS_STATE.allPanels) { if (q.isGround || !DS_STATE.activePanels.has(q.idx)) continue; const a = getPanelAngles(q); const k = Math.round(a.tilt / 2) * 2 + '_' + (Math.round(a.azimuth / 2) * 2) % 360; groups.set(k, (groups.get(k) || 0) + 1); gKwh += q.yearlyEnergyDcKwh || 0; cnt++; }
        let direct = 0, calls = 0;
        for (const [k, c] of groups) { const [t, az] = k.split('_').map(Number); const u = 'https://developer.nlr.gov/api/pvwatts/v8.json?' + new URLSearchParams({ api_key: DS_CONFIG.NREL_API_KEY, lat: DS_STATE.coords.lat, lon: DS_STATE.coords.lng, system_capacity: 1, azimuth: az, tilt: t, array_type: 1, module_type: 1, losses, timeframe: 'monthly' });
          let d = null; for (let i = 0; i < 3 && !d; i++) { try { const x = await (await fetch(u)).json(); if (x.outputs) d = x; } catch (e) {} if (!d) await new Promise(r => setTimeout(r, 2000)); } calls++; if (d) direct += d.outputs.ac_annual * c * pw / 1000; else direct = NaN; await new Promise(r => setTimeout(r, 120)); }
        // independent check 2: Google's own per-panel yearly energy (its own sun + shade model), converted to AC with the same losses
        const google = gKwh * (pw / (DS_STATE.googlePanelW || 400)) * (1 - losses / 100);
        const sh = R.mountInfo.shade; return { panels: cnt, kw: +R.systemKw.toFixed(1), planes: groups.size, calls, program: Math.round(R.annualProd), source: R.productionSource, shadeApplied: sh ? +sh.appliedLossPct.toFixed(1) : null, shadeRaw: sh ? +sh.rawLossPct.toFixed(1) : null,
          programUnshaded: Math.round(R.annualProd / (1 - (sh ? sh.appliedLossPct : 0) / 100)), nrelDirect: Math.round(direct), google: Math.round(google), lowSlope: DS_STATE.roofSegments.filter((s, i) => isLowSlopeSegment(i) && DS_STATE.allPanels.some(q => q.segmentIndex === i && DS_STATE.activePanels.has(q.idx))).length, utility: DS_STATE.site && DS_STATE.site.utility && DS_STATE.site.utility.name, found: DS_STATE.address }; });
      out.push(Object.assign({ kind, addr, errs: errs.length }, r)); console.log(JSON.stringify(out[out.length - 1]));
    } catch (e) { out.push({ kind, addr, note: 'ERR ' + e.message.slice(0, 100) }); console.log(JSON.stringify(out[out.length - 1])); }
    await p.close(); }
  fs.writeFileSync(OUT + '/val10.json', JSON.stringify(out, null, 1)); await b.close(); })();
