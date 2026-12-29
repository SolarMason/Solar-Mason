const CFG = require('./cfg.js');
const OUT = require('path').join(__dirname, 'out'); require('fs').mkdirSync(OUT, { recursive: true });
const { chromium } = require('playwright'); const fs = require('fs'); const L = (...a) => console.log(...a);
(async () => { const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 1500, height: 950 } }); const p = await ctx.newPage(); p.on('pageerror', e => L('[PAGEERROR]', e.message)); p.on('dialog', d => d.accept());
  await ctx.route(u => u.hostname === 'solarmason.com' && !/\.(png|jpg|webp|svg|ico|css|woff2?)$/.test(u.pathname), r => { const u = new (require('url').URL)(r.request().url()); let f = (process.env.SM_ROOT || require('path').resolve(__dirname, '../..')) + decodeURIComponent(u.pathname); if (f.endsWith('/')) f += 'index.html'; if (fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ status: 200, contentType: f.endsWith('.js') ? 'application/javascript' : 'text/html; charset=utf-8', body: fs.readFileSync(f) }); return r.continue(); });
  await p.goto('https://solarmason.com/calculators/design-studio/', { waitUntil: 'load' }); await p.waitForTimeout(2000);
  L('before address:', await p.evaluate(() => { psPlace('meter'); return document.getElementById('ds-ps-mapmsg').textContent; }));
  await p.evaluate(a => { DS_STATE.userViewPreference = '2d'; document.getElementById('ds-addr-input').value = a; return manualGeocode(); }, CFG.home); await p.waitForTimeout(12000);
  await p.evaluate(() => runDesignStudio()); await p.waitForTimeout(7000);
  const box = await p.locator('#ds-map').boundingBox(); const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
  for (const [k, fx, fy] of [['meter', .62, .78], ['disc', .64, .78], ['panel', .66, .74], ['inv', .7, .7]]) { await p.evaluate(k => psPlace(k), k); await p.mouse.click(...at(fx, fy)); await p.waitForTimeout(400); }
  L('equip placed:', await p.evaluate(() => Object.keys(DS_STATE.psEquip).join(',')), '|', await p.evaluate(() => document.getElementById('ds-ps-mapmsg').textContent));
  await p.evaluate(() => psDrawParcel()); for (const [fx, fy] of [[.45, .25], [.9, .25], [.9, .75], [.45, .75]]) { await p.mouse.click(...at(fx, fy)); await p.waitForTimeout(900); }
  await p.evaluate(() => psDrawParcel()); L('parcel:', await p.evaluate(() => (DS_STATE.psParcel || []).length + ' corners | ' + document.getElementById('ds-ps-mapmsg').textContent), '|', await p.evaluate(() => document.getElementById('ds-ps-progress').textContent));
  L('2-corner parcel refused:', await p.evaluate(() => { psDrawParcel(); DS_STATE._psParcelPts = [{ lat: 1, lng: 1 }, { lat: 2, lng: 2 }]; psDrawParcel(); return document.getElementById('ds-ps-mapmsg').textContent + ' | parcel now ' + DS_STATE.psParcel; }));
  await p.evaluate(() => { document.getElementById('ds-ps-contractor').value = 'Remember Me LLC'; psSaveForm(); psClearMarks(); });
  L('cleared:', await p.evaluate(() => Object.keys(DS_STATE.psEquip).length + ' marks, parcel ' + DS_STATE.psParcel));
  await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(2000); L('after reload contractor:', await p.evaluate(() => document.getElementById('ds-ps-contractor').value));
  await b.close(); })();
