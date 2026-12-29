const CFG = require('./cfg.js');
const OUT = require('path').join(__dirname, 'out'); require('fs').mkdirSync(OUT, { recursive: true });
const { chromium } = require('playwright'); const fs = require('fs');
const [tag, local, vw = '1440', vh = '900'] = process.argv.slice(2);
const URL = 'https://solarmason.com/calculators/design-studio/';
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const mobile = +vw < 700;
  const ctx = await b.newContext({ viewport: { width: +vw, height: +vh }, serviceWorkers: 'block', hasTouch: mobile, isMobile: mobile });
  const p = await ctx.newPage(); const L = s => console.log(s);
  const noise = /loading=async|not available to new customers|is deprecated|Service Worker registration blocked|GPU stall|GroupMarkerNotSet|Automatic fallback to software|Geocoding API returned REQUEST_DENIED/i;
  const hook = pg => { pg.on('console', m => { const t = m.type(), x = m.text(); if ((t === 'error' || t === 'warning') && !noise.test(x)) L(`  [${t}] ${x.slice(0, 300)}`); });
    pg.on('pageerror', e => L(`  [PAGEERROR] ${e.message.slice(0, 300)} ${(e.stack || '').split('\n')[1] || ''}`));
    pg.on('response', r => { if (r.status() >= 400) L(`  [HTTP ${r.status()}] ${r.url().slice(0, 140)}`); }); };
  hook(p); p.on('dialog', d => { L(`  [DIALOG] ${d.message().slice(0, 200)}`); d.dismiss().catch(() => {}); });
  if (local !== 'live') await p.route(u => u.href.split('?')[0] === URL, r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(local) }));
  await p.route(/calculators\/site-data\.js/, r => process.env.NO_SITE_DATA ? r.abort() : r.fulfill({ status: 200, contentType: 'application/javascript', body: require('fs').readFileSync((process.env.SM_ROOT || require('path').resolve(__dirname, '../..')) + '/calculators/site-data.js') }));
  await p.route(/calculators\/rate-data\.js/, r => process.env.NO_RATE_DATA ? r.abort() : r.fulfill({ status: 200, contentType: 'application/javascript', body: require('fs').readFileSync((process.env.SM_ROOT || require('path').resolve(__dirname, '../..')) + '/calculators/rate-data.js') }));
  const st = () => p.evaluate(() => ({ addr: DS_STATE.address, segs: DS_STATE.roofSegments?.length, all: DS_STATE.allPanels?.length, active: DS_STATE.activePanels?.size, mode: DS_STATE.mountMode, ground: DS_STATE.groundArrays?.length, cesiumMode: DS_STATE.cesiumMode, rate: document.getElementById('ds-rate')?.value, seg: (document.getElementById('ds-seg-status')?.innerText || '').slice(0, 140) }));
  const res = () => p.evaluate(() => (document.getElementById('ds-results')?.innerText || '').replace(/\s+/g, ' ').slice(0, 330));
  const step = async (name, fn) => { L(`\n=== ${name}`); try { await fn(); } catch (e) { L(`  [STEP-ERROR] ${e.message.split('\n')[0].slice(0, 300)}`); } await p.screenshot({ path: `${tag}-${name}.png` }).catch(() => {}); };
  await step('A-load', async () => { await p.goto(URL, { waitUntil: 'load', timeout: 60000 }); await p.waitForTimeout(3000); });
  await step('B-typed-autocomplete', async () => {
    await p.click('#ds-addr-input'); await p.keyboard.type('1 Montage Mountain Rd, Moosic', { delay: 60 }); await p.waitForTimeout(3000);
    L('  suggestions: ' + JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('.pac-item')].map(e => e.innerText).slice(0, 3))));
    await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await p.waitForTimeout(12000); L('  ' + JSON.stringify(await st())); });
  await step('C-go-button-new-address', async () => { await p.fill('#ds-addr-input', CFG.home); await p.click('#ds-addr-go'); await p.waitForTimeout(30000); L('  ' + JSON.stringify(await st())); });
  await step('D-bill-upload', async () => { await p.setInputFiles('#ds-bill-input', require('path').join(__dirname, 'bill.pdf')); await p.waitForTimeout(25000); L('  bill: ' + (await p.evaluate(() => (document.getElementById('ds-bill-result')?.innerText || '').replace(/\s+/g, ' ').slice(0, 500)))); L('  ' + JSON.stringify(await st())); });
  await step('E-offset-preset-100', async () => { await p.evaluate(() => selectOffsetPreset(100)); await p.waitForTimeout(3000); L('  ' + JSON.stringify(await st())); });
  await step('F-calc-click', async () => { await p.evaluate(() => document.getElementById('ds-calc').scrollIntoView()); await p.evaluate(() => document.getElementById('ds-calc').click()); await p.waitForTimeout(15000); L('  ' + await res()); L('  BOM: ' + (await p.evaluate(() => (document.querySelector('[id*=bom]')?.innerText || '').replace(/\s+/g, ' ').slice(0, 260)))); });
  await step('G-export-proposal', async () => {
    const [pop] = await Promise.all([ctx.waitForEvent('page', { timeout: 20000 }), p.evaluate(() => { DS_STATE._readinessAck = true; exportProposal(); })]);
    hook(pop); await pop.waitForTimeout(25000);
    L('  proposal: title="' + await pop.title() + '" chars=' + (await pop.evaluate(() => document.body.innerText.length)) + ' imgs=' + JSON.stringify(await pop.evaluate(() => [...document.images].map(i => ({ ok: i.complete && i.naturalWidth > 0, w: i.naturalWidth, src: i.src.slice(0, 50) })).slice(0, 8))));
    L('  proposal text: ' + (await pop.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400))));
    await pop.screenshot({ path: `${tag}-G-proposal.png` }); await pop.close(); });
  await step('H-ground-mode', async () => {
    if (await p.evaluate(() => DS_STATE.cesiumMode)) { await p.evaluate(() => toggleMapView()); await p.waitForTimeout(2000); }
    await p.evaluate(() => setMountMode('ground')); await p.waitForTimeout(1500); await p.evaluate(() => setAvansType('AVANS_8')); await p.waitForTimeout(2500);
    L('  ' + JSON.stringify(await st()));
    if (!(await st()).ground) { const box = await p.locator('#ds-map').boundingBox(); await p.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.7); await p.waitForTimeout(2000); L('  after map click: ' + JSON.stringify(await st())); }
    await p.evaluate(() => runDesignStudio()); await p.waitForTimeout(15000); L('  ' + await res()); });
  await step('I-ground-3d', async () => { await p.evaluate(() => toggleMapView()); await p.waitForTimeout(20000); L('  ' + JSON.stringify(await st())); });
  await step('J-back-to-roof', async () => { await p.evaluate(() => setMountMode('roof')); await p.waitForTimeout(3000); L('  ' + JSON.stringify(await st())); });
  await step('K-fab-buttons', async () => { for (const id of ['ds-zoom-in', 'ds-zoom-out', 'ds-recenter', 'ds-view-toggle']) { await p.click('#' + id, { timeout: 5000 }); await p.waitForTimeout(1500); } L('  ' + JSON.stringify(await st())); });
  await b.close();
})();
