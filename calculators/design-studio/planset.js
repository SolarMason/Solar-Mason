/* Solar Mason Engineering Program — plan set engine.
   Loaded on demand from the Design Studio page. Reads the finished design
   (DS_STATE) and produces print-ready sheets as SVG:
     PV-0 cover · PV-1 site plan · PV-2 array layout · PV-3 single-line diagram
     PV-4 electrical calculations · PV-5 structural summary · PV-6 labels · PV-7 materials
   Each sheet carries a stamp box for the Professional Engineer of record. */
(function () {
  'use strict';
  const PS = {};
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f1 = (n, d = 1) => (isFinite(n) ? Number(n).toFixed(d) : '—');
  const $v = id => { const e = document.getElementById(id); return e ? e.value : ''; };

  // ═══════════ Reference tables (values as printed in the NEC) ═══════════
  // Table 310.16 copper, 75 °C and 90 °C columns; Chapter 9 Table 8 DC resistance (Ω/kft, uncoated stranded);
  // Chapter 9 Table 5 THWN-2 area (in²).
  const CU = [
    ['14', 20, 25, 3.14, 0.0097], ['12', 25, 30, 1.98, 0.0133], ['10', 35, 40, 1.24, 0.0211], ['8', 50, 55, 0.778, 0.0366],
    ['6', 65, 75, 0.491, 0.0507], ['4', 85, 95, 0.308, 0.0824], ['3', 100, 115, 0.245, 0.0973], ['2', 115, 130, 0.194, 0.1158],
    ['1', 130, 145, 0.154, 0.1562], ['1/0', 150, 170, 0.122, 0.1855], ['2/0', 175, 195, 0.0967, 0.2223], ['3/0', 200, 225, 0.0766, 0.2679],
    ['4/0', 230, 260, 0.0608, 0.3237], ['250', 255, 290, 0.0515, 0.3970], ['300', 285, 320, 0.0429, 0.4608], ['350', 310, 350, 0.0367, 0.5242],
    ['400', 335, 380, 0.0321, 0.5863], ['500', 380, 430, 0.0258, 0.7073]
  ].map(r => ({ sz: r[0], a75: r[1], a90: r[2], r: r[3], area: r[4] }));
  const cuIdx = sz => CU.findIndex(c => c.sz === sz);
  const cuName = sz => (/^\d+$/.test(sz) && +sz >= 250) ? sz + ' kcmil' : '#' + sz + ' AWG';
  const OCPD_STD = [15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500, 600, 700, 800, 1000, 1200, 1600, 2000, 2500, 3000, 4000];
  const nextOcpd = a => OCPD_STD.find(x => x >= a - 1e-9) || Math.ceil(a / 500) * 500;
  const EGC = [[15, '14'], [20, '12'], [60, '10'], [100, '8'], [200, '6'], [300, '4'], [400, '3'], [500, '2'], [600, '1'], [800, '1/0'], [1000, '2/0'], [1200, '3/0'], [1600, '4/0'], [2000, '250'], [2500, '350'], [3000, '400'], [4000, '500']];
  const egcFor = ocpd => (EGC.find(e => ocpd <= e[0]) || EGC[EGC.length - 1])[1];
  const tempCorr90 = c => c <= 30 ? 1 : c <= 35 ? 0.96 : c <= 40 ? 0.91 : c <= 45 ? 0.87 : c <= 50 ? 0.82 : c <= 55 ? 0.76 : c <= 60 ? 0.71 : 0.58;
  const fillAdj = n => n <= 3 ? 1 : n <= 6 ? 0.8 : n <= 9 ? 0.7 : n <= 20 ? 0.5 : 0.45;
  const PVC = [['1/2"', 0.114], ['3/4"', 0.203], ['1"', 0.333], ['1-1/4"', 0.581], ['1-1/2"', 0.794], ['2"', 1.316], ['2-1/2"', 1.878], ['3"', 2.907], ['3-1/2"', 3.895], ['4"', 5.022]];
  const EMT = [['1/2"', 0.122], ['3/4"', 0.213], ['1"', 0.346], ['1-1/4"', 0.598], ['1-1/2"', 0.814], ['2"', 1.342], ['2-1/2"', 2.343], ['3"', 3.538], ['3-1/2"', 4.618], ['4"', 5.901]];
  const BUS_STD = [100, 125, 150, 200, 225, 400, 600, 800, 1000, 1200, 1600, 2000, 2500, 3000, 4000];
  // Enphase IQ8 continuous output current (A) and maximum DC input voltage — Enphase IQ8 data sheets in /datasheets/inverters.
  const ENPHASE = { 'IQ8+': [1.21, 60], 'IQ8M': [1.35, 60], 'IQ8A': [1.45, 60], 'IQ8H': [1.58, 60], 'IQ8P': [1.98, 63], 'IQ8P-3P': [2.28, 63], 'IQ8H-3P': [1.83, 60] };

  // Conductor that satisfies terminal rating, conditions of use and overcurrent protection.
  function pickConductor(I, ocpd, ccc, ambC, minSz) {
    const ct = tempCorr90(ambC), cf = fillAdj(ccc), minI = minSz ? cuIdx(minSz) : 0;
    for (let sets = 1; sets <= 12; sets++) {
      for (let i = Math.max(minI, sets > 1 ? cuIdx('1/0') : 0); i < CU.length; i++) {
        const c = CU[i], a75 = c.a75 * sets, a90 = c.a90 * ct * cf * sets, amp = Math.min(a75, a90);
        if (a75 < 1.25 * I - 1e-9 || a90 < I - 1e-9) continue;
        if ((c.sz === '14' && ocpd > 15) || (c.sz === '12' && ocpd > 20) || (c.sz === '10' && ocpd > 30)) continue;   // 240.4(D)
        if (ocpd > 800 ? amp < ocpd : nextOcpd(amp) < ocpd) continue;                                               // 240.4(B),(C)
        return { sz: c.sz, sets, a75, a90, amp, ct, cf, r: c.r / sets, area: c.area };
      }
    }
    return null;
  }
  let RACEWAY_PVC = false;
  function conduitFor(wires) {            // wires: [[size, count], …] — 40 % fill, more than two conductors
    const need = wires.reduce((s, w) => s + (CU[cuIdx(w[0])] ? CU[cuIdx(w[0])].area : 0.02) * w[1], 0);
    const e = (RACEWAY_PVC ? PVC : EMT).find(x => x[1] >= need); return e ? e[0] + (RACEWAY_PVC ? ' PVC Sch 40 (buried)' : ' EMT') : 'multiple conduits';
  }

  // ═══════════ Design temperatures — NASA POWER (MERRA-2), 20 years of daily highs and lows ═══════════
  PS.designTemps = async function (lat, lng) {
    const key = 'sm_dtemp_v1', id = lat.toFixed(1) + ',' + lng.toFixed(1);
    try { const c = JSON.parse(localStorage.getItem(key) || '{}'); if (c[id] && Date.now() - c[id].t < 365 * 864e5) return c[id]; } catch (e) {}
    try {
      const u = 'https://power.larc.nasa.gov/api/temporal/daily/point?' + new URLSearchParams({ parameters: 'T2M_MAX,T2M_MIN', community: 'RE', longitude: lng.toFixed(3), latitude: lat.toFixed(3), start: '20040101', end: '20231231', format: 'JSON' });
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 20000);
      const d = await (await fetch(u, { signal: ctl.signal })).json(); clearTimeout(tm);
      const mn = d.properties.parameter.T2M_MIN, mx = d.properties.parameter.T2M_MAX, yrMin = {}, highs = [];
      for (const k in mn) { const v = mn[k]; if (v > -90) { const y = k.slice(0, 4); if (yrMin[y] === undefined || v < yrMin[y]) yrMin[y] = v; } }
      for (const k in mx) { if (mx[k] > -90) highs.push(mx[k]); }
      const ys = Object.values(yrMin); if (ys.length < 10 || highs.length < 3000) throw new Error('short record');
      highs.sort((a, b) => a - b);
      const out = { t: Date.now(), low: ys.reduce((a, b) => a + b, 0) / ys.length, recordLow: Math.min(...ys), high: highs[Math.floor(highs.length * 0.99)], years: ys.length, source: 'NASA POWER (MERRA-2) daily temperatures 2004–2023 for this location' };
      try { const c = JSON.parse(localStorage.getItem(key) || '{}'); c[id] = out; localStorage.setItem(key, JSON.stringify(c)); } catch (e) {}
      return out;
    } catch (e) {
      return { low: -25, recordLow: -30, high: 35, years: 0, fallback: true, source: 'DEFAULT VALUES (temperature service did not answer) — replace with ASHRAE design temperatures' };
    }
  };

  // ═══════════ Collect the finished design ═══════════
  PS.collect = function () {
    const S = DS_STATE, R = S.results || {}, ground = S.mountMode === 'ground';
    const panels = S.allPanels.filter(p => !!p.isGround === ground && S.activePanels.has(p.idx));
    const mod = (typeof findPanelByKey === 'function' && findPanelByKey(S.selectedPanelKey)) || {};
    const [brand, model] = (S.selectedPanelKey || '|').split('|');
    const mpu = S.mpu || {}, vNums = String(mpu.voltage || '120/240').match(/\d+/g).map(Number), V = Math.max(...vNums);
    const three = V === 208 || V === 480 || S.servicePhase === '3ph';
    const site = R.site || S.site || {};
    return {
      S, R, ground, panels, n: panels.length,
      mod: Object.assign({ brand, model, w: R.panelW || mod.w }, mod), kw: panels.length * (mod.w || R.panelW || 0) / 1000,
      svc: { V, three, main: (mpu.result && mpu.result.mpuRequired && mpu.result.recommendedNewService) || mpu.existingAmps || 200, existing: mpu.existingAmps || 200, upgraded: !!(mpu.result && mpu.result.mpuRequired), label: String(mpu.voltage || '120/240') + ' V ' + (three ? '3-phase' : '1-phase') },
      project: { name: $v('ds-contact-name') || 'Customer', address: S.address || R.address || $v('ds-addr-input'), lat: S.coords && S.coords.lat, lng: S.coords && S.coords.lng,
                 utility: (S.site && S.site.utility && S.site.utility.name) || (site.utility && site.utility.name) || site.utilityName || '', county: site.county ? site.county + (site.state ? ', ' + site.state : '') : '', cls: S.customerClass || 'residential', date: (d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'))(new Date()) },
      lenDc: Math.max(5, parseFloat($v('ds-ps-len-array')) || 60), lenAc: Math.max(5, parseFloat($v('ds-ps-len-service')) || 30)
    };
  };

  // ═══════════ ELECTRICAL ENGINE ═══════════
  PS.electrical = function (D, T) {
    const S = D.S, n = D.n, mod = D.mod, V = D.svc.V, three = D.svc.three, k3 = three ? Math.sqrt(3) : 1;
    const E = { circuits: [], checks: [], notes: [], assumptions: [], groups: [] };
    RACEWAY_PVC = !!D.ground;
    if (D.ground) E.assumptions.push('Ground array: circuits run underground in PVC conduit at the burial depth of NEC Table 300.5 (18 in. minimum for PVC), with Schedule 80 where exposed. Trench route and length to be measured on site.');
    const tc = mod.tcVoc != null ? mod.tcVoc : -0.25;
    if (mod.tcVoc == null) E.assumptions.push('Module open-circuit voltage temperature coefficient taken as −0.25 %/°C (typical for this cell type); confirm on the module data sheet.');
    const vocCold = mod.voc ? mod.voc * (1 + tc / 100 * (T.low - 25)) : null;
    E.vocCold = vocCold; E.tcVoc = tc;
    const ambAc = T.high;                 // conduits assumed ≥ 7/8 in. above the roof: no rooftop adder
    E.assumptions.push('Raceways on the roof are held at least 7/8 in. above the surface (no rooftop temperature adder). Terminals are rated 75 °C. Conductors are copper THWN-2 / PV wire rated 90 °C.');
    const vdrop = (I, L, r, volts, ph3) => (ph3 ? Math.sqrt(3) : 2) * L * r / 1000 * I / volts * 100;
    const add = (c) => { E.circuits.push(c); return c; };
    const mkCircuit = (tag, from, to, I, o) => {
      const ocpd = o.ocpd || nextOcpd(1.25 * I), ccc = o.ccc || (o.ph3 ? 3 : 2), cond = pickConductor(I, ocpd, ccc, ambAc, o.minSz);
      const egc = egcFor(ocpd), nWires = (o.ph3 ? 3 : 2) + (o.neutral ? 1 : 0), L = o.len;
      const c = { tag, from, to, I, I125: 1.25 * I, ocpd, ocpdType: o.ocpdType || 'breaker', volts: o.volts, ph3: !!o.ph3, dc: !!o.dc, len: L, neutral: !!o.neutral, kind: o.kind || '', note: o.note || '' };
      if (cond) {
        c.cond = cond; c.egc = egc; c.wire = `${cond.sets > 1 ? cond.sets + ' sets of ' : ''}(${nWires}) ${cuName(cond.sz)} Cu ${o.insul || 'THWN-2'}`;
        c.conduit = o.free ? o.free : conduitFor([[cond.sz, nWires * (o.circuitsInConduit || 1)], [egc, 1]]);
        c.vd = vdrop(I, L, cond.r, o.volts, o.ph3);
      } else { c.wire = 'beyond table — engineer to size'; c.egc = egc; c.conduit = '—'; c.vd = NaN; E.notes.push(`Circuit ${tag}: current is beyond the sizing table; engineer to size.`); }
      return add(c);
    };
    let Itot = 0, topo = S.inverterType === 'micro' ? 'micro' : (S.inverterType === 'central' ? 'central' : 'string');
    E.topology = topo; E.acVolts = V;

    if (topo === 'micro') {
      const name = (S.inverterBrand === 'enphase' ? S.inverterSelection.micro : S.inverterSelection.custom) || 'microinverter';
      const rec = ((INVERTER_DB[S.inverterBrand] || {}).micro || []).find(m => m.model === name) || {};
      const known = S.inverterBrand === 'enphase' && ENPHASE[name];
      const is3 = /3P$/.test(name) || /3-phase/.test(String(rec.voltage || '')), Iu1 = known ? known[0] : (rec.peakAC || 300) / (is3 ? 208 : 240), vMax = known ? known[1] : (rec.maxDcV || null);
      const Iu = is3 ? Iu1 * 208 / (Math.sqrt(3) * 208) : Iu1;      // per-line current of a balanced three-phase branch
      if (is3 !== three) E.notes.push(is3 ? `${name} is a three-phase 208 V microinverter but the service is ${D.svc.label}. Choose the single-phase model.` : `${name} is a single-phase 240 V microinverter but the service is ${D.svc.label}. Choose a three-phase model or add a transformer.`);
      if (is3 && V !== 208) E.notes.push(`${name} connects at 120/208 V; the service is ${D.svc.label}, so a transformer is required. Engineer to size it.`);
      if (!known) E.assumptions.push(`Continuous output current of ${name} taken as its peak VA ÷ voltage; confirm on the data sheet.`);
      const perBranch = Math.max(1, Math.floor(16 / Iu + 1e-6));
      const branches = Math.ceil(n / perBranch), size = Math.ceil(n / branches);
      let left = n; for (let b = 0; b < branches; b++) { const q = Math.min(size, left); E.groups.push({ id: 'B' + (b + 1), n: q, kind: 'branch circuit' }); left -= q; }
      const worst = Math.max(...E.groups.map(g => g.n));
      Itot = n * Iu;
      E.inverter = { label: `${n} × ${S.inverterBrand === 'enphase' ? 'Enphase ' : ''}${name} microinverter`, model: name, count: n, Iu, perBranch, branches, perLine: is3 };
      E.checks.push({ name: 'Module cold open-circuit voltage vs. microinverter input limit', value: vocCold ? f1(vocCold) + ' V' : 'module Voc not on file', limit: vMax ? vMax + ' V max' : 'confirm on data sheet', pass: vocCold && vMax ? vocCold <= vMax : null, ref: 'NEC 690.7' });
      E.checks.push({ name: 'Microinverters on a 20 A branch circuit', value: worst + ' per branch (' + f1(worst * Iu, 1) + ' A)', limit: perBranch + ' max (16 A continuous)', pass: worst <= perBranch, ref: 'NEC 210.19, 690.8; manufacturer limit' });
      add({ tag: '1', from: 'PV module', to: 'Microinverter (under each module)', I: mod.isc || 0, I125: 0, dc: true, volts: mod.voc || 0, wire: 'Module leads, factory connectors (PV wire)', egc: 'bonded by racking', conduit: 'free air under array', ocpd: 0, vd: 0, len: 0, kind: 'dc-module', note: 'One module per microinverter; no field DC wiring.' });
      const cccRoof = Math.min(branches, 4) * (three ? 3 : 2);
      mkCircuit('2', 'Microinverter branch circuit (roof junction box)', 'AC combiner panel', worst * Iu, { ocpd: 20, ccc: cccRoof, len: D.lenDc, volts: V, ph3: three, minSz: '12', kind: 'branch', circuitsInConduit: Math.min(branches, 4), note: `${branches} branch circuit${branches > 1 ? 's' : ''}; trunk cable on the roof, THWN-2 in conduit from the junction box. Up to 4 branch circuits per conduit.` });
      const sumBr = branches * 20, bus = BUS_STD.find(b => b >= Math.max(sumBr, nextOcpd(1.25 * Itot))) || 4000;
      E.combiner = { bus, breakers: branches, each: 20, label: `AC combiner panel, ${bus} A bus, (${branches}) 20 A ${three ? '3' : '2'}-pole breakers` };
    } else if (topo === 'string') {
      const se = S.inverterBrand === 'solaredge', sized = S.sizedSE;
      let inv, count, strings, perString, optimizer = null;
      if (se && sized && sized.inverter) { inv = sized.inverter; count = sized.count; strings = Math.max(1, sized.totalStrings || count); perString = Math.ceil(n / strings); optimizer = S.inverterSelection.optimizer; }
      else { inv = (typeof getSelectedStringInverter === 'function' && getSelectedStringInverter()) || { model: 'String inverter', ratedAC: D.kw / 1.2 }; count = Math.max(1, Math.ceil(D.kw / ((inv.maxDCkW || inv.ratedAC * 1.3) || 1))); perString = inv.maxPerString || 12; strings = Math.ceil(n / perString); }
      const invV = (() => { const m = String(inv.voltage || '').match(/\d+/g); const opts = m ? m.map(Number) : [V]; return opts.includes(V) ? V : Math.max(...opts); })();
      const inv3 = /3/.test(String(inv.voltage || '')) && !/1Φ/.test(String(inv.voltage || ''));
      const Iinv = Math.ceil((inv.ratedAC * 1000 / ((inv3 ? Math.sqrt(3) : 1) * invV)) * 2) / 2;
      Itot = Iinv * count;
      if (invV !== V) E.notes.push(`Inverter output is ${invV} V but the service is ${D.svc.label}: a transformer or a different inverter model is needed. Engineer to resolve.`);
      let left = n; for (let s = 0; s < strings; s++) { const q = Math.min(perString, left); if (q > 0) E.groups.push({ id: 'S' + (s + 1), n: q, kind: 'string' }); left -= q; }
      E.inverter = { label: `${count} × ${se ? 'SolarEdge ' : ''}${inv.model} inverter`, model: inv.model, count, Iu: Iinv, strings: E.groups.length, perString, optimizer, se };
      if (se) {
        const opt = (INVERTER_DB.solaredge.optimizer || []).find(o => o.model === optimizer) || {};
        E.checks.push({ name: 'Module cold open-circuit voltage vs. optimizer input limit', value: vocCold ? f1(vocCold) + ' V' : 'module Voc not on file', limit: opt.maxVoc ? opt.maxVoc + ' V max (' + optimizer + ')' : 'confirm on data sheet', pass: vocCold && opt.maxVoc ? vocCold <= opt.maxVoc : null, ref: 'NEC 690.7' });
        E.checks.push({ name: 'Optimizers per string', value: Math.max(...E.groups.map(g => g.n)) + ' longest · ' + Math.min(...E.groups.map(g => g.n)) + ' shortest', limit: (inv.maxPerString || '—') + ' max; minimum per the inverter data sheet', pass: inv.maxPerString ? Math.max(...E.groups.map(g => g.n)) <= inv.maxPerString : null, ref: 'manufacturer limit' });
        const sKw = Math.max(...E.groups.map(g => g.n)) * (mod.w || 0) / 1000;
        if (inv.maxStringKw) E.checks.push({ name: 'String power', value: f1(sKw, 2) + ' kW longest string', limit: inv.maxStringKw + ' kW max', pass: sKw <= inv.maxStringKw + 1e-6, ref: 'manufacturer limit' });
        const vdc = inv3 ? 1000 : 480;
        add({ tag: '1', from: 'PV module', to: 'Power optimizer (under each module)', I: mod.isc || 0, I125: 0, dc: true, volts: mod.voc || 0, wire: 'Module leads, factory connectors (PV wire)', egc: 'bonded by racking', conduit: 'free air under array', ocpd: 0, vd: 0, len: 0, kind: 'dc-module', note: 'One module per optimizer.' });
        const c = mkCircuit('2', 'Optimizer string', 'Inverter DC input', 15, { ocpd: 20, ccc: Math.min(E.groups.length, 4) * 2, len: D.lenDc, volts: inv3 ? 750 : 380, dc: true, minSz: '10', insul: 'PV wire / THWN-2', kind: 'dc-string', circuitsInConduit: Math.min(E.groups.length, 4), note: `${E.groups.length} string${E.groups.length > 1 ? 's' : ''}; optimizer output limited to 15 A; string voltage regulated by the inverter. No string fuses (fewer than three strings in parallel per input, or inverter-protected).` });
        c.ocpd = 0; c.maxV = vdc; E.dcMaxV = vdc;
      } else {
        const vString = vocCold ? vocCold * perString : null, vLim = inv.maxDcV || inv.dcVoltage || 600;
        E.checks.push({ name: 'String cold open-circuit voltage', value: vString ? f1(vString, 0) + ' V (' + perString + ' modules)' : 'module Voc not on file', limit: vLim + ' V max' + (inv.maxDcV || inv.dcVoltage ? '' : ' (assumed)'), pass: vString ? vString <= vLim : null, ref: 'NEC 690.7' });
        const Is = (mod.isc || 0) * 1.25;
        const c = mkCircuit('1', 'Module string (with rapid-shutdown devices)', 'Inverter DC input', Is, { ocpd: nextOcpd(Is * 1.25), ccc: Math.min(strings, 4) * 2, len: D.lenDc, volts: vString || 400, dc: true, minSz: '10', insul: 'PV wire / THWN-2', kind: 'dc-string', circuitsInConduit: Math.min(strings, 4), note: `${strings} string${strings > 1 ? 's' : ''} of up to ${perString}; current = Isc × 1.25 (NEC 690.8(A)).` });
        c.maxV = vString; E.dcMaxV = vString;
        E.assumptions.push('String inverter without optimizers: a listed module-level rapid-shutdown device is required on each module (NEC 690.12).');
      }
      const tagInv = se ? '3' : '2';
      mkCircuit(tagInv, count > 1 ? 'Each inverter AC output' : 'Inverter AC output', count > 1 ? 'AC combiner panel' : 'AC disconnect', Iinv, { len: count > 1 ? 10 : D.lenAc, volts: invV, ph3: inv3, neutral: true, kind: 'inv-out', note: count > 1 ? `${count} identical circuits.` : '' });
      if (count > 1) { const each = nextOcpd(1.25 * Iinv), bus = BUS_STD.find(b => b >= Math.max(each * count, nextOcpd(1.25 * Itot))) || 4000; E.combiner = { bus, breakers: count, each, label: `AC combiner panel, ${bus} A bus, (${count}) ${each} A ${inv3 ? '3' : '2'}-pole breakers` }; }
    } else {
      const inv = (INVERTER_DB.central || []).find(i => i.model === S.inverterSelection.central) || { model: 'Central inverter', ratedAC: D.kw / 1.2, nominalAcCurrentA: null };
      const count = Math.max(1, Math.ceil(D.kw / (inv.maxDCkW || inv.ratedAC * 1.2)));
      Itot = (inv.nominalAcCurrentA || inv.ratedAC * 1000 / (Math.sqrt(3) * V)) * count;
      E.inverter = { label: `${count} × ${inv.model}`, model: inv.model, count, Iu: Itot / count, central: true };
      E.notes.push('Central-inverter plant: DC combiner boxes, recombiners, medium-voltage transformer and protection are outside this set. The engineer of record designs the DC collection and the utility interconnection.');
      add({ tag: '1', from: 'Module strings', to: 'DC combiner boxes → central inverter', I: (mod.isc || 0) * 1.25, I125: (mod.isc || 0) * 1.56, dc: true, volts: inv.dcVoltage || 1000, wire: 'Engineer to design', egc: '—', conduit: '—', ocpd: 0, vd: NaN, len: 0, kind: 'dc-string', note: 'String fusing and combiner design by the engineer.' });
    }

    // Feeder from the PV equipment to the point of connection
    const pvOcpd = nextOcpd(1.25 * Itot), lastTag = String(E.circuits.length + 1);
    E.Itot = Itot; E.pvOcpd = pvOcpd;
    const allowed = 1.2 * D.svc.main - D.svc.main, loadSide = pvOcpd <= allowed + 1e-9;
    E.interconnect = { method: loadSide ? 'load' : 'supply', bus: D.svc.main, main: D.svc.main, allowed, pvOcpd };
    const feeder = mkCircuit(lastTag, E.combiner ? 'AC combiner panel' : 'Inverter', (loadSide ? 'Main service panel (back-fed breaker)' : 'Supply-side connection') + ' via AC disconnect', Itot, { len: D.lenAc, volts: V, ph3: three, neutral: true, ocpdType: loadSide ? 'breaker' : 'fuse', kind: 'feeder' });
    E.feeder = feeder;
    E.checks.push({ name: 'PV overcurrent device', value: f1(Itot, 1) + ' A × 1.25 = ' + f1(1.25 * Itot, 1) + ' A → ' + pvOcpd + ' A', limit: 'next standard size', pass: true, ref: 'NEC 690.9, 240.6' });
    E.checks.push({ name: 'Busbar 120 % rule', value: `${D.svc.main} A main + ${pvOcpd} A PV = ${D.svc.main + pvOcpd} A`, limit: `${f1(1.2 * D.svc.main, 0)} A (120 % of a ${D.svc.main} A bus)`, pass: loadSide, ref: 'NEC 705.12(B)(3)(2)', failText: 'Does not fit → supply-side connection used' });
    if (!loadSide) E.checks.push({ name: 'Supply-side connection', value: `${pvOcpd} A fused disconnect`, limit: `≤ ${D.svc.main} A service rating`, pass: pvOcpd <= D.svc.main, ref: 'NEC 705.11' });
    E.assumptions.push(`Main panel busbar rating taken as equal to the ${D.svc.main} A main breaker${D.svc.upgraded ? ' (new service)' : ''}; confirm on the panel label.`);
    for (const c of E.circuits) if (c.vd > 2) E.notes.push(`Circuit ${c.tag}: voltage drop ${f1(c.vd, 1)} % at ${c.len} ft exceeds 2 %. Upsize the conductor or shorten the run.`);
    const vdTotal = E.circuits.reduce((s, c) => s + (isFinite(c.vd) ? c.vd : 0), 0); E.vdTotal = vdTotal;
    E.checks.push({ name: 'Total voltage drop, array to service', value: f1(vdTotal, 2) + ' %', limit: '3 % recommended', pass: vdTotal <= 3, ref: 'NEC 210.19 informational note' });
    E.assumptions.push(`Wire lengths are the typed values: ${D.lenDc} ft array to inverter/combiner and ${D.lenAc} ft to the service. Measure on site.`);
    return E;
  };

  // ═══════════ SITE ENGINE — roof outline and things standing on the roof (Google surface data) ═══════════
  PS.site = async function (D) {
    const out = { outlines: [], obstructions: [], overlaps: 0, source: null, proj: null };
    let la = 0, lo = 0; D.panels.forEach(p => { la += p.center.latitude; lo += p.center.longitude; }); la /= D.n; lo /= D.n;
    const cosl = Math.cos(la * Math.PI / 180);
    out.center = { lat: la, lng: lo };
    out.proj = (lat, lng) => [(lng - lo) * 111320 * cosl, (lat - la) * 110540];
    let ext = 0; D.panels.forEach(p => { const q = out.proj(p.center.latitude, p.center.longitude); ext = Math.max(ext, Math.hypot(q[0], q[1])); });
    out.extent = ext;
    if (typeof fetchSiteLayers !== 'function') return out;
    let L;
    try { L = await Promise.race([fetchSiteLayers(la, lo, Math.min(175, Math.max(40, ext + 18))), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 25000))]); } catch (e) { out.error = String(e.message || e); return out; }
    const dsm = L.dsm, [cx, cy] = _utmForward(la, lo, dsm.zone);
    out.proj = (lat, lng) => { const u = _utmForward(lat, lng, dsm.zone); return [u[0] - cx, u[1] - cy]; };
    const pxE = c => dsm.x0 + (c) * dsm.sx - cx, pxN = r => dsm.y0 - (r) * dsm.sy - cy;      // top-left corner of pixel
    out.source = `Google Solar surface model, ${dsm.sx.toFixed(2)} m grid` + (L.imageryDate ? `, imagery ${L.imageryDate}` : ''); out.quality = L.quality;
    const P = D.panels.map(p => out.proj(p.center.latitude, p.center.longitude));
    const near = (e, n, d) => { for (const q of P) if (Math.abs(q[0] - e) < d && Math.abs(q[1] - n) < d) return true; return false; };
    const W = dsm.w, H = dsm.h, isB = (c, r) => c >= 0 && r >= 0 && c < W && r < H && L.isBuilding(c, r);
    if (!D.ground) {
      // 1. Roof outline: trace the edge of the building mask, keep loops near the array.
      const edges = new Map(), key = (c, r) => c + ',' + r, push = (a, b) => { const k = key(a[0], a[1]); (edges.get(k) || edges.set(k, []).get(k)).push(b); };
      for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) { if (!isB(c, r)) continue;
        if (!isB(c, r - 1)) push([c, r], [c + 1, r]); if (!isB(c + 1, r)) push([c + 1, r], [c + 1, r + 1]);
        if (!isB(c, r + 1)) push([c + 1, r + 1], [c, r + 1]); if (!isB(c - 1, r)) push([c, r + 1], [c, r]); }
      const simplify = (pts, tol) => { if (pts.length < 3) return pts; let dm = 0, ix = 0; const a = pts[0], b = pts[pts.length - 1], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1e-9;
        for (let i = 1; i < pts.length - 1; i++) { const d = Math.abs(dy * (pts[i][0] - a[0]) - dx * (pts[i][1] - a[1])) / len; if (d > dm) { dm = d; ix = i; } }
        return dm > tol ? simplify(pts.slice(0, ix + 1), tol).slice(0, -1).concat(simplify(pts.slice(ix), tol)) : [a, b]; };
      let guard = 0;
      while (edges.size && guard++ < 5000) {
        const [k0] = edges.keys(); let cur = k0.split(',').map(Number); const loop = [cur];
        for (let i = 0; i < 200000; i++) { const k = key(cur[0], cur[1]), lst = edges.get(k); if (!lst || !lst.length) break; const nx = lst.pop(); if (!lst.length) edges.delete(k); cur = nx; if (key(cur[0], cur[1]) === k0) break; loop.push(cur); }
        if (loop.length < 12) continue;
        const pts = loop.map(q => [pxE(q[0]), pxN(q[1])]); let area = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; } area = Math.abs(area) / 2;
        if (area < 8 || !pts.some((q, i) => i % 4 === 0 && near(q[0], q[1], 12))) continue;
        const half = Math.floor(pts.length / 2), s1 = simplify(pts.slice(0, half + 1), 0.45), s2 = simplify(pts.slice(half).concat([pts[0]]), 0.45);
        out.outlines.push({ pts: s1.slice(0, -1).concat(s2.slice(0, -1)), area, raw: pts });
      }
      const inside = (q, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
      out.outlines.forEach(o => { o.count = P.filter(q => inside(q, o.raw)).length; });
      const withPanels = out.outlines.filter(o => o.count > 0);
      out.outlines = (withPanels.length ? withPanels : out.outlines.sort((a, b) => b.area - a.area).slice(0, 1)).map(o => ({ pts: o.pts, area: o.area, raw: o.raw }));
      out._inside = q => out.outlines.some(o => inside(q, o.raw));
      // 2. Things standing above the roof planes (chimneys, roof-top units, skylight curbs, overhanging trees).
      const segs = (D.S.roofSegments || []).map(s => { if (!s.center || s.planeHeightAtCenterMeters == null) return null; const q = out.proj(s.center.latitude, s.center.longitude), az = s.azimuthDeg * Math.PI / 180;
        return { e: q[0], n: q[1], h: s.planeHeightAtCenterMeters, t: Math.tan(s.pitchDeg * Math.PI / 180), sx: Math.sin(az), sy: Math.cos(az), reach: Math.sqrt(s.areaMeters2 || 25) * 0.9 + 1.5 }; }).filter(Boolean);
      if (segs.length) {
        const flag = new Uint8Array(W * H), hgt = new Float32Array(W * H);
        for (let r = 1; r < H - 1; r++) for (let c = 1; c < W - 1; c++) { if (!isB(c, r)) continue; const e = pxE(c + 0.5), nn = pxN(r + 0.5); if (!near(e, nn, 9)) continue;
          const z = dsm.data[r * W + c]; if (!(z > -9000)) continue; let best = Infinity;
          for (const s of segs) { const de = e - s.e, dn = nn - s.n; if (Math.abs(de) > s.reach || Math.abs(dn) > s.reach) continue; const res = z - (s.h - s.t * (de * s.sx + dn * s.sy)); if (Math.abs(res) < Math.abs(best)) best = res; }
          if (best !== Infinity && best > 0.5 && best < 12 && isB(c - 1, r) && isB(c + 1, r) && isB(c, r - 1) && isB(c, r + 1)) { flag[r * W + c] = 1; hgt[r * W + c] = best; } }
        const seen = new Uint8Array(W * H);
        for (let r = 1; r < H - 1; r++) for (let c = 1; c < W - 1; c++) { const i0 = r * W + c; if (!flag[i0] || seen[i0]) continue; const st = [i0]; seen[i0] = 1; let c0 = c, c1 = c, r0 = r, r1 = r, cnt = 0, hm = 0;
          while (st.length) { const i = st.pop(), rr = Math.floor(i / W), cc = i % W; cnt++; hm = Math.max(hm, hgt[i]); c0 = Math.min(c0, cc); c1 = Math.max(c1, cc); r0 = Math.min(r0, rr); r1 = Math.max(r1, rr);
            for (const j of [i - 1, i + 1, i - W, i + W]) if (flag[j] && !seen[j]) { seen[j] = 1; st.push(j); } }
          if (cnt < 3 || cnt * dsm.sx * dsm.sy > 60) continue;
          const ob = { e0: pxE(c0), e1: pxE(c1 + 1), n0: pxN(r1 + 1), n1: pxN(r0), h: hm, area: cnt * dsm.sx * dsm.sy };
          if (!out._inside || out._inside([(ob.e0 + ob.e1) / 2, (ob.n0 + ob.n1) / 2])) out.obstructions.push(ob); }
        const hw = Math.max(D.S.panelWidthM || 1, D.S.panelHeightM || 1.7) / 2 * 0.8;
        P.forEach(q => { if (out.obstructions.some(o => q[0] > o.e0 - hw * 0.3 && q[0] < o.e1 + hw * 0.3 && q[1] > o.n0 - hw * 0.3 && q[1] < o.n1 + hw * 0.3)) out.overlaps++; });
      }
    }
    return out;
  };

  // ═══════════ STRUCTURAL ENGINE ═══════════
  PS.structural = function (D, bom) {
    const S = D.S, mod = D.mod, n = D.n, out = { rows: [], notes: [], kind: D.ground ? 'ground' : 'roof' };
    const wLb = (mod.weight_kg || 22) * 2.20462, aFt2 = ((mod.length_mm || 1762) / 304.8) * ((mod.width_mm || 1134) / 304.8);
    const V = S.avansWindMph || 115, exp = S.avansExposure || 'B', pg = S.avansSnowPsf != null ? S.avansSnowPsf : 30;
    const kz = { B: 0.70, C: 0.98, D: 1.16 }[exp] || 0.70, qh = 0.00256 * kz * 1.0 * 0.85 * V * V;
    out.rows.push(['Module', `${mod.brand || ''} ${mod.model || ''}`.trim() + ` — ${f1(wLb, 1)} lb, ${f1(aFt2, 1)} ft² each` + (mod.weight_kg ? '' : ' (weight assumed)')]);
    out.rows.push(['Modules', `${n} — ${f1(n * wLb, 0)} lb, ${f1(n * aFt2, 0)} ft² total`]);
    out.rows.push(['Design wind speed / exposure', `${V} mph, exposure ${exp} — typed design value, not a site lookup`]);
    out.rows.push(['Ground snow load', `${pg} psf — typed design value, not a site lookup`]);
    if (!D.ground) out.rows.push(['Velocity pressure at 30 ft', `q = 0.00256 × Kz ${kz} × Kzt 1.0 × Kd 0.85 × V² = ${f1(qh, 1)} psf (ASCE 7 Eq. 26.10-1)`]);
    if (D.ground) {
      const types = {}; (S.groundArrays || S.avansArrays || []).forEach(a => { const t = a.type || a.sectionType; if (t) types[t] = (types[t] || 0) + 1; });
      const list = Object.keys(types).length ? Object.keys(types) : ['AVANS_8'];
      for (const t of list) { try { const z = computeAvansFoundationSizing(t); if (z) { const flat = []; (function walk(o, pre) { for (const k in o) { const v = o[k]; if (v == null) continue; if (typeof v === 'object') { if (pre.length < 2) walk(v, pre.concat(k)); } else if (typeof v !== 'function') { if (!/^_/.test(k)) flat.push(k.replace(/_/g, ' ') + ': ' + (typeof v === 'number' ? +v.toFixed(2) : v)); } } })(z, []);
        out.rows.push([`Foundation — ${t.replace('_', ' ')}${types[t] ? ' × ' + types[t] : ''}`, flat.slice(0, 26).join(' · ')]); } } catch (e) { out.notes.push('Foundation sizing for ' + t + ' could not be read: ' + e.message); } }
      out.notes.push('Ground racking and foundations are sized by the program from the typed wind, snow, frost and soil values. A geotechnical report or on-site soil test and the engineer of record govern.');
    } else {
      const att = (bom.find(i => /Attachment/i.test(i.category)) || {}).qty, flatN = D.panels.filter(p => p.flatRack).length, pitched = n - flatN;
      const rack = 0.5, dl = wLb / aFt2 + rack;
      out.rows.push(['Array dead load on the roof', `${f1(wLb / aFt2, 2)} psf modules + ${rack} psf racking allowance = ${f1(dl, 2)} psf`, dl <= 4 ? 'at or under the 4 psf commonly accepted without a full analysis' : 'OVER 4 psf — structural analysis required']);
      if (att > 0 && pitched > 0) { const pt = pitched * (wLb + rack * aFt2) / att; out.rows.push(['Roof attachments', `${att} attachments for ${pitched} modules — ${f1(pitched * aFt2 / att, 1)} ft² and ${f1(pt, 0)} lb dead load each`, pt <= 45 ? 'at or under 45 lb per attachment' : 'over 45 lb per attachment — engineer to review']); }
      if (flatN) out.rows.push(['Flat-roof racks', `${flatN} modules on ballasted racks — ballast weight, roof capacity and wind design by the racking maker's engineering and the engineer of record. Typical ballasted systems add 3–8 psf.`, 'By engineer of record']);
      out.rows.push(['Wind uplift on the array', 'Components-and-cladding pressures for roof-mounted panels (ASCE 7-16 §29.4.3 / 29.4.4), attachment spacing and fastener pull-out: by the engineer of record using the racking maker\'s span tables.', 'By engineer of record']);
      out.rows.push(['Existing roof framing', 'Rafter or truss size, spacing, span and condition must be measured on site.', 'By engineer of record']);
      
    }
    return out;
  };

  // ═══════════ DRAWING ═══════════
  const SW = 1632, SH = 1056, TBW = 318;                 // 17 × 11 in at 96 px/in; title block on the right
  const DW = SW - TBW - 36;                               // drawing area width
  const T = (x, y, s, o = {}) => `<text x="${f1(x, 1)}" y="${f1(y, 1)}" font-size="${o.size || 12}" ${o.bold ? 'font-weight="700"' : ''} ${o.anchor ? `text-anchor="${o.anchor}"` : ''} ${o.fill ? `fill="${o.fill}"` : ''}${o.rot ? ` transform="rotate(${o.rot} ${f1(x, 1)} ${f1(y, 1)})"` : ''}>${esc(s)}</text>`;
  function wrap(s, max) { const w = String(s).split(/\s+/), out = []; let l = ''; for (const x of w) { if ((l + ' ' + x).trim().length > max) { if (l) out.push(l); l = x; } else l = (l + ' ' + x).trim(); } if (l) out.push(l); return out; }
  function para(x, y, s, max, o = {}) { const lh = (o.size || 12) * 1.32; const ls = wrap(s, max); return { svg: ls.map((l, i) => T(x, y + i * lh, l, o)).join(''), h: ls.length * lh }; }
  function sheet(D, E, num, title, body) {
    const x = SW - TBW - 12, p = D.project;
    let tb = `<rect x="${x}" y="12" width="${TBW}" height="${SH - 24}" fill="#fff" stroke="#000" stroke-width="1.5"/>`;
    let y = 44; tb += T(x + 14, y, 'SOLAR MASON', { size: 22, bold: true }); y += 18; tb += T(x + 14, y, 'Engineering Program — plan set', { size: 10.5 });
    y += 16; tb += `<line x1="${x}" y1="${y}" x2="${x + TBW}" y2="${y}" stroke="#000"/>`;
    const blk = (label, lines) => { y += 18; tb += T(x + 14, y, label, { size: 9, fill: '#555' }); for (const l of lines) { y += 15; tb += T(x + 14, y, l, { size: 12 }); } y += 8; tb += `<line x1="${x}" y1="${y}" x2="${x + TBW}" y2="${y}" stroke="#000" stroke-width=".6"/>`; };
    blk('PROJECT', wrap(p.name, 38).slice(0, 2)); blk('SITE ADDRESS', wrap(p.address || '—', 40).slice(0, 3));
    blk('JURISDICTION / UTILITY', [p.county || '—', p.utility || '—']);
    blk('SYSTEM', [`${f1(D.kw, 2)} kW DC · ${D.n} modules`, `${f1(E.Itot * E.acVolts * (D.svc.three ? Math.sqrt(3) : 1) / 1000, 2)} kW AC · ${D.ground ? 'ground mount' : 'roof mount'}`, wrap(E.inverter.label, 40)[0]]);
    blk('SERVICE', [D.svc.label + `, ${D.svc.main} A` + (D.svc.upgraded ? ' (new)' : '')]);
    y += 14; { const bh = SH - y - 190, bx = x + 12, bw = TBW - 24;
      tb += `<rect x="${bx}" y="${y}" width="${bw}" height="${bh}" fill="#fff" stroke="#c62828" stroke-width="2.5"/>` + T(x + TBW / 2, y + 20, 'PROFESSIONAL ENGINEER STAMP', { size: 11.5, bold: true, anchor: 'middle', fill: '#c62828' });
      const ly = y + bh - 62; for (const [i, lab] of [[0, 'Signature'], [1, 'License no. / state'], [2, 'Date']]) { tb += `<line x1="${bx + 12}" y1="${ly + i * 22}" x2="${bx + bw - 12}" y2="${ly + i * 22}" stroke="#c62828" stroke-width=".8"/>` + T(bx + 12, ly + i * 22 + 11, lab, { size: 8.5, fill: '#c62828' }); } }
    const by = SH - 172; tb += `<line x1="${x}" y1="${by}" x2="${x + TBW}" y2="${by}" stroke="#000"/>`;
    tb += T(x + 14, by + 18, 'DATE', { size: 9, fill: '#555' }) + T(x + 14, by + 34, p.date, { size: 12 }) + T(x + 170, by + 18, 'REVISION', { size: 9, fill: '#555' }) + T(x + 170, by + 34, '0', { size: 12 });
    tb += `<line x1="${x}" y1="${by + 46}" x2="${x + TBW}" y2="${by + 46}" stroke="#000" stroke-width=".6"/>` + T(x + 14, by + 64, 'SHEET TITLE', { size: 9, fill: '#555' });
    wrap(title, 30).slice(0, 2).forEach((l, i) => { tb += T(x + 14, by + 84 + i * 18, l, { size: 15, bold: true }); });
    tb += `<line x1="${x}" y1="${by + 108}" x2="${x + TBW}" y2="${by + 108}" stroke="#000" stroke-width=".6"/>` + T(x + 14, by + 126, 'SHEET', { size: 9, fill: '#555' }) + T(x + 14, by + 154, num, { size: 30, bold: true });
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${SW} ${SH}" width="${SW}" height="${SH}" font-family="Helvetica, Arial, sans-serif" fill="#000" data-sheet="${esc(num)}"><rect width="${SW}" height="${SH}" fill="#fff"/><rect x="12" y="12" width="${SW - 24}" height="${SH - 24}" fill="none" stroke="#000" stroke-width="1.5"/>${body}${tb}</svg>`;
  }
  function table(x, y, cols, rows, o = {}) {              // cols: [{t, w, a}]  → svg + height; rows wrap to fit
    const size = o.size || 11, lh = size * 1.3, padY = 5; let s = '', cy = y; const W = cols.reduce((a, c) => a + c.w, 0);
    const drawRow = (cells, head) => { const lines = cells.map((c, i) => wrap(c == null ? '' : c, Math.max(4, Math.floor(cols[i].w / (size * 0.53))))); const h = Math.max(...lines.map(l => l.length)) * lh + padY * 2;
      let cx = x; if (head) s += `<rect x="${x}" y="${cy}" width="${W}" height="${h}" fill="#e8eaed"/>`;
      lines.forEach((ls, i) => { ls.forEach((l, j) => { const fill = /^(FAIL|OVER)/.test(l) ? '#b00020' : (/^OK\b/.test(l) ? '#0a6b2b' : null); s += T(cols[i].a === 'r' ? cx + cols[i].w - 6 : cx + 6, cy + padY + size + j * lh - 1, l, { size, bold: head || !!fill, anchor: cols[i].a === 'r' ? 'end' : null, fill }); }); cx += cols[i].w; });
      s += `<line x1="${x}" y1="${cy + h}" x2="${x + W}" y2="${cy + h}" stroke="#000" stroke-width="${head ? 1 : .4}"/>`; cy += h; };
    drawRow(cols.map(c => c.t), true); rows.forEach(r => drawRow(r, false));
    let cx = x; s += `<rect x="${x}" y="${y}" width="${W}" height="${cy - y}" fill="none" stroke="#000"/>`; cols.slice(0, -1).forEach(c => { cx += c.w; s += `<line x1="${cx}" y1="${y}" x2="${cx}" y2="${cy}" stroke="#000" stroke-width=".4"/>`; });
    return { svg: s, h: cy - y };
  }
  const heading = (x, y, s) => T(x, y, s, { size: 15, bold: true }) + `<line x1="${x}" y1="${y + 6}" x2="${x + DW - 20}" y2="${y + 6}" stroke="#000" stroke-width="1"/>`;

  // PV-0 cover
  function sheetCover(D, E, T0, site, sheets) {
    let s = '', y = 60; const x = 40;
    s += T(x, y, 'PHOTOVOLTAIC SYSTEM — PLAN SET', { size: 24, bold: true }); y += 26; s += T(x, y, `${D.project.name} · ${D.project.address || ''}`, { size: 14 }); y += 34;
    s += heading(x, y, 'SYSTEM SUMMARY'); y += 16;
    const prod = D.R.annualProd ? `${Math.round(D.R.annualProd).toLocaleString()} kWh per year (${typeof productionModelText === 'function' ? productionModelText(D.R) : 'NREL PVWatts'})` : 'not modeled yet';
    const t1 = table(x, y, [{ t: 'Item', w: 250 }, { t: 'Value', w: DW - 290 }], [
      ['DC size', `${f1(D.kw, 2)} kW — ${D.n} × ${D.mod.brand} ${D.mod.model}`],
      ['Inverters', E.inverter.label + (E.inverter.optimizer ? ` with ${D.n} × ${E.inverter.optimizer} optimizers` : '')],
      ['AC output', `${f1(E.Itot, 1)} A continuous at ${D.svc.label}`],
      ['Mounting', D.ground ? 'Ground mount' : (D.panels.some(p => p.flatRack) ? 'Roof mount — includes ballasted flat-roof racks' : 'Roof mount, flush to the roof')],
      ['Connection to the service', E.interconnect.method === 'load' ? `Back-fed ${E.pvOcpd} A breaker in the ${D.svc.main} A main panel` : `Supply-side connection with a ${E.pvOcpd} A fused disconnect`],
      ['Modeled production', prod],
      ['Design temperatures', `${f1(T0.low, 0)} °C low (average of each year's coldest day), ${f1(T0.high, 0)} °C high (hot-day value, 99th percentile of daily highs) — ${T0.source}`],
      ['Location', `${f1(D.project.lat, 5)}, ${f1(D.project.lng, 5)} · ${D.project.county || '—'} · ${D.project.utility || '—'}`]
    ]); s += t1.svg; y += t1.h + 34;
    s += heading(x, y, 'SHEET INDEX'); y += 16;
    const t2 = table(x, y, [{ t: 'Sheet', w: 90 }, { t: 'Title', w: 420 }], sheets.map(q => [q[0], q[1]])); s += t2.svg;
    const x2 = x + 560; let y2 = y; s += T(x2, y2 + 12, 'CODES AND STANDARDS', { size: 12, bold: true }); y2 += 30;
    for (const l of ['National Electrical Code (NFPA 70) — article numbers follow the 2020/2023 editions. Confirm the edition adopted by the local authority.', 'Articles 690 (solar PV), 705 (interconnected sources), 240 (overcurrent), 250 (grounding), 310 (conductors).', 'ASCE 7 (wind and snow loads); International Building / Residential / Fire Codes as adopted locally.', 'UL 1741 / IEEE 1547 inverters; UL 2703 racking; UL 61730 modules.', 'Utility interconnection rules of ' + (D.project.utility || 'the serving utility') + '.']) { const p = para(x2, y2, '• ' + l, 92, { size: 11 }); s += p.svg; y2 += p.h + 5; }
    y = Math.max(y + t2.h, y2) + 34;
    s += heading(x, y, 'GENERAL NOTES'); y += 24;
    for (const l of ['Field verify before installation: existing roof framing, main panel busbar rating and condition, wire lengths, equipment locations, fire-code setbacks and pathways, and local amendments.',
      'Wind speed, snow load and soil values are the design values entered for this project. Design temperatures: ' + T0.source + '.',
      site.source ? 'Roof outline and roof-top objects on PV-2 are traced from the ' + site.source + '. They are approximate (about ±0.5 m) and must be confirmed on site.' : 'No surface model was available: PV-2 shows the modules only.']) { const p = para(x, y, '• ' + l, 190, { size: 11.5 }); s += p.svg; y += p.h + 6; }
    return sheet(D, E, 'PV-0', 'Cover sheet', s);
  }

  // PV-1 site plan on an aerial image
  PS.aerial = async function (site) {
    const la = site.center.lat, lo = site.center.lng, ext = Math.max(12, site.extent + 10);
    let z = 21; const mpp = zz => 156543.03392 * Math.cos(la * Math.PI / 180) / Math.pow(2, zz); while (z > 14 && mpp(z) * 640 < ext * 2.6) z--;
    const key = (typeof DS_CONFIG !== 'undefined' && DS_CONFIG.GOOGLE_MAPS_KEY) || '';
    const url = `https://maps.googleapis.com/maps/api/staticmap?center=${la.toFixed(6)},${lo.toFixed(6)}&zoom=${z}&size=640x640&scale=2&maptype=satellite&key=${encodeURIComponent(key)}`;
    const out = { z, mpp: mpp(z), data: null };
    try { const res = await Promise.race([fetch(url), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 15000))]); if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await res.text().catch(() => '')).slice(0, 140)); const blob = await res.blob(); if (!/^image\//.test(blob.type)) throw new Error('not an image');
      out.data = await new Promise((ok, bad) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = bad; fr.readAsDataURL(blob); }); } catch (e) { out.error = String(e.message || e); out.url = url.replace(/key=[^&]+/, 'key=…'); }
    return out;
  };
  function sheetSite(D, E, site) {
    const la = site.center.lat, lo = site.center.lng, A = site.aerial || {}, z = A.z || 20, mpp = () => A.mpp || 0.1;
    const IMG = 880, x0 = 40 + (DW - 40 - IMG) / 2, y0 = 70, url = A.data || '';
    const wx = lng => (lng + 180) / 360 * 256 * Math.pow(2, z), wy = lat => { const sn = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + sn) / (1 - sn)) / (4 * Math.PI)) * 256 * Math.pow(2, z); };
    const k = IMG / 640, px = (lat, lng) => [x0 + IMG / 2 + (wx(lng) - wx(lo)) * k, y0 + IMG / 2 + (wy(lat) - wy(la)) * k];
    let s = heading(40, 44, 'SITE PLAN — AERIAL') + `<clipPath id="cpS"><rect x="${x0}" y="${y0}" width="${IMG}" height="${IMG}"/></clipPath>${url ? `<image href="${esc(url)}" xlink:href="${esc(url)}" x="${x0}" y="${y0}" width="${IMG}" height="${IMG}" preserveAspectRatio="none"/>` : `<rect x="${x0}" y="${y0}" width="${IMG}" height="${IMG}" fill="#eef0f2"/>` + T(x0 + IMG / 2, y0 + 40, 'Aerial image could not be loaded — modules shown in position only.', { size: 12, anchor: 'middle', fill: '#b00020' })}<g clip-path="url(#cpS)">`;
    for (const p of D.panels) { const a = getPanelAngles(p), c = panelCorners(p.center, D.S.panelWidthM, D.S.panelHeightM, p.orientation, a.azimuth); s += `<polygon points="${c.map(q => px(q.lat, q.lng).map(v => v.toFixed(1)).join(',')).join(' ')}" fill="rgba(20,60,160,.55)" stroke="#fff" stroke-width=".7"/>`; }
    s += `</g><rect x="${x0}" y="${y0}" width="${IMG}" height="${IMG}" fill="none" stroke="#000"/>`;
    const m = mpp() / k, nice = [1, 2, 5, 10, 20, 50, 100, 200].map(v => v * 0.3048).find(v => v / m > 90) || 30.48, bx = x0 + 20, byy = y0 + IMG - 22;
    s += `<rect x="${bx - 8}" y="${byy - 22}" width="${nice / m + 16}" height="34" fill="rgba(255,255,255,.85)"/><line x1="${bx}" y1="${byy}" x2="${bx + nice / m}" y2="${byy}" stroke="#000" stroke-width="3"/>` + T(bx, byy - 7, `${Math.round(nice / 0.3048)} ft`, { size: 11, bold: true });
    s += north(x0 + IMG - 46, y0 + 56, 'true north');
    const xr = x0 + IMG + 24; let y = y0 + 10;
    for (const l of ['Blue: PV modules as designed.', 'Image: Google aerial imagery; module positions from the design. Imagery may be older than current site conditions.', 'Property lines, setbacks to lot lines, utility equipment and the path of conduit are not shown. Add from a survey or site visit.', D.ground ? 'Ground array: trenching route to the service to be laid out on site.' : 'Equipment (inverter, disconnect, meter) locations to be marked on site.']) { const p = para(xr, y, l, 34, { size: 11 }); s += p.svg; y += p.h + 10; }
    return sheet(D, E, 'PV-1', 'Site plan', s);
  }
  function north(x, y, label) { return `<g><circle cx="${x}" cy="${y}" r="26" fill="rgba(255,255,255,.9)" stroke="#000"/><path d="M${x} ${y - 22} L${x + 9} ${y + 12} L${x} ${y + 5} L${x - 9} ${y + 12} Z" fill="#000"/>${T(x, y - 30, 'N', { size: 14, bold: true, anchor: 'middle' })}${T(x, y + 40, label, { size: 8.5, anchor: 'middle' })}</g>`; }

  // PV-2 array layout (vector, to scale) with circuit map
  function sheetLayout(D, E, site) {
    const pr = site.proj, polys = D.panels.map(p => { const a = getPanelAngles(p), ct = Math.cos(a.tilt * Math.PI / 180), land = p.orientation === 'LANDSCAPE', c = panelCorners(p.center, D.S.panelWidthM * (land ? ct : 1), D.S.panelHeightM * (land ? 1 : ct), p.orientation, a.azimuth); return { p, a, pts: c.map(q => pr(q.lat, q.lng)), ctr: pr(p.center.latitude, p.center.longitude) }; });
    // circuit assignment: walk plane by plane, row by row
    const order = polys.slice().sort((A, B) => (A.p.segmentIndex || 0) - (B.p.segmentIndex || 0) || (Math.round(B.ctr[1] / 0.8) - Math.round(A.ctr[1] / 0.8)) || A.ctr[0] - B.ctr[0]);
    let gi = 0, used = 0; for (const q of order) { while (E.groups[gi] && used >= E.groups[gi].n) { gi++; used = 0; } q.g = Math.min(gi, Math.max(0, E.groups.length - 1)); used++; }
    let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity; const grow = q => { e0 = Math.min(e0, q[0]); e1 = Math.max(e1, q[0]); n0 = Math.min(n0, q[1]); n1 = Math.max(n1, q[1]); };
    polys.forEach(o => o.pts.forEach(grow)); const ae0 = e0, ae1 = e1, an0 = n0, an1 = n1; site.outlines.forEach(o => o.pts.forEach(grow));
    const AX = 40, AY = 66, AW = DW - 330, AH = SH - 150, sc = Math.min(AW / (e1 - e0 + 4), AH / (n1 - n0 + 4)), ox = AX + (AW - (e1 - e0) * sc) / 2, oy = AY + (AH - (n1 - n0) * sc) / 2;
    const X = e => ox + (e - e0) * sc, Y = n => oy + (n1 - n) * sc, pt = q => X(q[0]).toFixed(1) + ',' + Y(q[1]).toFixed(1);
    const hues = ['#c6dbef', '#fdd0a2', '#c7e9c0', '#dadaeb', '#fcbba1', '#d9f0f7', '#fee8a8', '#e5d5c0', '#f4cae4', '#d5e8d4'];
    let s = heading(40, 44, (D.ground ? 'GROUND ARRAY LAYOUT' : 'ROOF ARRAY LAYOUT') + ' AND CIRCUIT MAP') + `<defs><pattern id="hx" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#b00020" stroke-width="1.2"/></pattern></defs>`;
    for (const o of site.outlines) s += `<polygon points="${o.pts.map(pt).join(' ')}" fill="#f6f6f4" stroke="#000" stroke-width="1.6"/>`;
    for (const o of site.obstructions) s += `<rect x="${X(o.e0).toFixed(1)}" y="${Y(o.n1).toFixed(1)}" width="${((o.e1 - o.e0) * sc).toFixed(1)}" height="${((o.n1 - o.n0) * sc).toFixed(1)}" fill="url(#hx)" stroke="#b00020" stroke-width=".8"/>`;
    const lab = sc * Math.min(D.S.panelWidthM, D.S.panelHeightM) > 15;
    for (const o of polys) { s += `<polygon points="${o.pts.map(pt).join(' ')}" fill="${hues[o.g % hues.length]}" stroke="#000" stroke-width=".8"/>`; if (lab && E.groups[o.g]) s += T(X(o.ctr[0]), Y(o.ctr[1]) + 3.5, E.groups[o.g].id, { size: Math.min(10, sc * 0.5), anchor: 'middle' }); }
    // overall array dimensions
    const ft = m => f1(m / 0.3048, 1) + ' ft', dy = Y(an0) + 22, dx = X(ae0) - 22;
    s += `<line x1="${X(ae0)}" y1="${dy}" x2="${X(ae1)}" y2="${dy}" stroke="#000" stroke-width=".8"/><line x1="${X(ae0)}" y1="${dy - 5}" x2="${X(ae0)}" y2="${dy + 5}" stroke="#000"/><line x1="${X(ae1)}" y1="${dy - 5}" x2="${X(ae1)}" y2="${dy + 5}" stroke="#000"/>` + T((X(ae0) + X(ae1)) / 2, dy + 14, ft(ae1 - ae0) + ' (array extent, east–west)', { size: 10.5, anchor: 'middle' });
    s += `<line x1="${dx}" y1="${Y(an0)}" x2="${dx}" y2="${Y(an1)}" stroke="#000" stroke-width=".8"/><line x1="${dx - 5}" y1="${Y(an0)}" x2="${dx + 5}" y2="${Y(an0)}" stroke="#000"/><line x1="${dx - 5}" y1="${Y(an1)}" x2="${dx + 5}" y2="${Y(an1)}" stroke="#000"/>` + T(dx - 6, (Y(an0) + Y(an1)) / 2, ft(an1 - an0), { size: 10.5, anchor: 'middle', rot: -90 });
    const nice = [2, 5, 10, 20, 50, 100, 200].map(v => v * 0.3048).find(v => v * sc > 80) || 3.048;
    s += `<line x1="${AX}" y1="${SH - 46}" x2="${AX + nice * sc}" y2="${SH - 46}" stroke="#000" stroke-width="3"/>` + T(AX, SH - 53, `${Math.round(nice / 0.3048)} ft`, { size: 11, bold: true }) + T(AX + nice * sc + 12, SH - 42, 'Drawn to scale. Use the bar, not a ruler: printing may resize the sheet.', { size: 10 });
    s += north(AX + AW - 30, AY + 40, site.source ? 'grid north' : 'true north');
    // right column: tables
    const xr = AX + AW + 20, wr = DW - AW - 40; let y = AY;
    const planes = {}; polys.forEach(o => { const k = o.p.isGround ? 'G' : (o.p.flatRack ? 'F' + o.p.segmentIndex + o.p.flatRack.system + Math.round(o.a.azimuth) : 'S' + o.p.segmentIndex); (planes[k] = planes[k] || { n: 0, a: o.a, p: o.p }).n++; });
    const rows = Object.values(planes).sort((a, b) => b.n - a.n).slice(0, 14).map(v => [v.p.isGround ? 'Ground' : (v.p.flatRack ? `Roof ${v.p.segmentIndex + 1} rack` : `Roof ${v.p.segmentIndex + 1}`), String(v.n), f1(v.a.tilt, 0) + '°', f1(v.a.azimuth, 0) + '°']);
    const t1 = table(xr, y, [{ t: 'Plane', w: wr * 0.38 }, { t: 'Modules', w: wr * 0.22, a: 'r' }, { t: 'Tilt', w: wr * 0.18, a: 'r' }, { t: 'Faces', w: wr * 0.22, a: 'r' }], rows, { size: 10.5 }); s += t1.svg; y += t1.h + 18;
    const t2 = table(xr, y, [{ t: 'Circuit', w: wr * 0.3 }, { t: 'Modules', w: wr * 0.25, a: 'r' }, { t: 'Type', w: wr * 0.45 }], E.groups.slice(0, 16).map(g => [g.id, String(g.n), g.kind]).concat(E.groups.length > 16 ? [['…', '', `${E.groups.length} circuits in all`]] : []), { size: 10.5 }); s += t2.svg; y += t2.h + 18;
    const notes = [`Module: ${f1((D.mod.length_mm || 0) / 25.4, 1)} × ${f1((D.mod.width_mm || 0) / 25.4, 1)} in. Sloped modules are drawn as seen from above.`];
    if (site.source) notes.push(`Heavy line: roof edge traced from the ${site.source} (approximate).`);
    if (site.obstructions.length) notes.push(`Red hatch: ${site.obstructions.length} object${site.obstructions.length > 1 ? 's' : ''} standing 0.5 m or more above the roof plane (chimney, roof-top unit, skylight curb or overhanging tree), tallest about ${f1(Math.max(...site.obstructions.map(o => o.h)) / 0.3048, 0)} ft.` + (site.overlaps ? ` ${site.overlaps} module${site.overlaps > 1 ? 's' : ''} sit on or against one — check on site.` : ' No module sits on one.'));
    else if (site.source && !D.ground) notes.push('No object 0.5 m or taller was found standing on the roof planes near the array. Small vents and pipes are below the resolution of the data.');
    if (!D.ground) notes.push('Fire-code access: ridge setbacks and pathways (IFC 1205 / IRC R324.6, typically 18 in. or 36 in.) to be verified against the adopted code.');
    if (D.ground && D.R.mountInfo && D.R.mountInfo.ground) { const g = D.R.mountInfo.ground; notes.push(`Rows: ${f1((g.minPitchM || 0) / 0.3048, 1)} ft centre to centre (closest pair); coverage ratio ${f1((g.gcr || 0) * 100, 0)} %.` + (g.site && g.site.slopePct != null ? ` Ground slope about ${f1(g.site.slopePct, 0)} %.` : '')); }
    notes.push('Circuit map is a starting point: the installer may regroup modules within the limits on PV-4.');
    for (const l of notes) { const p = para(xr, y + 10, l, Math.floor(wr / 5.6), { size: 10.5 }); s += p.svg; y += p.h + 8; }
    return sheet(D, E, 'PV-2', D.ground ? 'Ground array layout' : 'Roof array layout', s);
  }

  // PV-3 single-line diagram
  function sheetSLD(D, E) {
    let s = heading(40, 44, 'SINGLE-LINE DIAGRAM'); const cy = 330, tags = E.circuits;
    const box = (x, w, h, title, lines, o = {}) => { let g = `<rect x="${x}" y="${cy - h / 2}" width="${w}" height="${h}" fill="#fff" stroke="#000" stroke-width="${o.heavy ? 2 : 1.3}" ${o.dash ? 'stroke-dasharray="6 4"' : ''}/>`; g += T(x + w / 2, cy - h / 2 - 8, title, { size: 11.5, bold: true, anchor: 'middle' }); let yy = cy + h / 2 + 16; for (const l of lines) for (const ll of wrap(l, Math.max(18, Math.floor((w + 46) / 5.6)))) { g += T(x + w / 2, yy, ll, { size: 10, anchor: 'middle' }); yy += 13; } return g; };
    const wire = (x1, x2, tag) => `<line x1="${x1}" y1="${cy}" x2="${x2}" y2="${cy}" stroke="#000" stroke-width="1.6"/>` + (tag ? `<circle cx="${(x1 + x2) / 2}" cy="${cy - 20}" r="11" fill="#fff" stroke="#000"/>${T((x1 + x2) / 2, cy - 16, tag, { size: 11, bold: true, anchor: 'middle' })}<line x1="${(x1 + x2) / 2}" y1="${cy - 9}" x2="${(x1 + x2) / 2}" y2="${cy}" stroke="#000" stroke-width=".7"/>` : '');
    const brk = (x, a) => `<path d="M${x - 12} ${cy} q12 -16 24 0" fill="none" stroke="#000" stroke-width="1.6"/><circle cx="${x - 12}" cy="${cy}" r="2.2"/><circle cx="${x + 12}" cy="${cy}" r="2.2"/>${T(x, cy + 17, a + ' A', { size: 9.5, anchor: 'middle' })}`;
    const sw = (x) => `<line x1="${x - 13}" y1="${cy}" x2="${x + 9}" y2="${cy - 13}" stroke="#000" stroke-width="1.6"/><circle cx="${x - 13}" cy="${cy}" r="2.2"/><circle cx="${x + 13}" cy="${cy}" r="2.2"/>`;
    const fuse = (x, a) => `<rect x="${x - 11}" y="${cy - 5}" width="22" height="10" fill="#fff" stroke="#000" stroke-width="1.3"/><line x1="${x - 11}" y1="${cy}" x2="${x + 11}" y2="${cy}" stroke="#000" stroke-width=".8"/>${T(x, cy + 19, a + ' A', { size: 9.5, anchor: 'middle' })}`;
    const gnd = (x, y) => `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 16}" stroke="#000"/><line x1="${x - 10}" y1="${y + 16}" x2="${x + 10}" y2="${y + 16}" stroke="#000"/><line x1="${x - 6}" y1="${y + 20}" x2="${x + 6}" y2="${y + 20}" stroke="#000"/><line x1="${x - 3}" y1="${y + 24}" x2="${x + 3}" y2="${y + 24}" stroke="#000"/>`;
    const micro = E.topology === 'micro', se = E.inverter.se, load = E.interconnect.method === 'load', three = D.svc.three;
    // chain of nodes
    const nodes = [];
    nodes.push({ w: 150, h: 120, title: 'PV ARRAY', lines: [`(${D.n}) ${D.mod.brand} ${D.mod.model}`, `${f1(D.kw, 2)} kW DC`, micro ? `(${D.n}) ${E.inverter.model} microinverters, one per module` : (se ? `(${D.n}) ${E.inverter.optimizer || ''} optimizers, one per module` : 'module-level rapid-shutdown devices'), `${E.groups.length} ${micro ? 'branch circuit' : 'string'}${E.groups.length > 1 ? 's' : ''}: ${summarize(E.groups)}`], draw: (x) => { let g = ''; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) g += `<rect x="${x + 22 + j * 36}" y="${cy - 44 + i * 30}" width="32" height="26" fill="#eef3fb" stroke="#000" stroke-width=".8"/><line x1="${x + 22 + j * 36}" y1="${cy - 31 + i * 30}" x2="${x + 54 + j * 36}" y2="${cy - 31 + i * 30}" stroke="#000" stroke-width=".4"/>`; return g; } });
    if (micro) { nodes.push({ w: 70, h: 60, title: 'ROOF J-BOX', lines: ['NEMA 3R', 'trunk cable to THWN-2'], tagIn: '2', draw: x => `<circle cx="${x + 35}" cy="${cy}" r="4"/>` }); nodes.push({ w: 120, h: 110, title: 'AC COMBINER', lines: [E.combiner.label], tagIn: '2', draw: x => brk(x + 60, 20) }); }
    else {
      nodes.push({ w: 130, h: 110, title: (E.inverter.count > 1 ? `INVERTERS (${E.inverter.count})` : 'INVERTER'), lines: [E.inverter.model, `${f1(E.inverter.Iu, 1)} A AC each`, se ? 'integrated DC disconnect and rapid shutdown' : 'DC disconnect at inverter', 'UL 1741'], tagIn: se ? '2' : '1', draw: x => `<line x1="${x}" y1="${cy + 55}" x2="${x + 130}" y2="${cy - 55}" stroke="#000" stroke-width=".8"/>${T(x + 30, cy - 22, 'DC', { size: 12, bold: true, anchor: 'middle' })}${T(x + 100, cy + 34, 'AC', { size: 12, bold: true, anchor: 'middle' })}` });
      if (E.combiner) nodes.push({ w: 120, h: 110, title: 'AC COMBINER', lines: [E.combiner.label], tagIn: se ? '3' : '2', draw: x => brk(x + 60, E.combiner.each) });
    }
    nodes.push({ w: 110, h: 90, title: 'AC DISCONNECT', lines: [`${BUS_STD.concat([30, 60]).sort((a, b) => a - b).find(b => b >= E.pvOcpd)} A, ${three ? '3' : '2'}-pole, ${load ? 'non-fused' : 'fused ' + E.pvOcpd + ' A'}`, 'lockable, visible blade, NEMA 3R', 'within sight of the meter where the utility requires'], tagIn: E.feeder.tag, draw: x => sw(x + 38) + (load ? '' : fuse(x + 80, E.pvOcpd)) });
    if (load) nodes.push({ w: 170, h: 150, title: 'MAIN SERVICE PANEL', lines: [`${D.svc.main} A bus, ${D.svc.main} A main breaker` + (D.svc.upgraded ? ' — NEW' : ' — existing'), `${E.pvOcpd} A back-fed PV breaker at the end of the bus opposite the main`], tagIn: E.feeder.tag, heavy: true, draw: x => brk(x + 36, E.pvOcpd) + `<line x1="${x + 70}" y1="${cy - 60}" x2="${x + 70}" y2="${cy + 60}" stroke="#000" stroke-width="4"/>` + brk(x + 122, D.svc.main) + T(x + 70, cy + 72, 'bus', { size: 9, anchor: 'middle' }) + `<line x1="${x + 70}" y1="${cy + 40}" x2="${x + 100}" y2="${cy + 40}" stroke="#000"/>` + T(x + 104, cy + 44, 'loads', { size: 9 }) });
    else { nodes.push({ w: 96, h: 80, title: 'SUPPLY-SIDE TAP', lines: [], tagIn: E.feeder.tag, draw: x => `<circle cx="${x + 48}" cy="${cy}" r="5"/><line x1="${x + 48}" y1="${cy}" x2="${x + 48}" y2="${cy + 40}" stroke="#000" stroke-width="1.6"/>` });
      nodes.push({ w: 130, h: 120, title: 'MAIN SERVICE PANEL', lines: [`${D.svc.main} A bus, ${D.svc.main} A main breaker` + (D.svc.upgraded ? ' — NEW' : ' — existing'), 'tap between the meter and the main breaker, listed connectors (NEC 705.11)'], dash: false, below: true, draw: x => '' }); }
    nodes.push({ w: 70, h: 70, title: 'UTILITY METER', lines: ['bi-directional (net)', D.project.utility || ''], draw: x => `<circle cx="${x + 35}" cy="${cy}" r="22" fill="#fff" stroke="#000" stroke-width="1.4"/>${T(x + 35, cy + 5, 'M', { size: 16, bold: true, anchor: 'middle' })}` });
    nodes.push({ w: 90, h: 70, title: 'UTILITY GRID', lines: [D.svc.label], draw: x => `<path d="M${x + 20} ${cy} q8 -18 16 0 t16 0 t16 0" fill="none" stroke="#000" stroke-width="1.6"/>` });
    const inline = nodes.filter(nd => !nd.below), totalW = inline.reduce((a, nd) => a + nd.w, 0), gap = Math.max(38, Math.min(84, (DW - 60 - totalW) / (inline.length - 1)));
    let x = 40 + Math.max(0, (DW - 40 - totalW - gap * (inline.length - 1)) / 2), prevEnd = null, tapX = null;
    for (const nd of nodes) {
      if (nd.below) { const bx = tapX - nd.w / 2, by = cy + 150; s += `<line x1="${tapX}" y1="${cy + 40}" x2="${tapX}" y2="${by}" stroke="#000" stroke-width="1.6"/><rect x="${bx - 30}" y="${by}" width="${nd.w + 60}" height="96" fill="#fff" stroke="#000" stroke-width="2"/>` + T(tapX, by + 20, nd.title, { size: 11.5, bold: true, anchor: 'middle' }); let ly = by + 38; nd.lines.forEach(l => wrap(l, 34).forEach(ll => { s += T(tapX, ly, ll, { size: 9.5, anchor: 'middle' }); ly += 12; })); s += gnd(bx + nd.w + 14, by + 96); continue; }
      if (prevEnd != null) s += wire(prevEnd, x, nd.tagIn);
      s += box(x, nd.w, nd.h, nd.title, nd.lines, nd) + nd.draw(x);
      if (/SUPPLY-SIDE/.test(nd.title)) tapX = x + 48;
      if (/MAIN SERVICE/.test(nd.title)) s += gnd(x + nd.w - 20, cy + nd.h / 2);
      prevEnd = x + nd.w; x += nd.w + gap;
    }
    s += T(40, 92, `Equipment grounding conductor runs with every circuit. Grounding electrode system: existing, to be verified and bonded per NEC 250. Rapid shutdown: ${micro || se ? 'module-level electronics, initiated by opening the AC disconnect' : 'listed module-level devices with an initiator at the service'} (NEC 690.12).`, { size: 10.5 });
    // conductor schedule
    let y = 640; s += T(40, y, 'CONDUCTOR AND OVERCURRENT SCHEDULE', { size: 13, bold: true }); y += 10;
    const t = table(40, y, [{ t: 'Tag', w: 44 }, { t: 'From → to', w: 300 }, { t: 'Current', w: 110 }, { t: 'Overcurrent device', w: 120 }, { t: 'Conductors', w: 250 }, { t: 'Ground', w: 96 }, { t: 'Raceway', w: 120 }, { t: 'Length / drop', w: DW - 1080 }],
      tags.map(c => [c.tag, `${c.from} → ${c.to}`, c.kind === 'dc-module' ? `${f1(c.I, 1)} A Isc` : `${f1(c.I, 1)} A (${f1(c.I125, 1)} A ×1.25)`, c.ocpd ? `${c.ocpd} A ${c.ocpdType}${c.ph3 ? ', 3-pole' : (c.dc ? '' : ', 2-pole')}` : 'none required', c.wire, c.egc && /^\d|\//.test(c.egc) ? cuName(c.egc) + ' Cu' : (c.egc || '—'), c.conduit, c.len ? `${c.len} ft · ${f1(c.vd, 2)} %` : '—']), { size: 10.5 });
    s += t.svg; y += t.h + 16;
    s += T(40, y, `Total voltage drop array to service: ${f1(E.vdTotal, 2)} %. See PV-4 for the sizing steps.`, { size: 10.5 });
    return sheet(D, E, 'PV-3', 'Single-line diagram', s);
  }
  function summarize(groups) { const m = {}; groups.forEach(g => { m[g.n] = (m[g.n] || 0) + 1; }); return Object.keys(m).sort((a, b) => b - a).map(k => `${m[k]} × ${k}`).join(', ') + ' modules'; }

  // PV-4 electrical calculations
  function sheetCalcs(D, E, T0) {
    let s = heading(40, 44, 'ELECTRICAL CALCULATIONS'), y = 62; const x = 40, W = DW - 20;
    const tA = table(x, y, [{ t: 'Design input', w: 300 }, { t: 'Value', w: W - 300 }], [
      ['Low design temperature', `${f1(T0.low, 1)} °C — average of the coldest day of each year${T0.years ? ` over ${T0.years} years (coldest on record ${f1(T0.recordLow, 1)} °C)` : ''}`],
      ['High design temperature', `${f1(T0.high, 1)} °C — 99th percentile of daily highs → 90 °C conductor correction factor ${tempCorr90(T0.high)}`],
      ['Temperature source', T0.source + (T0.fallback ? '' : '. A gridded record reads a little milder than an airport station: compare with ASHRAE values for the nearest station before sealing.')],
      ['Module', `${D.mod.brand} ${D.mod.model}: Voc ${D.mod.voc || '—'} V, Vmp ${D.mod.vmp || '—'} V, Isc ${D.mod.isc || '—'} A, Imp ${D.mod.imp || '—'} A; Voc at the low design temperature ${E.vocCold ? f1(E.vocCold, 1) + ' V' : '—'} (coefficient ${E.tcVoc} %/°C)`],
      ['Inverter output', `${E.inverter.label}: ${f1(E.inverter.Iu, 2)} A each → ${f1(E.Itot, 1)} A total continuous at ${E.acVolts} V`]
    ], { size: 10.5 }); s += tA.svg; y += tA.h + 14;
    s += T(x, y + 10, 'CHECKS', { size: 12.5, bold: true }); y += 18;
    const tB = table(x, y, [{ t: 'Check', w: 330 }, { t: 'Calculated', w: 330 }, { t: 'Limit', w: 300 }, { t: 'Reference', w: 190 }, { t: 'Result', w: W - 1150 }], E.checks.map(c => [c.name, c.value, c.limit, c.ref, c.pass == null ? 'CONFIRM' : (c.pass ? 'OK' : (c.failText ? 'NOTE: ' + c.failText : 'FAIL'))]), { size: 10.5 }); s += tB.svg; y += tB.h + 14;
    s += T(x, y + 10, 'CONDUCTOR SIZING — each conductor must pass all three tests', { size: 12.5, bold: true }); y += 18;
    const rows = E.circuits.filter(c => c.cond).map(c => [c.tag, `${f1(c.I, 1)} A`, `${f1(c.I125, 1)} A ≤ ${c.cond.a75} A`, `${f1(CU[cuIdx(c.cond.sz)].a90 * c.cond.sets, 0)} A × ${c.cond.ct} × ${c.cond.cf} = ${f1(c.cond.a90, 1)} A ≥ ${f1(c.I, 1)} A`, c.ocpd ? `${c.ocpd} A device on ${f1(c.cond.amp, 0)} A wire` : 'no device', `${(c.cond.sets > 1 ? c.cond.sets + ' × ' : '') + cuName(c.cond.sz)}`, `${c.dc ? 2 : (c.ph3 ? '√3' : 2)} × ${c.len} ft × ${f1(c.cond.r, 3)} Ω/kft × ${f1(c.I, 1)} A ÷ ${f1(c.volts, 0)} V = ${f1(c.vd, 2)} %`]);
    const tC = table(x, y, [{ t: 'Tag', w: 40 }, { t: 'Continuous current', w: 110 }, { t: '1. Terminals (75 °C): 125 % of current', w: 180 }, { t: '2. Conditions of use (90 °C × temperature × bundling)', w: 280 }, { t: '3. Protection', w: 190 }, { t: 'Selected', w: 110 }, { t: 'Voltage drop', w: W - 910 }], rows, { size: 10.5 }); s += tC.svg; y += tC.h + 14;
    s += T(x, y + 10, 'CONNECTION TO THE SERVICE', { size: 12.5, bold: true }); y += 26;
    const ic = E.interconnect; const txt = ic.method === 'load' ? `Load-side connection. A ${ic.bus} A busbar may carry ${f1(1.2 * ic.bus, 0)} A of supply breakers; with the ${ic.main} A main, up to ${f1(ic.allowed, 0)} A of PV breaker fits. The ${ic.pvOcpd} A PV breaker fits, at the end of the bus opposite the main, with the "do not relocate" label (NEC 705.12(B)(3)(2)).`
      : `Supply-side connection. A ${ic.bus} A busbar with a ${ic.main} A main can accept at most ${f1(ic.allowed, 0)} A of PV breaker; this system needs ${ic.pvOcpd} A. The PV feeder therefore connects between the meter and the main breaker through a ${ic.pvOcpd} A fused, service-rated disconnect (NEC 705.11). Utility approval of the tap is required. Other options: a larger service, a main-breaker derate if the load calculation allows, or a smaller inverter output.`;
    const p0 = para(x, y, txt, 205, { size: 11 }); s += p0.svg; y += p0.h + 12;
    s += T(x, y + 10, 'ASSUMPTIONS AND OPEN ITEMS', { size: 12.5, bold: true }); y += 28;
    for (const l of E.assumptions.concat(E.notes)) { const p = para(x, y, '• ' + l, 205, { size: 10.5 }); s += p.svg; y += p.h + 4; }
    return sheet(D, E, 'PV-4', 'Electrical calculations', s);
  }

  // PV-5 structural
  function sheetStructural(D, E, ST) {
    let s = heading(40, 44, 'STRUCTURAL SUMMARY — ' + (ST.kind === 'ground' ? 'GROUND MOUNT' : 'ROOF MOUNT')), y = 62;
    const t = table(40, y, [{ t: 'Item', w: 260 }, { t: 'Value', w: DW - 20 - 260 - 300 }, { t: 'Result', w: 300 }], ST.rows.map(r => [r[0], r[1], r[2] ? (/^(OVER|over)/.test(r[2]) ? r[2].replace(/^over/, 'OVER') : (/^By /.test(r[2]) ? r[2] : 'OK — ' + r[2])) : '']), { size: 11 }); s += t.svg; y += t.h + 26;
    for (const l of ST.notes) { const p = para(40, y, '• ' + l, 200, { size: 11 }); s += p.svg; y += p.h + 6; }
    return sheet(D, E, 'PV-5', 'Structural summary', s);
  }

  // PV-6 labels
  function sheetLabels(D, E) {
    let s = heading(40, 44, 'WARNING LABELS AND PLACARDS'); const micro = E.topology === 'micro';
    const L = [];
    L.push({ c: '#c62828', t: 'PHOTOVOLTAIC SYSTEM DISCONNECT', b: [], where: 'AC disconnect', ref: 'NEC 690.13(B)' });
    L.push({ c: '#c62828', t: 'WARNING — ELECTRIC SHOCK HAZARD', b: ['TERMINALS ON THE LINE AND LOAD SIDES MAY BE', 'ENERGIZED IN THE OPEN POSITION'], where: 'AC disconnect', ref: 'NEC 690.13(B)' });
    L.push({ c: '#c62828', t: 'PHOTOVOLTAIC AC POWER SOURCE', b: [`RATED AC OUTPUT CURRENT: ${f1(E.Itot, 1)} A`, `NOMINAL OPERATING AC VOLTAGE: ${E.acVolts} V`], where: 'Point of connection', ref: 'NEC 690.54' });
    L.push({ c: '#f9a825', dark: true, t: 'SOLAR PV SYSTEM EQUIPPED WITH RAPID SHUTDOWN', b: ['TURN RAPID SHUTDOWN SWITCH TO THE "OFF" POSITION', 'TO SHUT DOWN PV SYSTEM AND REDUCE', 'SHOCK HAZARD IN THE ARRAY'], where: 'Service equipment, within 3 ft', ref: 'NEC 690.56(C)' });
    L.push({ c: '#c62828', t: 'RAPID SHUTDOWN SWITCH FOR SOLAR PV SYSTEM', b: [], where: 'At the initiating switch', ref: 'NEC 690.56(C)(2)' });
    if (E.interconnect.method === 'load') L.push({ c: '#c62828', t: 'WARNING — POWER SOURCE OUTPUT CONNECTION', b: ['DO NOT RELOCATE THIS OVERCURRENT DEVICE'], where: 'Beside the back-fed PV breaker', ref: 'NEC 705.12(B)(3)(2)' });
    L.push({ c: '#c62828', t: 'WARNING — DUAL POWER SOURCE', b: ['SECOND SOURCE IS PHOTOVOLTAIC SYSTEM'], where: 'Main service panel', ref: 'NEC 705.12(C)' });
    L.push({ c: '#c62828', t: 'CAUTION — MULTIPLE SOURCES OF POWER', b: ['PV DISCONNECT LOCATED: ____________________', '(installer to fill in and add a location map)'], where: 'Service equipment — directory', ref: 'NEC 705.10' });
    if (!micro) { L.push({ c: '#c62828', t: 'PHOTOVOLTAIC DC DISCONNECT', b: [`MAXIMUM DC VOLTAGE: ${f1(E.dcMaxV || 0, 0)} V`], where: 'Inverter DC disconnect', ref: 'NEC 690.53' }); L.push({ c: '#c62828', t: 'WARNING: PHOTOVOLTAIC POWER SOURCE', b: [], where: 'DC raceways and boxes, every 10 ft', ref: 'NEC 690.31(D)(2)' }); }
    const cw = (DW - 60) / 3, ch = 148; L.forEach((l, i) => { const x = 40 + (i % 3) * (cw + 10), y = 74 + Math.floor(i / 3) * (ch + 56);
      s += `<rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="6" fill="${l.c}" stroke="#000"/>`; const fg = l.dark ? '#000' : '#fff';
      const tl = wrap(l.t, 30); tl.forEach((q, j) => { s += T(x + cw / 2, y + 34 + j * 22, q, { size: 18, bold: true, anchor: 'middle', fill: fg }); });
      l.b.forEach((q, j) => { s += T(x + cw / 2, y + 40 + tl.length * 22 + j * 17, q, { size: 12.5, bold: true, anchor: 'middle', fill: fg }); });
      s += T(x + 2, y + ch + 16, `${l.where} — ${l.ref}`, { size: 10.5 }); });
    s += T(40, SH - 44, 'Labels: reflective, weather-resistant, permanently fixed; red background with white letters (rapid-shutdown label yellow where required). Wording and article numbers follow NEC 2020/2023 — match the edition adopted locally.', { size: 10.5 });
    return sheet(D, E, 'PV-6', 'Labels and placards', s);
  }

  // PV-7 materials
  function sheetBOM(D, E, bom) {
    let s = heading(40, 44, 'BILL OF MATERIALS'); const rows = bom.filter(i => !/Warranty/i.test(i.category)).map(i => [i.category, i.name, String(i.qty)]);
    const el = []; for (const c of E.circuits) { if (!c.cond) continue; const mult = c.kind === 'branch' ? E.inverter.branches : (c.kind === 'dc-string' ? E.groups.length : (c.kind === 'inv-out' ? E.inverter.count : 1)); const nW = (c.ph3 ? 3 : 2) + (c.neutral ? 1 : 0);
      el.push(['Wire — circuit ' + c.tag, `${cuName(c.cond.sz)} Cu ${c.dc ? 'PV wire / THWN-2' : 'THWN-2'}`, `${Math.ceil(c.len * nW * c.cond.sets * mult * 1.1)} ft`]); el.push(['Ground — circuit ' + c.tag, `${cuName(c.egc)} Cu, green`, `${Math.ceil(c.len * mult * 1.1)} ft`]); el.push(['Raceway — circuit ' + c.tag, c.conduit, `${Math.ceil(c.len * Math.ceil(mult / 4) * 1.1)} ft`]); }
    if (E.combiner) el.push(['AC combiner', E.combiner.label, '1']);
    el.push(['AC disconnect', `${E.interconnect.method === 'load' ? 'Non-fused' : 'Fused, service-rated, with ' + E.pvOcpd + ' A fuses'}, ${D.svc.three ? '3' : '2'}-pole, lockable, NEMA 3R`, '1']);
    if (E.interconnect.method === 'load') el.push(['PV breaker', `${E.pvOcpd} A ${D.svc.three ? '3' : '2'}-pole, listed for the main panel`, '1']);
    el.push(['Labels', 'Placard set per PV-6', '1 set']);
    const half = Math.ceil(rows.length / 1), w = (DW - 40) / 2;
    const t1 = table(40, 64, [{ t: 'Category', w: w * 0.28 }, { t: 'Item (from the design)', w: w * 0.58 }, { t: 'Qty', w: w * 0.14, a: 'r' }], rows.slice(0, half), { size: 10.5 }); s += t1.svg;
    const t2 = table(40 + w + 20, 64, [{ t: 'Electrical balance of system (lengths include 10 % spare)', w: w * 0.32 }, { t: 'Item (from PV-3 / PV-4)', w: w * 0.5 }, { t: 'Qty', w: w * 0.18, a: 'r' }], el, { size: 10.5 }); s += t2.svg;
    s += T(40, SH - 44, 'Wire and raceway quantities follow the typed run lengths. Fittings, straps, connectors and small hardware are not itemised.', { size: 10.5 });
    return sheet(D, E, 'PV-7', 'Bill of materials', s);
  }

  // ═══════════ BUILD + OPEN ═══════════
  PS.build = async function () {
    const D = PS.collect();
    if (!D.n) throw new Error('There are no panels in the design yet. Place panels and press Calculate first.');
    const [T0, site] = await Promise.all([PS.designTemps(D.project.lat, D.project.lng), PS.site(D)]);
    site.aerial = await PS.aerial(site);
    const E = PS.electrical(D, T0), bom = (typeof computeBOM === 'function' ? computeBOM() : []) || [], ST = PS.structural(D, bom);
    const index = [['PV-0', 'Cover sheet'], ['PV-1', 'Site plan (aerial)'], ['PV-2', D.ground ? 'Ground array layout and circuit map' : 'Roof array layout and circuit map'], ['PV-3', 'Single-line diagram'], ['PV-4', 'Electrical calculations'], ['PV-5', 'Structural summary'], ['PV-6', 'Labels and placards'], ['PV-7', 'Bill of materials']];
    const sheets = [sheetCover(D, E, T0, site, index), sheetSite(D, E, site), sheetLayout(D, E, site), sheetSLD(D, E), sheetCalcs(D, E, T0), sheetStructural(D, E, ST), sheetLabels(D, E), sheetBOM(D, E, bom)];
    return { D, E, T0, site, ST, bom, sheets, index };
  };
  PS.html = function (r) {
    const title = 'Plan set — ' + (r.D.project.address || r.D.project.name);
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>@page{size:17in 11in;margin:0}body{margin:0;background:#5b6470;font-family:Helvetica,Arial,sans-serif}.bar{position:sticky;top:0;z-index:5;background:#101820;color:#fff;padding:10px 16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}.bar b{margin-right:auto;font-size:14px}.bar button{font:inherit;font-size:13px;padding:7px 14px;border-radius:6px;border:1px solid #fff;background:#fff;color:#101820;cursor:pointer}.bar span{font-size:12px;opacity:.85}.pg{margin:18px auto;width:min(96vw,1632px);background:#fff;box-shadow:0 4px 18px rgba(0,0,0,.35)}.pg svg{display:block;width:100%;height:auto}
@media print{.bar{display:none}body{background:#fff}.pg{margin:0;width:17in;height:11in;box-shadow:none;page-break-after:always;break-after:page}.pg svg{width:17in;height:11in}}</style></head><body>
<div class="bar"><b>${esc(title)}</b><span>${r.sheets.length} sheets · 11 × 17 in landscape</span><button id="bp">Print / save as PDF</button><button id="bs">Download sheets as SVG</button></div>
${r.sheets.map(s => `<div class="pg">${s}</div>`).join('\n')}
</body></html>`;
  };
  PS.open = async function (win) {
    const r = await PS.build();
    const w = win || window.open('', '_blank'); if (!w) throw new Error('The browser blocked the new window. Allow pop-ups for this site and try again.');
    w.document.open(); w.document.write(PS.html(r)); w.document.close();
    const wire = () => { const d = w.document, bp = d.getElementById('bp'), bs = d.getElementById('bs'); if (!bp) return;
      bp.onclick = () => w.print();
      bs.onclick = () => { d.querySelectorAll('.pg svg').forEach((sv, i) => setTimeout(() => { const blob = new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(sv)], { type: 'image/svg+xml' }), a = d.createElement('a'); a.href = URL.createObjectURL(blob); a.download = (sv.getAttribute('data-sheet') || 'sheet-' + i) + '.svg'; d.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }, i * 350)); }; };
    wire(); PS.last = r; return r;
  };
  window.SMPlanSet = PS;
})();
