const CFG = require('./cfg.js');
const OUT = require('path').join(__dirname, 'out'); require('fs').mkdirSync(OUT, { recursive: true });
const { chromium } = require('playwright'); const fs = require('fs');
const URL = 'https://solarmason.com/calculators/design-studio/';
const L = (...a) => console.log(...a);
(async () => { const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 1400, height: 900 } }); const p = await ctx.newPage();
  p.on('pageerror', e => L('[PAGEERROR]', e.message)); p.on('dialog', d => { L('[DIALOG]', d.message()); d.dismiss(); });
  p.on('console', m => { if (m.type() === 'error' && !/ERR_ABORTED|Failed to load resource/.test(m.text())) L('[console.error]', m.text().slice(0, 200)); });
  await p.route(u => u.hostname === 'solarmason.com' && !/\.(png|jpg|webp|svg|ico|css|woff2?)$/.test(u.pathname), r => { const u = new (require('url').URL)(r.request().url()); let f = (process.env.SM_ROOT || require('path').resolve(__dirname, '../..')) + decodeURIComponent(u.pathname); if (f.endsWith('/')) f += 'index.html';
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ status: 200, contentType: f.endsWith('.js') ? 'application/javascript' : 'text/html; charset=utf-8', body: fs.readFileSync(f) }); return r.continue(); });
  const go = async a => { await p.evaluate(a => { DS_STATE.userViewPreference = '2d'; document.getElementById('ds-addr-input').value = a; return manualGeocode(); }, a); await p.waitForTimeout(9000); };
  const calc = async () => { await p.evaluate(() => runDesignStudio()); await p.waitForTimeout(9000); };
  const cards = () => p.evaluate(() => [...document.querySelectorAll('#ds-results .ds-result')].filter(x => x.style.display !== 'none').map(x => x.querySelector('.ds-result-label').textContent + ': ' + x.querySelector('.ds-result-value').textContent + ' ' + x.querySelector('.ds-result-sub').textContent).join(' | '));
  const inputs = () => p.evaluate(() => 'rate ' + document.getElementById('ds-rate').value + ' esc ' + document.getElementById('ds-esc').value + ' om ' + document.getElementById('ds-om').value + ' || ' + (document.getElementById('ds-esc-src')?.textContent || '').replace(/\s+/g, ' '));
  const prop = async (label) => { const [pop] = await Promise.all([ctx.waitForEvent('page', { timeout: 20000 }), p.evaluate(() => { DS_STATE._readinessAck = true; exportProposal(); })]); await pop.waitForTimeout(14000);
    const t = (await pop.evaluate(() => document.body.innerText)).replace(/[ \t]+/g, ' ');
    for (const [k, n] of [['Key Findings', 700], ['25-Year Cash Flow Projection', 1500], ['Utility vs. Solar Comparison', 1500], ['IF UTILITY RATES', 900], ['Basis of This Estimate', 1300]]) { const i = t.indexOf(k); L(`  [${label}] ${k}:`, i < 0 ? 'MISSING' : t.slice(i, i + n).replace(/\n+/g, ' / ')); }
    const i = t.indexOf('Total'); await pop.close(); };
  await p.goto(URL, { waitUntil: 'load' }); await p.waitForTimeout(2000);
  const mode = process.argv[2] || 'all';
  L('=== A Scranton, no usage'); await go(CFG.home); L('  inputs:', await inputs()); await calc(); L('  ', await cards());
  L('=== B bill + 100% preset'); await p.setInputFiles('#ds-bill-input', require('path').join(__dirname, 'bill.pdf')); await p.waitForTimeout(22000); await p.evaluate(() => selectOffsetPreset(100)); await p.waitForTimeout(3000); await calc(); L('  inputs:', await inputs()); L('  ', await cards());
  L('  model check:', JSON.stringify(await p.evaluate(() => { const r = DS_STATE.results, m = financialModelAt(r.esc); const y1 = m.rows[0], y25 = m.rows[24]; return { y1: { noSolar: Math.round(y1.billNoSolar), withSolar: Math.round(y1.billWithSolar), energy: Math.round(y1.energy), inc: Math.round(y1.srecIncome), om: Math.round(y1.om), net: Math.round(y1.net) }, y25rate: +y25.rate.toFixed(3), netCost: Math.round(r.netCost), gross: Math.round(m.totalGross), upkeep: Math.round(m.totalUpkeep), netBenefit: Math.round(m.netBenefit), identity: Math.round(m.totalGross - m.totalUpkeep - r.netCost), irr: m.irr, payback: m.payback, costPerKwh: m.costPerKwh }; })));
  await prop('B');
  if (mode === 'all') {
    L('=== C 60% offset (must not claim whole bill)'); await p.evaluate(() => selectOffsetPreset(60)); await p.waitForTimeout(3000); await calc(); L('  ', await cards());
    L('  y1:', JSON.stringify(await p.evaluate(() => { const y = financialModelAt(DS_STATE.results.esc).rows[0]; return { noSolar: Math.round(y.billNoSolar), withSolar: Math.round(y.billWithSolar) }; })));
    L('=== D commercial'); await p.evaluate(() => { setCustomerClass('commercial'); }); await p.waitForTimeout(1500); L('  inputs:', await inputs()); await calc(); L('  ', await cards());
    L('=== E manual esc 0'); await p.evaluate(() => { const e = document.getElementById('ds-esc'); e.value = '0'; e.dispatchEvent(new Event('input', { bubbles: true })); }); await calc(); L('  inputs:', await inputs()); L('  ', await cards());
    await p.goto(URL, { waitUntil: 'load' }); await p.waitForTimeout(2000);
    for (const a of ['50 Park Pl, Newark, NJ 07102', '100 S Salina St, Syracuse, NY 13202', '1600 Pennsylvania Ave NW, Washington, DC', CFG.city]) { L('=== F', a); await go(a); L('  inputs:', await inputs()); }
  }
  await b.close(); })();
