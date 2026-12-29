const CFG = require('./cfg.js');
const OUT = require('path').join(__dirname, 'out'); require('fs').mkdirSync(OUT, { recursive: true });
const { chromium } = require('playwright'); const fs = require('fs');
const URL = 'https://solarmason.com/calculators/design-studio/';
const L = (...a) => console.log(...a);
(async () => { const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 1400, height: 900 } }); const p = await ctx.newPage();
  p.on('pageerror', e => L('[PAGEERROR]', e.message)); p.on('dialog', d => { L('[DIALOG]', d.message()); d.dismiss(); });
  await p.route(u => u.href.split('?')[0] === URL, r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(process.argv[2]) }));
  await p.route(/calculators\/site-data\.js/, r => process.env.NO_SITE_DATA ? r.abort() : r.fulfill({ status: 200, contentType: 'application/javascript', body: require('fs').readFileSync((process.env.SM_ROOT || require('path').resolve(__dirname, '../..')) + '/calculators/site-data.js') }));
  await p.route(/calculators\/rate-data\.js/, r => process.env.NO_RATE_DATA ? r.abort() : r.fulfill({ status: 200, contentType: 'application/javascript', body: require('fs').readFileSync((process.env.SM_ROOT || require('path').resolve(__dirname, '../..')) + '/calculators/rate-data.js') }));
  const go = async a => { await p.evaluate(a => { DS_STATE.userViewPreference = '2d'; document.getElementById('ds-addr-input').value = a; return manualGeocode(); }, a); await p.waitForTimeout(9000); };
  const calc = async () => { await p.evaluate(() => runDesignStudio()); await p.waitForTimeout(9000); };
  const ready = () => p.evaluate(() => document.getElementById('r-readiness').textContent.replace(/\s+/g, ' ').trim());
  const pops = () => ctx.pages().length;
  await p.goto(URL, { waitUntil: 'load' }); await p.waitForTimeout(2000);

  L('=== 1 no usage, Scranton'); await go(CFG.home); await calc();
  L('  readiness:', (await ready()).slice(0, 600));
  L('  table head:', await p.evaluate(() => document.querySelector('#ds-monthly-table-wrap thead').textContent));
  const before = pops(); await p.click('#ds-pdf'); await p.waitForTimeout(1500);
  L('  export blocked first time:', pops() === before, '| prompt buttons:', await p.evaluate(() => [...document.querySelectorAll('#r-readiness button')].map(x => x.textContent.trim().slice(0, 30))));
  await p.evaluate(() => dismissReadinessPrompt()); L('  after Not now, buttons:', await p.evaluate(() => document.querySelectorAll('#r-readiness button').length));
  await p.click('#ds-pdf'); await p.waitForTimeout(800);
  const [pop] = await Promise.all([ctx.waitForEvent('page', { timeout: 20000 }), p.click('#r-readiness button')]);
  await pop.waitForTimeout(14000);
  const t1 = await pop.evaluate(() => document.body.innerText);
  const i1 = t1.indexOf('Basis of This Estimate'); L('  proposal basis:', i1 < 0 ? 'MISSING' : t1.slice(i1, i1 + 900).replace(/\s+/g, ' '));
  L('  proposal has bill table (should be false):', t1.includes('Before and After Solar')); await pop.close();

  L('=== 2 bill uploaded + 100% preset'); await p.setInputFiles('#ds-bill-input', require('path').join(__dirname, 'bill.pdf')); await p.waitForTimeout(22000);
  await p.evaluate(() => selectOffsetPreset(100)); await p.waitForTimeout(3000); await calc();
  L('  readiness:', (await ready()).slice(0, 500));
  L('  table:', await p.evaluate(() => [...document.querySelectorAll('#ds-monthly-table-wrap tr')].map(r => [...r.children].map(c => c.textContent).join(' | ')).join('\n     ')));
  L('  footnote:', await p.evaluate(() => document.querySelector('#ds-monthly-table-wrap div')?.textContent));
  L('  reconcile:', JSON.stringify(await p.evaluate(() => { const r = DS_STATE.results, mb = computeMonthlyBills(r.monthly, r.rate); return { billSavings: Math.round(mb.totalBefore - mb.totalAfter + mb.leftoverCredit), year1: Math.round(r.year1Savings), incOngoing: Math.round(r.incentiveOngoingAnnual || 0), leftover: Math.round(mb.leftoverKwh), excessYr1: Math.round(r.excessKwhYr1), fixed: mb.fixed }; })));
  const n2 = pops(); await p.click('#ds-pdf'); await p.waitForTimeout(1500); let pop2;
  if (pops() > n2) { pop2 = ctx.pages()[ctx.pages().length - 1]; L('  exported directly (no warnings)'); }
  else { [pop2] = await Promise.all([ctx.waitForEvent('page', { timeout: 20000 }), p.click('#r-readiness button')]); L('  exported after prompt'); }
  await pop2.waitForTimeout(14000); const t2 = await pop2.evaluate(() => document.body.innerText);
  const i2 = t2.indexOf('Monthly Electric Bill'); L('  proposal bill table:', i2 < 0 ? 'MISSING' : t2.slice(i2, i2 + 420).replace(/\s+/g, ' '));
  const i3 = t2.indexOf('Basis of This Estimate'); L('  proposal basis:', t2.slice(i3, i3 + 700).replace(/\s+/g, ' ')); await pop2.close();

  L('=== 3 all panels (over-production) + commercial'); await p.evaluate(() => { DS_STATE.allPanels.forEach(x => DS_STATE.activePanels.add(x.idx)); }); await calc();
  L('  readiness:', (await ready()).slice(0, 700));
  L('=== 3b Newark with the Scranton bill still loaded'); await go('50 Park Pl, Newark, NJ 07102'); await calc(); L('  readiness:', (await ready()).slice(0, 500));
  await p.goto(URL, { waitUntil: 'load' }); await p.waitForTimeout(2000);
  L('=== 4 DC (no state data)'); await go('1600 Pennsylvania Ave NW, Washington, DC'); await calc(); L('  readiness:', (await ready()).slice(0, 900));
  L('=== 5 NJ'); await go('50 Park Pl, Newark, NJ 07102'); await calc(); L('  readiness:', (await ready()).slice(0, 700));
  L('=== 6 Olyphant overlap'); await go(CFG.home2); await calc(); L('  readiness:', (await ready()).slice(0, 900));
  await b.close(); })();
