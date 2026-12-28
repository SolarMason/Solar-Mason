const CFG = require('./cfg.js');
const OUT = require('path').join(__dirname, 'out'); require('fs').mkdirSync(OUT, { recursive: true });
// node full.js <tag> <localHtml|live> [address]
const { chromium } = require('playwright'); const fs = require('fs');
const [tag, local, ADDR = CFG.flat] = process.argv.slice(2);
const URL = 'https://solarmason.com/calculators/design-studio/';
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })).newPage();
  const out = []; const L = s => { out.push(s); console.log(s); };
  const noise = /loading=async|not available to new customers|is deprecated|Service Worker registration blocked|GPU stall|WebGL.*(software|fallback)|GroupMarkerNotSet|Automatic fallback to software/i;
  p.on('console', m => { const t = m.type(); const x = m.text(); if ((t === 'error' || t === 'warning') && !noise.test(x)) L(`  [${t}] ${x.slice(0, 300)}`); });
  p.on('pageerror', e => L(`  [PAGEERROR] ${e.message.slice(0, 300)} ${(e.stack || '').split('\n')[1] || ''}`));
  p.on('requestfailed', r => { if (!/chatbase|google-analytics|doubleclick|gen_204|csp_test/.test(r.url())) L(`  [REQFAILED] ${r.failure()?.errorText} ${r.url().slice(0, 140)}`); });
  p.on('response', r => { if (r.status() >= 400) L(`  [HTTP ${r.status()}] ${r.url().slice(0, 140)}`); });
  p.on('dialog', d => { L(`  [DIALOG] ${d.message().slice(0, 200)}`); d.dismiss().catch(() => {}); });
  if (local && local !== 'live') await p.route(u => u.href.split('?')[0] === URL, r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(local) }));
  await p.route(/calculators\/site-data\.js/, r => process.env.NO_SITE_DATA ? r.abort() : r.fulfill({ status: 200, contentType: 'application/javascript', body: require('fs').readFileSync((process.env.SM_ROOT || require('path').resolve(__dirname, '../..')) + '/calculators/site-data.js') }));
  await p.route(/calculators\/rate-data\.js/, r => process.env.NO_RATE_DATA ? r.abort() : r.fulfill({ status: 200, contentType: 'application/javascript', body: require('fs').readFileSync((process.env.SM_ROOT || require('path').resolve(__dirname, '../..')) + '/calculators/rate-data.js') }));
  const st = () => p.evaluate(() => ({ addr: DS_STATE.address, coords: DS_STATE.coords, segs: DS_STATE.roofSegments?.length, all: DS_STATE.allPanels?.length, active: DS_STATE.activePanels?.size ?? DS_STATE.activePanels?.length, disabled: DS_STATE.disabledPanels?.size, obst: DS_STATE.obstructions?.length, cesiumMode: DS_STATE.cesiumMode, viewer: !!DS_STATE.cesiumViewer, status: (document.querySelector('#ds-status,.ds-status')?.innerText || '').trim().slice(0, 160) }));
  const res = () => p.evaluate(() => { const g = id => (document.getElementById(id)?.innerText || '').trim(); return { size: g('r-size'), prod: g('r-prod'), all: (document.getElementById('ds-results')?.innerText || '').replace(/\s+/g, ' ').slice(0, 420) }; });
  const step = async (name, fn) => { L(`\n=== ${name}`); try { await fn(); } catch (e) { L(`  [STEP-ERROR] ${e.message.split('\n')[0].slice(0, 300)}`); } await p.screenshot({ path: `${tag}-${name}.png` }).catch(() => {}); };
  await step('1-load', async () => { await p.goto(URL, { waitUntil: 'load', timeout: 60000 }); await p.waitForTimeout(3000); });
  await step('2-address', async () => { await p.evaluate(a => { document.getElementById('ds-addr-input').value = a; return manualGeocode(); }, ADDR); await p.waitForTimeout(6000); L('  ' + JSON.stringify(await st())); L('  addrStatus: ' + await p.evaluate(() => document.getElementById('ds-addr-status')?.innerText)); });
  await step('3-3d-auto', async () => { await p.waitForTimeout(35000); L('  ' + JSON.stringify(await st())); });
  await step('4-calc', async () => { await p.evaluate(() => runDesignStudio()); await p.waitForTimeout(15000); L('  ' + JSON.stringify(await res())); });
  await step('5-to-2d', async () => { if (await p.evaluate(() => DS_STATE.cesiumMode)) await p.evaluate(() => toggleMapView()); await p.waitForTimeout(4000); L('  ' + JSON.stringify(await st())); });
  await step('6-draw-obstruction', async () => {
    await p.evaluate(() => toggleDrawObstruction()); await p.waitForTimeout(800);
    const box = await p.locator('#ds-map').boundingBox(); const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    L('  capture layer present: ' + await p.evaluate(() => !!document.querySelector('.ds-draw-capture')) + ' | button: ' + await p.evaluate(() => document.getElementById('ds-draw-obst').innerText));
    for (const [dx, dy] of [[-60, -50], [60, -50], [60, 50]]) { await p.mouse.click(cx + dx, cy + dy); await p.waitForTimeout(350); }
    await p.mouse.move(cx - 60, cy + 50); await p.screenshot({ path: `${tag}-6a-drawing.png` });
    await p.mouse.dblclick(cx - 60, cy + 50); await p.waitForTimeout(1500);
    L('  after draw: ' + JSON.stringify(await st())); L('  capture layer gone: ' + await p.evaluate(() => !document.querySelector('.ds-draw-capture')) + ' | button: ' + await p.evaluate(() => document.getElementById('ds-draw-obst').innerText.trim()));
    // cancel path
    await p.evaluate(() => toggleDrawObstruction()); await p.mouse.click(cx, cy); await p.keyboard.press('Escape'); await p.waitForTimeout(500);
    L('  after Esc cancel: obst=' + (await st()).obst + ' layer gone=' + await p.evaluate(() => !document.querySelector('.ds-draw-capture')) + ' active=' + await p.evaluate(() => document.getElementById('ds-draw-obst').classList.contains('active')));
  });
  await step('7-recalc', async () => { await p.evaluate(() => runDesignStudio()); await p.waitForTimeout(12000); L('  ' + JSON.stringify(await res())); });
  await step('8-clear-obst', async () => { await p.evaluate(() => clearObstructions()); await p.waitForTimeout(1500); L('  ' + JSON.stringify(await st())); });
  await step('9-back-to-3d', async () => { await p.evaluate(() => toggleMapView()); await p.waitForTimeout(20000); L('  ' + JSON.stringify(await st())); });
  fs.writeFileSync(`${OUT}/${tag}.log`, out.join('\n')); await b.close();
})();
