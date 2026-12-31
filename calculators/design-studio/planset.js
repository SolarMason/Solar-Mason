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
  const ENPHASE = { 'IQ8+': [1.21, 60], 'IQ8M': [1.35, 60], 'IQ8A': [1.45, 60], 'IQ8H': [1.58, 60], 'IQ8P': [1.98, 65], 'IQ8P-3P': [2.28, 63], 'IQ8H-3P': [1.83, 60] };

  // Short-circuit "C" values, 600 V copper, three single conductors: [steel conduit, non-magnetic conduit] — Bussmann point-to-point method, Table 2.
  const CVAL = { '14': [389, 389], '12': [617, 617], '10': [981, 982], '8': [1557, 1559], '6': [2425, 2430], '4': [3806, 3826], '3': [4774, 4811], '2': [5907, 6044], '1': [7293, 7493], '1/0': [8925, 9317], '2/0': [10755, 11424], '3/0': [12844, 13923], '4/0': [15082, 16673], '250': [16483, 18594], '300': [18177, 20868], '350': [19704, 22737], '400': [20566, 24297], '500': [22185, 26706] };
  // Typical transformer impedance (%Z, nameplate) by kVA — Bussmann Table 5. Used only until the real nameplate value is typed in.
  const XF3 = [45, 75, 112.5, 150, 225, 300, 500, 750, 1000, 1500, 2000, 2500], XF1 = [25, 37.5, 50, 75, 100, 167];
  const xfZ = (kva, three, V) => !three ? (kva <= 75 ? 1.5 : 1.6) : kva >= 2000 ? 4.0 : kva >= 750 ? 3.5 : V > 300 ? (kva <= 112.5 ? 1.0 : kva <= 300 ? 1.2 : 1.3) : ({ 45: 1.0, 75: 1.0, 112.5: 1.11, 150: 1.07, 225: 1.12, 300: 1.11, 500: 1.24 }[kva] || 1.0);
  const AIC_STD = [10, 14, 18, 22, 25, 35, 42, 65, 100, 200];
  const KCMIL = { '14': 4.11, '12': 6.53, '10': 10.38, '8': 16.51, '6': 26.24, '4': 41.74, '3': 52.62, '2': 66.36, '1': 83.69, '1/0': 105.6, '2/0': 133.1, '3/0': 167.8, '4/0': 211.6, '250': 250, '300': 300, '350': 350, '400': 400, '500': 500 };
  // Grounding electrode conductor, copper, by the largest service conductor (NEC Table 250.66).
  const gecFor = kc => kc <= 66.4 ? '8' : kc <= 105.6 ? '6' : kc <= 167.8 ? '4' : kc <= 350 ? '2' : kc <= 600 ? '1/0' : kc <= 1100 ? '2/0' : '3/0';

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
      lenDc: Math.max(5, parseFloat($v('ds-ps-len-array')) || 60), lenAc: Math.max(5, parseFloat($v('ds-ps-len-service')) || 30),
      bat: (S.batterySelection && S.batterySizing && S.batterySizing.count > 0) ? { spec: S.batterySelection, count: S.batterySizing.count } : null,
      F: (typeof psFormValues === 'function' ? psFormValues() : {}), equip: Object.assign({}, S.psEquip || {}), parcel: S.psParcel ? S.psParcel.slice() : null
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
    if (!mod.datasheet) E.notes.push(`Module values for ${mod.brand || ''} ${mod.model || ''} (Voc ${mod.voc || '—'} V, Isc ${mod.isc || '—'} A, size, weight) are catalogue entries that have not been checked against the maker's data sheet. Confirm them before submitting.`);
    E.vocCold = vocCold; E.tcVoc = tc;
    const ambAc = T.high;                 // conduits assumed ≥ 7/8 in. above the roof: no rooftop adder
    E.assumptions.push('Raceways on the roof are held at least 7/8 in. above the surface (no rooftop temperature adder). Terminals are rated 75 °C. Conductors are copper THWN-2 / PV wire rated 90 °C.');
    const vdrop = (I, L, r, volts, ph3) => (ph3 ? Math.sqrt(3) : 2) * L * r / 1000 * I / volts * 100;
    const add = (c) => { E.circuits.push(c); return c; };
    const mkCircuit = (tag, from, to, I, o) => {
      const ocpd = o.ocpd || nextOcpd(1.25 * I), ccc = o.ccc || (o.ph3 ? 3 : 2), cond = pickConductor(I, ocpd, ccc, ambAc, o.minSz);
      const egc = egcFor(ocpd), nWires = (o.ph3 ? 3 : 2) + (o.neutral ? 1 : 0), L = o.len;
      const c = { tag, from, to, I, I125: 1.25 * I, ocpd, ocpdType: o.ocpdType || 'breaker', volts: o.volts, ph3: !!o.ph3, dc: !!o.dc, len: L, neutral: !!o.neutral, kind: o.kind || '', note: o.note || '', _o: o, _ocpd: ocpd, _ccc: ccc, _nW: nWires };
      if (cond) {
        c.cond = cond; c.egc = egc; c.wire = `${cond.sets > 1 ? cond.sets + ' sets of ' : ''}(${nWires}) ${cuName(cond.sz)} Cu ${o.insul || 'THWN-2'}`;
        c.conduit = o.free ? o.free : conduitFor([[cond.sz, nWires * (o.circuitsInConduit || 1)], [egc, 1]]);
        c.vd = vdrop(I, L, cond.r, o.volts, o.ph3);
      } else { c.wire = 'beyond table — engineer to size'; c.egc = egc; c.conduit = '—'; c.vd = NaN; E.notes.push(`Circuit ${tag}: current is beyond the sizing table; engineer to size.`); }
      return add(c);
    };
    // Step a circuit up one wire size (voltage drop). The ground grows in proportion (NEC 250.122(B)).
    const upsize = (c) => {
      if (!c.cond || c.cond.sets > 1) return false; const i = cuIdx(c.cond.sz), b = cuIdx(c.base || c.cond.sz); if (i < 0 || i >= CU.length - 1 || i - b >= 3) return false;
      const o = c._o, cond = pickConductor(c.I, c._ocpd, c._ccc, ambAc, CU[i + 1].sz); if (!cond || cond.sets > 1) return false;
      if (!c.base) { c.base = c.cond.sz; c.baseVd = c.vd; c.baseEgc = c.egc; }
      const ratio = CU[cuIdx(c.base)].r / CU[cuIdx(cond.sz)].r, eb = CU[cuIdx(c.baseEgc)], eg = CU.find(q => q.r <= eb.r / ratio + 1e-9) || CU[CU.length - 1];
      c.cond = cond; c.egc = cuIdx(eg.sz) > cuIdx(cond.sz) ? cond.sz : eg.sz;
      c.wire = `(${c._nW}) ${cuName(cond.sz)} Cu ${o.insul || 'THWN-2'}`; c.conduit = o.free ? o.free : conduitFor([[cond.sz, c._nW * (o.circuitsInConduit || 1)], [c.egc, 1]]);
      c.vd = vdrop(c.I, c.len, cond.r, o.volts, o.ph3); return true;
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
      const Iinv = inv.maxAcA || Math.ceil((inv.ratedAC * 1000 / ((inv3 ? Math.sqrt(3) : 1) * invV)) * 2) / 2;
      Itot = Iinv * count;
      E._invV = invV; E._inv3 = inv3;
      let left = n; for (let s = 0; s < strings; s++) { const q = Math.min(perString, left); if (q > 0) E.groups.push({ id: 'S' + (s + 1), n: q, kind: 'string' }); left -= q; }
      E.inverter = { label: `${count} × ${se ? 'SolarEdge ' : ''}${inv.model} inverter`, model: inv.model, count, Iu: Iinv, strings: E.groups.length, perString, optimizer, se };
      if (se) {
        const opt = (INVERTER_DB.solaredge.optimizer || []).find(o => o.model === optimizer) || {};
        E.checks.push({ name: 'Module cold open-circuit voltage vs. optimizer input limit', value: vocCold ? f1(vocCold) + ' V' : 'module Voc not on file', limit: opt.maxVoc ? opt.maxVoc + ' V max (' + optimizer + ')' : 'confirm on data sheet', pass: vocCold && opt.maxVoc ? vocCold <= opt.maxVoc : null, ref: 'NEC 690.7' });
        E.checks.push({ name: 'Optimizers per string', value: Math.max(...E.groups.map(g => g.n)) + ' longest · ' + Math.min(...E.groups.map(g => g.n)) + ' shortest', limit: (inv.maxPerString || '—') + ' max; minimum per the inverter data sheet', pass: inv.maxPerString ? Math.max(...E.groups.map(g => g.n)) <= inv.maxPerString : null, ref: 'manufacturer limit' });
        const sKw = Math.max(...E.groups.map(g => g.n)) * (mod.w || 0) / 1000;
        if (inv.maxStringKw) E.checks.push({ name: 'String power', value: f1(sKw, 2) + ' kW longest string', limit: inv.maxStringKw + ' kW max', pass: sKw <= inv.maxStringKw + 1e-6, ref: 'manufacturer limit' });
        const vdc = inv.maxDcV || (inv3 ? 1000 : 480);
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
      mkCircuit(tagInv, count > 1 ? 'Each inverter AC output' : 'Inverter AC output', count > 1 ? 'AC combiner panel' : 'AC disconnect', Iinv, { len: 10, volts: invV, ph3: inv3, neutral: true, kind: 'inv-out', note: count > 1 ? `${count} identical circuits.` : '' });
      if (count > 1) { const each = nextOcpd(1.25 * Iinv), bus = BUS_STD.find(b => b >= Math.max(each * count, nextOcpd(1.25 * Itot))) || 4000; E.combiner = { bus, breakers: count, each, label: `AC combiner panel, ${bus} A bus, (${count}) ${each} A ${inv3 ? '3' : '2'}-pole breakers` }; }
    } else {
      const inv = (INVERTER_DB.central || []).find(i => i.model === S.inverterSelection.central) || { model: 'Central inverter', ratedAC: D.kw / 1.2, nominalAcCurrentA: null };
      const count = Math.max(1, Math.ceil(D.kw / (inv.maxDCkW || inv.ratedAC * 1.2)));
      const invV = (() => { const m = String(inv.acVoltage || '').match(/(\d+)\s*V/); return m ? +m[1] : V; })();
      const Iinv = inv.nominalAcCurrentA || inv.ratedAC * 1000 / (Math.sqrt(3) * invV);
      Itot = Iinv * count; E._invV = invV; E._inv3 = true;
      // DC collection: string length from the cold voltage, fuses and combiners from the short-circuit current
      const vLim = inv.dcVoltage || 1000, isc = mod.isc || 0, mp = String(inv.mpptRangeV || '').match(/\d+/g), mppLo = mp ? +mp[0] : 0;
      const perString = vocCold ? Math.max(1, Math.floor(vLim / vocCold)) : 12, strings = Math.ceil(n / perString);
      let left = n; for (let s = 0; s < strings; s++) { const q = Math.min(perString, left); if (q > 0) E.groups.push({ id: 'S' + (s + 1), n: q, kind: 'string' }); left -= q; }
      const vString = vocCold ? vocCold * perString : null, tcP = mod.tcPmax || mod.tcVoc || -0.3, vmpHot = mod.vmp ? mod.vmp * perString * (1 + tcP / 100 * ((T.high || 35) + 30 - 25)) : null;
      const DCF = [10, 12, 15, 20, 25, 30, 35, 40], sFuse = DCF.find(f => f >= 1.5625 * isc - 1e-6) || 40;
      const inA = inv.dcInputA || 80, inputs = (inv.dcInputs || 4) * count, perBoxMax = Math.max(1, Math.floor(inA / (1.5625 * isc || 25)));
      const boxes = Math.max(1, Math.ceil(strings / perBoxMax)), perBox = Math.ceil(strings / boxes), Ibox = perBox * 1.25 * isc, boxOcpd = nextOcpd(1.25 * Ibox);
      E.inverter = { label: `${count} × ${inv.model}`, model: inv.model, count, Iu: Iinv, central: true, strings, perString };
      E.dc = { strings, perString, sFuse, boxes, perBox, Ibox, boxOcpd, inA, inputs, vLim, vString, vmpHot, mppLo };
      E.dcMaxV = vString || vLim;
      E.checks.push({ name: 'String cold open-circuit voltage', value: vString ? f1(vString, 0) + ' V (' + perString + ' modules)' : 'module Voc not on file', limit: vLim + ' V max inverter input', pass: vString ? vString <= vLim : null, ref: 'NEC 690.7' });
      if (mppLo) E.checks.push({ name: 'String operating voltage on the hottest day', value: vmpHot ? f1(vmpHot, 0) + ' V' : 'module Vmp not on file', limit: mppLo + ' V minimum for full power', pass: vmpHot ? vmpHot >= mppLo : null, ref: 'manufacturer limit' });
      E.checks.push({ name: 'DC combiner boxes vs. inverter inputs', value: `${boxes} box${boxes > 1 ? 'es' : ''} of up to ${perBox} strings, ${f1(Ibox, 1)} A each`, limit: `${inputs} protected inputs of ${inA} A`, pass: boxes <= inputs && boxOcpd <= inA, ref: 'manufacturer limit' });
      const c1 = mkCircuit('1', 'Module string', 'DC combiner box', 1.25 * isc, { ocpd: sFuse, ocpdType: 'fuse', ccc: Math.min(perBox, 4) * 2, len: D.lenDc, volts: vString || vLim, dc: true, minSz: '10', insul: 'PV wire', kind: 'dc-string', circuitsInConduit: Math.min(perBox, 4), note: `${strings} strings of up to ${perString} modules; current = Isc × 1.25 (NEC 690.8(A)); one ${sFuse} A fuse per string in the combiner (NEC 690.9) — not larger than the series fuse rating on the module data sheet.` });
      c1.maxV = vString;
      const c2 = mkCircuit('2', 'DC combiner box', 'Inverter DC input', Ibox, { ocpd: boxOcpd, ccc: 2, len: 50, volts: vString || vLim, dc: true, insul: 'PV wire / XHHW-2', kind: 'dc-comb', note: `${boxes} identical circuits, each with a load-break DC disconnect at the combiner (NEC 690.15) and a ${Math.min(inA, Math.max(boxOcpd, 0))} A protected input at the inverter.` });
      c2.maxV = vString;
      mkCircuit('3', count > 1 ? 'Each inverter AC output' : 'Inverter AC output', count > 1 ? 'AC combiner panel' : 'AC disconnect', Iinv, { len: 10, volts: invV, ph3: true, neutral: false, kind: 'inv-out', note: count > 1 ? `${count} identical circuits.` : '' });
      if (count > 1) { const each = nextOcpd(1.25 * Iinv), bus = BUS_STD.find(b => b >= Math.max(each * count, nextOcpd(1.25 * Itot))) || 4000; E.combiner = { bus, breakers: count, each, label: `AC combiner panel, ${bus} A bus, (${count}) ${each} A 3-pole breakers` }; }
      E.assumptions.push(`DC collection: ${strings} strings of up to ${perString} modules into ${boxes} fused combiner box${boxes > 1 ? 'es' : ''}; a listed rapid-shutdown method is required where the array is on a building (NEC 690.12). The inverter is ungrounded (transformerless), so both poles are fused and switched.`);
      if (!three) E.notes.push('A central inverter needs a three-phase service. Change the service type or the inverter.');
    }

    // Transformer between the inverters and the service where their voltages differ
    if (topo !== 'micro' && E._invV && E._invV !== V) {
      const invV = E._invV, kvaNeed = Itot * (E._inv3 ? Math.sqrt(3) : 1) * invV / 1000;
      if (!E._inv3 || !three) E.notes.push(`Inverter output is ${invV} V but the service is ${D.svc.label}, and one of them is single-phase: choose an inverter model that matches the service. Engineer to resolve.`);
      else { const kva = XF3.find(k => k >= kvaNeed - 1e-6) || Math.ceil(kvaNeed / 500) * 500, Ipri = kva * 1000 / (Math.sqrt(3) * invV), Isec = kva * 1000 / (Math.sqrt(3) * V), z = xfZ(kva, true, Math.max(invV, V));
        E.xfmr = { kva, priV: invV, secV: V, Ipri, Isec, z, ocpdPri: nextOcpd(1.25 * Itot), IpvSec: Itot * invV / V };
        const one = !E.combiner && E.circuits.find(c => c.kind === 'inv-out');
        if (one) { one.to = `Transformer, ${invV} V side`; one.note = `${kva} kVA transformer; overcurrent protection on both sides (NEC 450.3(B)).`; E.xfmr.tag = one.tag; }
        else mkCircuit(String(E.circuits.length + 1), 'AC combiner panel', `Transformer, ${invV} V side`, Itot, { len: 10, volts: invV, ph3: true, neutral: false, kind: 'xf-pri', note: `${kva} kVA transformer; overcurrent protection on both sides (NEC 450.3(B)).` });
        E.checks.push({ name: 'Transformer size', value: `${f1(kvaNeed, 1)} kVA of inverter output at ${invV} V`, limit: `${kva} kVA, ${invV} V to ${D.svc.label}`, pass: true, ref: 'NEC 450.3(B)' });
        E.assumptions.push(`The inverters deliver ${invV} V and the service is ${D.svc.label}, so a ${kva} kVA dry-type transformer is placed between the AC combiner and the AC disconnect. Winding arrangement, grounding of the inverter side and the impedance (${z} % assumed) are confirmed on the transformer submittal.`);
        Itot = E.xfmr.IpvSec; }
    }
    // Battery storage
    let Ibat = 0;
    if (D.bat && topo !== 'central') {
      const B = D.bat.spec, nB = D.bat.count, dc = B.family === 'solaredge' && topo === 'string' && S.inverterBrand === 'solaredge';
      const bat = E.battery = { label: `${nB} × ${B.brand} ${B.model}`, count: nB, kwh: nB * B.usableKwh, kw: nB * B.continuousKw, dc, chem: B.chemistry, spec: B };
      if (three) E.notes.push(`${B.brand} ${B.model} is a 240 V single-phase battery; the service is ${D.svc.label}. Engineer to confirm a compatible storage product.`);
      if (dc) { bat.note = 'DC-coupled to the inverter battery input; maker\'s cable set, length per the installation guide'; E.assumptions.push(`Battery: ${bat.label} is DC-coupled to the SolarEdge inverter, which must be a Home Hub model with a battery input. It adds no AC output current.`); }
      else {
        Ibat = bat.kw * 1000 / V; bat.I = Ibat; bat.ocpd = nextOcpd(1.25 * Ibat);
        const bc = mkCircuit('B', `Battery storage (${bat.label})`, 'AC combiner panel', Ibat, { len: 10, volts: V, ph3: false, neutral: true, kind: 'battery', note: 'AC-coupled. Continuous output per the battery data sheet.' }); bat.tag = bc.tag;
        const base = E.combiner ? E.combiner.breakers * E.combiner.each : nextOcpd(1.25 * Itot), bus = BUS_STD.find(q => q >= Math.max(base + bat.ocpd, nextOcpd(1.25 * (Itot + Ibat)))) || 4000;
        const pvPart = E.combiner ? `(${E.combiner.breakers}) ${E.combiner.each} A` : `(1) ${nextOcpd(1.25 * Itot)} A`;
        E.combiner = Object.assign(E.combiner || { breakers: 1, each: nextOcpd(1.25 * Itot) }, { bus, label: `AC combiner panel, ${bus} A bus, ${pvPart} PV + (1) ${bat.ocpd} A battery breaker` });
        E.assumptions.push(`Battery: ${bat.label} is AC-coupled at the combiner panel and its ${f1(Ibat, 1)} A continuous output is added to the PV output for the feeder, the disconnect and the busbar check (NEC 705.12). A listed power control system that limits the combined current may allow smaller sizes; engineer to confirm.`);
      }
      E.assumptions.push('Battery backup equipment (system controller or gateway, transfer equipment and the backed-up loads panel) is installed to the battery maker\'s drawings and is not detailed in this set. Battery location and clearances per NEC 706 and IRC R328: not in sleeping rooms, 3 ft between units unless listed otherwise.');
      E.checks.push({ name: 'Energy storage size', value: `${f1(bat.kwh, 1)} kWh (${bat.count} unit${bat.count > 1 ? 's' : ''})`, limit: '20 kWh per unit; 40 kWh in a utility space, 80 kWh in a garage or outdoors', pass: bat.kwh <= 80 && B.usableKwh <= 20, ref: 'IRC R328.5' });
    }

    // Feeder from the PV equipment to the point of connection
    const Isrc = Itot + Ibat, pvOcpd = nextOcpd(1.25 * Isrc), lastTag = String(E.circuits.filter(c => c.tag !== 'B').length + 1);
    E.Itot = Itot; E.Isrc = Isrc; E.pvOcpd = pvOcpd;
    const FF = D.F || {}, srcName = Ibat ? 'PV + battery' : 'PV', busTyped = !D.svc.upgraded && +FF.busbar > 0, bus = busTyped ? +FF.busbar : D.svc.main;
    let mainA = D.svc.main, derated = false, loadSide = pvOcpd <= 1.2 * bus - mainA + 1e-9;
    if (!loadSide && FF.mainopt === 'derate' && !D.svc.upgraded) { const c = [100, 110, 125, 150, 175, 200, 225, 250, 300, 350, 400].filter(a => a < D.svc.main && a <= 1.2 * bus - pvOcpd + 1e-9).pop(); if (c) { mainA = c; derated = true; loadSide = true; } }
    const allowed = 1.2 * bus - mainA;
    E.interconnect = { method: loadSide ? 'load' : 'supply', bus, main: mainA, allowed, pvOcpd, derated, busTyped };
    E.bus = bus; E.mainA = mainA; E.mainDerated = derated;
    const feeder = mkCircuit(lastTag, E.xfmr ? `Transformer, ${V} V side` : E.combiner ? 'AC combiner panel' : 'Inverter', (loadSide ? 'Main service panel (back-fed breaker)' : 'Supply-side connection') + ' via AC disconnect', Isrc, { len: D.lenAc, volts: V, ph3: three, neutral: true, ocpdType: loadSide ? 'breaker' : 'fuse', kind: 'feeder' });
    E.feeder = feeder;
    E.checks.push({ name: srcName + ' overcurrent device', value: f1(Isrc, 1) + ' A × 1.25 = ' + f1(1.25 * Isrc, 1) + ' A → ' + pvOcpd + ' A', limit: 'next standard size', pass: true, ref: 'NEC 690.9, 240.6' });
    E.checks.push({ name: 'Busbar 120 % rule', value: `${mainA} A main${derated ? ' (reduced from ' + D.svc.main + ' A)' : ''} + ${pvOcpd} A ${srcName} = ${mainA + pvOcpd} A`, limit: `${f1(1.2 * bus, 0)} A (120 % of a ${bus} A bus)`, pass: loadSide, ref: 'NEC 705.12(B)(3)(2)', failText: 'Does not fit → supply-side connection used' });
    if (!loadSide) E.checks.push({ name: 'Supply-side connection', value: `${pvOcpd} A fused disconnect`, limit: `≤ ${D.svc.main} A service rating`, pass: pvOcpd <= D.svc.main, ref: 'NEC 705.11' });
    E.assumptions.push(busTyped ? `Main panel busbar rating ${bus} A as read from the panel label and entered in the form.` : `Main panel busbar rating taken as equal to the ${D.svc.main} A main breaker${D.svc.upgraded ? ' (new service)' : ''}; confirm on the panel label.`);
    if (derated) E.notes.push(`The ${D.svc.main} A main breaker is replaced with a ${mainA} A main breaker so the ${pvOcpd} A ${srcName} breaker fits the 120 % rule. Before doing this, confirm the building's calculated load is at or under ${mainA} A (NEC 220.82 or 220.87).`);
    if (FF.mainopt === 'derate' && !derated && !loadSide) E.notes.push('Reducing the main breaker was selected, but no standard main breaker size makes this system fit the busbar; the supply-side connection is used instead.');
    // Voltage drop: step conductors up until each circuit is at or under 2 % and the path is at or under 3 %
    const path = () => E.circuits.filter(c => c.kind !== 'battery').reduce((t, c) => t + (isFinite(c.vd) ? c.vd : 0), 0);
    for (const c of E.circuits) { let g = 0; while (c.cond && c.vd > 2 && g++ < 6 && upsize(c)); }
    for (let g = 0; g < 12 && path() > 3; g++) { const c = E.circuits.filter(q => q.cond && q.kind !== 'battery').sort((x, y) => y.vd - x.vd).find(q => upsize(q)); if (!c) break; }
    for (const c of E.circuits) if (c.base) E.assumptions.push(`Circuit ${c.tag}: conductors increased from ${cuName(c.base)} to ${cuName(c.cond.sz)} to bring voltage drop from ${f1(c.baseVd, 1)} % to ${f1(c.vd, 1)} % over ${c.len} ft; ground increased in proportion to ${cuName(c.egc)} (NEC 250.122(B)). Confirm the terminals accept this size.`);
    for (const c of E.circuits) if (c.vd > 2) E.notes.push(`Circuit ${c.tag}: voltage drop is still ${f1(c.vd, 1)} % at ${c.len} ft after going up three wire sizes. Shorten the run: move the ${c.kind === 'feeder' ? 'equipment closer to the service' : 'combiner or inverter closer to the array'}.`);
    const vdTotal = path(); E.vdTotal = vdTotal; E.upsized = E.circuits.filter(c => c.base).map(c => c.tag);
    E.checks.push({ name: 'Total voltage drop, array to service', value: f1(vdTotal, 2) + ' %', limit: '3 % recommended', pass: vdTotal <= 3, ref: 'NEC 210.19 informational note' });
    E.assumptions.push(`Wire lengths are the typed values: ${D.lenDc} ft array to inverter/combiner and ${D.lenAc} ft to the service. Measure on site.`);
    // ── Available fault current (Bussmann point-to-point method) and grounding electrode conductor ──
    { const FF = D.F || {}, mainA = D.svc.main, svcKva = V * mainA * k3 / 1000, list = three ? XF3 : XF1, kvaT = +FF.utilkva > 0 ? +FF.utilkva : (list.find(k => k >= svcKva - 1e-6) || list[list.length - 1]), zT = +FF.utilz > 0 ? +FF.utilz : xfZ(kvaT, three, V);
      const est = !(+FF.utilkva > 0 && +FF.utilz > 0), Lsvc = Math.max(5, +FF.svclen || 50), col = RACEWAY_PVC ? 1 : 0;
      const fla = kvaT * 1000 / (V * k3), Ixf = fla * 100 / (0.9 * zT), sc = pickConductor(mainA * 0.8, mainA, three ? 3 : 2, 30) || { sz: '500', sets: Math.ceil(mainA / 380) };
      const step = (I, L, sz, sets) => { const C = (CVAL[sz] || CVAL['500'])[col], f = (three ? 1.732 : 2) * L * I / (C * sets * V); return I / (1 + f); };
      const Isvc = step(Ixf, Lsvc, sc.sz, sc.sets), fc = E.feeder && E.feeder.cond, Ipv = fc ? step(Isvc, D.lenAc, fc.sz, fc.sets) : Isvc, pvAdd = 1.2 * (E.Isrc || 0), aic = I => AIC_STD.find(a => a * 1000 >= I) || 200;
      E.fault = { kva: kvaT, z: zT, est, fla, Ixf, Lsvc, svcWire: `${sc.sets > 1 ? sc.sets + ' sets of ' : ''}${cuName(sc.sz)} Cu`, Isvc, Ipv, pvAdd, aicSvc: aic(Isvc + pvAdd), aicPv: aic(Ipv + pvAdd), raceway: RACEWAY_PVC ? 'non-magnetic (PVC) conduit' : 'steel conduit', threeTxt: three ? '1.732' : '2' };
      if (E.xfmr) { const x = E.xfmr, f2 = Ipv * x.secV * 1.732 * x.z / (100000 * x.kva); E.fault.Iinv = (x.secV / x.priV) * (1 / (1 + f2)) * Ipv; E.fault.aicInv = aic(E.fault.Iinv + 1.2 * x.Ipri * (E.Isrc ? 1 : 0)); }
      E.gec = { sz: gecFor((KCMIL[sc.sz] || 500) * sc.sets), svcWire: E.fault.svcWire };
      if (est) E.assumptions.push(`Available fault current is worked from an estimated ${kvaT} kVA utility transformer at ${zT} % impedance and ${Lsvc} ft of service conductor. Ask the utility for the transformer size and impedance (or the available fault current at the meter) and enter them in the plan set details.`);
    }
    return E;
  };

  // ═══════════ SITE ENGINE — roof outline and things standing on the roof (Google surface data) ═══════════
  PS.site = async function (D) {
    const out = { outlines: [], obstructions: [], overlaps: 0, source: null, proj: null, planes: [], coverage: null };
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
      const segs = (D.S.roofSegments || []).map((s, si) => { if (s.id == null) s.id = si; if (!s.center || s.planeHeightAtCenterMeters == null) return null; const q = out.proj(s.center.latitude, s.center.longitude), az = s.azimuthDeg * Math.PI / 180;
        return { idx: s.id, e: q[0], n: q[1], h: s.planeHeightAtCenterMeters, pitch: s.pitchDeg, t: Math.tan(s.pitchDeg * Math.PI / 180), sx: Math.sin(az), sy: Math.cos(az), reach: Math.sqrt(s.areaMeters2 || 25) * 0.9 + 1.5 }; }).filter(Boolean);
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
        // 3. Upper edge of each sloped roof plane that carries modules, and the clear distance from the top row to it.
        const bySeg = {}; D.panels.forEach(p => { if (p.flatRack || p.isGround) return; (bySeg[p.segmentIndex] = bySeg[p.segmentIndex] || []).push(p); });
        for (const k in bySeg) { const sg = segs.find(q => q.idx === +k); if (!sg || sg.t < 0.12) continue;
          const pc = Math.round((sg.e + cx - dsm.x0) / dsm.sx), prr = Math.round((dsm.y0 - (sg.n + cy)) / dsm.sy), half = Math.ceil(sg.reach / dsm.sx) + 2, uv = [];
          for (let r = Math.max(1, prr - half); r < Math.min(H - 1, prr + half); r++) for (let c = Math.max(1, pc - half); c < Math.min(W - 1, pc + half); c++) { if (!isB(c, r)) continue; const z = dsm.data[r * W + c]; if (!(z > -9000)) continue;
            const e = pxE(c + 0.5), nn = pxN(r + 0.5); let best = Infinity, bi = -1;
            for (const q of segs) { const de = e - q.e, dn = nn - q.n; if (Math.abs(de) > q.reach || Math.abs(dn) > q.reach) continue; const res = Math.abs(z - (q.h - q.t * (de * q.sx + dn * q.sy))); if (res < best) { best = res; bi = q.idx; } }
            if (bi !== sg.idx || best > 0.35) continue; const de = e - sg.e, dn = nn - sg.n; uv.push([-(de * sg.sx + dn * sg.sy), de * sg.sy - dn * sg.sx]); }
          if (uv.length < 20) continue;
          const us = uv.map(q => q[0]).sort((a, b) => a - b), uTop = us[Math.floor(us.length * 0.995)] + dsm.sx / 2, top = uv.filter(q => q[0] > uTop - 0.9).map(q => q[1]);
          let pTop = -Infinity; bySeg[k].forEach(p => PS.planCorners(D, p).forEach(c => { const q = out.proj(c.lat, c.lng), u = -((q[0] - sg.e) * sg.sx + (q[1] - sg.n) * sg.sy); if (u > pTop) pTop = u; }));
          const cosP = 1 / Math.sqrt(1 + sg.t * sg.t), back = (u, v) => [sg.e - u * sg.sx + v * sg.sy, sg.n - u * sg.sy - v * sg.sx], v0 = Math.min(...top), v1 = Math.max(...top);
          out.planes.push({ seg: +k, n: bySeg[k].length, pitch: sg.pitch, clearM: (uTop - pTop) / cosP, ridge: [back(uTop, v0), back(uTop, v1)], cosP, back, uTop, v0, v1 }); }
        let modA = 0; D.panels.forEach(p => { if (!p.isGround) { const c = PS.planCorners(D, p).map(q => out.proj(q.lat, q.lng)); let a = 0; for (let i = 0; i < c.length; i++) { const u = c[i], w = c[(i + 1) % c.length]; a += u[0] * w[1] - w[0] * u[1]; } modA += Math.abs(a) / 2; } });
        const roofA = out.outlines.reduce((a, o) => a + o.area, 0); out.coverage = roofA > 0 ? modA / roofA : null;
      }
    }
    return out;
  };

  // Module outline as seen from above (the along-slope side is foreshortened by the tilt).
  PS.planCorners = function (D, p) { const a = getPanelAngles(p), ct = Math.cos(a.tilt * Math.PI / 180), land = p.orientation === 'LANDSCAPE'; return panelCorners(p.center, D.S.panelWidthM * (land ? ct : 1), D.S.panelHeightM * (land ? 1 : ct), p.orientation, a.azimuth); };
  // Fire-code setback from the upper roof edge (IRC R324.6.2): 18 in. when the array covers a third of the roof or less, 36 in. when more.
  PS.setbackIn = function (D, site) { return site.coverage != null && site.coverage > 0.33 ? 36 : 18; };

  // ═══════════ FENCE AND SITE SIGNS (ground arrays) ═══════════
  // A rectangle square to the rows, held a set distance off the modules, with one vehicle gate on the side nearest the service.
  PS.fence = function (D) {
    const F = D.F || {}, gp = D.panels.filter(p => p.isGround); if (!gp.length || F.fence === 'none') return null;
    const la = gp[0].center.latitude, lo = gp[0].center.longitude, cl = Math.cos(la * Math.PI / 180), xy = (lat, lng) => [(lng - lo) * 111320 * cl, (lat - la) * 110540], ll = q => ({ lat: la + q[1] / 110540, lng: lo + q[0] / (111320 * cl) });
    const az = (getPanelAngles(gp[0]).azimuth || 180) * Math.PI / 180, ux = [Math.cos(az), -Math.sin(az)], uy = [Math.sin(az), Math.cos(az)];   // ux along the rows, uy the way the modules face
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    gp.forEach(p => PS.planCorners(D, p).forEach(c => { const q = xy(c.lat, c.lng), a = q[0] * ux[0] + q[1] * ux[1], b = q[0] * uy[0] + q[1] * uy[1]; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }));
    const clrFt = Math.max(3, Math.min(50, +F.fenceclr || 10)), c = clrFt * 0.3048; a0 -= c; a1 += c; b0 -= c; b1 += c;
    const P = (a, b) => [a * ux[0] + b * uy[0], a * ux[1] + b * uy[1]], corners = [P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1)];
    const sides = corners.map((q, i) => { const r = corners[(i + 1) % 4]; return { a: q, b: r, len: Math.hypot(r[0] - q[0], r[1] - q[1]) }; }), perim = sides.reduce((t, sd) => t + sd.len, 0);
    // gate: middle of the side nearest the service equipment (or the first long side when nothing is marked)
    const tgt = D.equip && (D.equip.panel || D.equip.meter || D.equip.disc), tq = tgt ? xy(tgt.lat, tgt.lng) : null, mid = sd => [(sd.a[0] + sd.b[0]) / 2, (sd.a[1] + sd.b[1]) / 2];
    let gi = 0; if (tq) { let best = Infinity; sides.forEach((sd, i) => { const m = mid(sd), d = Math.hypot(m[0] - tq[0], m[1] - tq[1]); if (d < best) { best = d; gi = i; } }); }
    const gateFt = 12, gw = Math.min(gateFt * 0.3048, sides[gi].len * 0.6), gm = mid(sides[gi]), gd = [(sides[gi].b[0] - sides[gi].a[0]) / sides[gi].len, (sides[gi].b[1] - sides[gi].a[1]) / sides[gi].len];
    const gate = { a: [gm[0] - gd[0] * gw / 2, gm[1] - gd[1] * gw / 2], b: [gm[0] + gd[0] * gw / 2, gm[1] + gd[1] * gw / 2], widthFt: gw / 0.3048, side: gi };
    // signs: one on the gate, one at each corner approach, and along every side so that none are further apart than the spacing
    const spFt = Math.max(20, Math.min(200, +F.signspace || 65)), sp = spFt * 0.3048, signs = [{ at: gm, kind: 'gate' }];
    sides.forEach(sd => { const nSeg = Math.max(1, Math.ceil(sd.len / sp)); for (let i = 0; i < nSeg; i++) { const t = (i + 0.5) / nSeg, q = [sd.a[0] + (sd.b[0] - sd.a[0]) * t, sd.a[1] + (sd.b[1] - sd.a[1]) * t]; if (Math.hypot(q[0] - gm[0], q[1] - gm[1]) > 1.5) signs.push({ at: q, kind: 'fence' }); } });
    const type = F.fence === '7ft' ? { h: 7, name: '7 ft chain-link fence' } : { h: 7, name: '6 ft chain-link fabric with 1 ft of three-strand barbed wire (7 ft overall)' };
    return { corners, sides, perimFt: perim / 0.3048, gate, signs, clrFt, spFt, type, ll, xy, posts: Math.ceil(perim / 3.048) + 4, bonds: 6 + sides.reduce((t, sd) => t + Math.max(0, Math.ceil(sd.len / 0.3048 / 160) - 1), 0) };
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
      if (pitched > 0) {
        // ── Wind uplift, snow and fastener check (ASCE 7-16 §26.10, §29.4.4, Fig. 30.3-2A–D, §7.3–7.4, §2.4.1; NDS 2018 §12.2) ──
        const F = D.F || {}, pp = D.panels.filter(q => !q.flatRack), tilts = pp.map(q => getPanelAngles(q).tilt || 0).sort((x, y) => x - y);
        const th = tilts[Math.floor(tilts.length / 2)] || 0, thMax = tilts[tilts.length - 1] || 0, cth = Math.cos(th * Math.PI / 180);
        const stories = +F.stories || 2, h = { 1: 15, 2: 25, 3: 35 }[stories] || 25;
        const ex = { B: [7.0, 1200], C: [9.5, 900], D: [11.5, 700] }[exp] || [7.0, 1200], Kh = 2.01 * Math.pow(Math.max(h, 15) / ex[1], 2 / ex[0]), q = 0.00256 * Kh * 1.0 * 0.85 * 1.0 * V * V;
        out.rows.push(['Mean roof height', `${h} ft assumed for ${stories} ${stories === 1 ? 'story' : 'stories'} · roof slope ${f1(th, 0)}°` + (thMax - tilts[0] > 3 ? ` (planes from ${f1(tilts[0], 0)}° to ${f1(thMax, 0)}°)` : '')]);
        out.rows.push(['Velocity pressure at roof height', `Kz = 2.01 × (${Math.max(h, 15)} / ${ex[1]})^(2/${ex[0]}) = ${f1(Kh, 3)} · qh = 0.00256 × Kz × Kzt 1.0 × Kd 0.85 × Ke 1.0 × ${V}² = ${f1(q, 1)} psf (ASCE 7-16 Eq. 26.10-1)`]);
        // Largest uplift coefficients (10 ft² values, no reduction for larger areas) for roof zones 1 / 2 / 3, gable roof, by slope band.
        const FIGS = [[7, '30.3-2A', 'up to 7°', -1.7, -2.3, -3.2], [20, '30.3-2B', '7° to 20°', -2.0, -3.0, -3.6], [27, '30.3-2C', '20° to 27°', -1.5, -2.5, -3.6], [45, '30.3-2D', '27° to 45°', -1.8, -2.0, -3.2]];
        const bands = FIGS.map(f => ({ f, n: 0 })); let steep = 0; for (const t of tilts) { const bi = FIGS.findIndex(f => t <= f[0]); if (bi < 0) steep++; else bands[bi].n++; }
        const land = pp.filter(q => q.orientation === 'LANDSCAPE').length > pp.length / 2, upIn = (land ? (mod.width_mm || 1134) : (mod.length_mm || 1762)) / 25.4;
        const sIn = +F.attspace || 48, fsp = +F.fspacing || 24, trib = a => (a / 12) * (upIn / 2 / 12);
        const G = 0.42, Dlag = 0.3125, emb = 2.5, Wlag = 1800 * Math.pow(G, 1.5) * Math.pow(Dlag, 0.75), cap = Wlag * 1.6 * emb;
        const gA = A => A <= 10 ? 0.8 : A >= 100 ? 0.4 : 0.8 - 0.4 * Math.log10(A / 10), At = trib(sIn), ga = gA(At), used = bands.filter(x => x.n);
        out.uplift = []; out.upliftOk = true;
        if (used.length) {
          out.rows.push(['Wind uplift method', `p = qh × GCp × γE × γa (ASCE 7-16 Eq. 29.4-7, panels parallel to the roof and within 10 in. of it) · GCp from Figures ${used.map(x => x.f[1]).join(', ')} at 10 ft², gable roof · γE = 1.5 for panels at an exposed edge of the array, 1.0 inside · γa = ${f1(ga, 2)} for the ${f1(At, 1)} ft² carried by one attachment (Figure 29.4-8)`]);
          out.rows.push(['Lag screw capacity', `5/16 in. lag, ${emb} in. of thread in the framing member, specific gravity ${G} (Spruce-Pine-Fir, the lowest of the common framing species): W = 1800 × G^1.5 × D^0.75 = ${f1(Wlag, 0)} lb per inch × ${emb} in. × 1.6 wind duration = ${f1(cap, 0)} lb allowable (NDS 2018 §12.2, Table 2.3.2)`]);
          for (const { f, n: nb } of used) {
            const dlN = dl * Math.cos(f[0] * Math.PI / 180);   // least dead load holding the panel down in this band
            [['zone 1, field of the roof', f[3]], ['zone 2, edges, eaves and ridge', f[4]], ['zone 3, corners', f[5]]].forEach(([zn, gcp]) => {
              const pE = q * gcp * 1.5 * ga, pI = q * gcp * ga, net = Math.max(0, 0.6 * Math.abs(pE) - 0.6 * dlN), T = net * At;
              const sMax = net > 0 ? cap / (net * (upIn / 2 / 12)) * 12 : 999, sAllow = Math.max(0, Math.floor(Math.min(sMax, 72) / fsp) * fsp), ok = T <= cap; if (!ok) out.upliftOk = false;
              out.uplift.push({ band: f[2], zone: zn, gcp, pEdge: pE, pIn: pI, T, cap, sAllow, ok });
              out.rows.push([`Slope ${f[2]} — ${zn}`, `GCp ${gcp} · ${f1(Math.abs(pE), 1)} psf up at the array edge, ${f1(Math.abs(pI), 1)} psf inside · net 0.6D + 0.6W = ${f1(net, 1)} psf · ${f1(T, 0)} lb on one attachment at ${sIn} in. spacing, ${f1(cap, 0)} lb allowed` + (zn[5] === '1' ? ` · ${nb} module${nb === 1 ? '' : 's'} on this slope` : ''),
                ok ? `${f1(T / cap * 100, 0)}% of the lag screw capacity` : (sAllow >= fsp ? `OVER — reduce attachment spacing to ${sAllow} in. in this zone` : 'OVER — keep modules out of this zone, or attachment by the engineer of record')]);
            });
          }
          out.notes.push(`Roof zones (ASCE 7-16 Figures 30.3-2A to 2D): zones 2 and 3 are the strips of width a along the eaves, rakes, ridge and corners, where a is the smaller of 10% of the building's least width and 0.4 × ${h} ft = ${f1(0.4 * h, 0)} ft, but not less than 4% of the least width or 3 ft.`);
          out.notes.push('Wind coefficients are the largest 10 ft² gable-roof values for each zone, with no reduction for larger areas, and the uplift is taken at the exposed array edge (γE = 1.5). Hip roofs up to 27° are covered by these values; hip roofs steeper than 27° are outside this check. The rail span and the attachment\'s own rated load come from the racking maker\'s span tables, which govern where lower.');
        }
        if (steep) out.rows.push(['Wind uplift — slopes over 45°', `${steep} module${steep === 1 ? '' : 's'} on roof planes steeper than 45°, which ASCE 7-16 Figures 30.3-2A to 2D do not cover.`, 'By engineer of record']);
        // Snow on the array (ASCE 7-16 Eq. 7.3-1 and 7.4-1), combination D + S
        const t0 = tilts[0] || 0, c0 = Math.cos(t0 * Math.PI / 180), Cs = t0 <= 45 ? 1 : t0 >= 70 ? 0 : (70 - t0) / 25, pf = 0.7 * 1.0 * 1.2 * 1.0 * pg, ps = Cs * pf, down = (dl + ps * c0) * trib(sIn);
        out.rows.push(['Snow on the array', `ps = Cs ${f1(Cs, 2)} × 0.7 × Ce 1.0 × Ct 1.2 × Is 1.0 × pg ${pg} = ${f1(ps, 1)} psf (ASCE 7-16 Eq. 7.3-1, 7.4-1; unheated surface, no reduction for a slippery surface; shallowest plane ${f1(t0, 0)}°) · D + S = ${f1(down, 0)} lb down on one attachment at ${sIn} in. spacing`, 'Compare with the attachment\'s rated load']);
        out.down = down; out.ps = ps; out.qh = q; out.theta = th;
        // Existing rafter check: simple span on the level, uniform load, D + S (ASCE 7-16 §2.4.1), NDS adjustment factors.
        { const mm = /^2x(4|6|8|10|12) rafters$/.exec(F.frame || ''), Lft = +F.rspan, sp = F.species || '';
          const SEC = { 4: [3.5, 3.063, 5.359, 1.5], 6: [5.5, 7.563, 20.80, 1.3], 8: [7.25, 13.14, 47.63, 1.2], 10: [9.25, 21.39, 98.93, 1.1], 12: [11.25, 31.64, 177.98, 1.0] };
          const SPF = { 4: 1100, 6: 1000, 8: 925, 10: 800, 12: 750 }, WOOD = { SPF: ['Spruce-Pine-Fir No. 2', 875, 1.4e6], HF: ['Hem-Fir No. 2', 850, 1.3e6], DFL: ['Douglas Fir-Larch No. 2', 900, 1.6e6] };
          const desc = F.frame ? `${F.frame} at ${fsp} in. on centre, ${F.sheathing || 'deck to be confirmed'}` : '';
          if (!F.frame) out.rows.push(['Existing roof framing', 'Not entered yet. Measure the rafter size, spacing and span in the attic and enter them in the plan set details.', 'By engineer of record']);
          else if (!mm) out.rows.push(['Existing roof framing', `${desc} — as entered. Trusses and steel framing are checked by the truss maker or the engineer of record, not by this sheet.`, 'By engineer of record']);
          else if (!(Lft > 0)) out.rows.push(['Existing roof framing', `${desc} — as entered. Enter the rafter span in the plan set details to run the bending check.`, 'By engineer of record']);
          else { const d = +mm[1], sec = SEC[d], w = WOOD[sp], FbCF = sp === 'SP' || !w ? SPF[d] : w[1] * sec[3], Emod = sp === 'SP' ? 1.4e6 : w ? w[2] : 1.3e6, name = sp === 'SP' ? 'Southern Pine No. 2' : w ? w[0] : 'species not known — lowest values of the common species';
            const FbA = FbCF * 1.15 * 1.15, dead = 10, arr = dl / c0, before = dead + ps, after = before + arr, plf = after * fsp / 12, M = plf * Lft * Lft / 8, fb = M * 12 / sec[1], ratio = fb / FbA, inc = arr / before * 100;
            const defl = 5 * (ps * fsp / 12 / 12) * Math.pow(Lft * 12, 4) / (384 * Emod * sec[2]), dLim = Lft * 12 / 180;
            out.rafter = { ratio, inc, fb, FbA, defl, dLim };
            out.rows.push(['Existing roof framing', `${desc}, ${f1(Lft, 1)} ft span measured level, ${name} — as entered`]);
            out.rows.push(['Load on a rafter', `Roof dead load ${dead} psf (assumed, as in the IRC rafter tables) + snow ${f1(ps, 1)} psf + array ${f1(arr, 1)} psf = ${f1(after, 1)} psf on the level · the array adds ${f1(inc, 0)}% to the load the rafter carried before`, inc <= 5 ? 'at or under the 5% increase that IEBC 806.2 allows without a new analysis' : 'By engineer of record — over the 5% of IEBC 806.2, see the bending check']);
            out.rows.push(['Rafter bending, D + S', `M = ${f1(plf, 0)} lb/ft × ${f1(Lft, 1)}² / 8 = ${f1(M, 0)} lb·ft · fb = M / S ${sec[1]} in³ = ${f1(fb, 0)} psi · allowable Fb × size factor ${sp === 'SP' || !w ? '(in the table value)' : sec[3]} × repetitive 1.15 × snow duration 1.15 = ${f1(FbA, 0)} psi`, ratio <= 1 ? `${f1(ratio * 100, 0)}% of the allowable bending stress` : `OVER — ${f1(ratio * 100, 0)}% of the allowable bending stress; reinforce the rafters or reduce the array, by the engineer of record`]);
            out.rows.push(['Rafter deflection under snow', `${f1(defl, 2)} in. against L/180 = ${f1(dLim, 2)} in. (IRC Table R301.7)`, defl <= dLim ? `${f1(defl / dLim * 100, 0)}% of the limit` : 'OVER — stiffer framing needed, by the engineer of record']);
            out.notes.push('Rafter check: one simple span measured level between supports, load taken as uniform, lumber assumed No. 2 grade and sound. Grade, splits, notches, sag and the supports themselves must be looked at in the attic; the engineer of record confirms.'); } }
      }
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
    tb += T(x + 14, by + 18, 'DATE', { size: 9, fill: '#555' }) + T(x + 14, by + 34, p.date, { size: 12 }) + T(x + 170, by + 18, 'REVISION', { size: 9, fill: '#555' }) + T(x + 170, by + 34, String((D.F && D.F.rev) || '0').slice(0, 4) + (D.F && D.F.revnote ? ' — ' + String(D.F.revnote).slice(0, 16) : ''), { size: 12 });
    tb += `<line x1="${x}" y1="${by + 46}" x2="${x + TBW}" y2="${by + 46}" stroke="#000" stroke-width=".6"/>` + T(x + 14, by + 64, 'SHEET TITLE', { size: 9, fill: '#555' });
    wrap(title, 30).slice(0, 2).forEach((l, i) => { tb += T(x + 14, by + 84 + i * 18, l, { size: 15, bold: true }); });
    tb += `<line x1="${x}" y1="${by + 108}" x2="${x + TBW}" y2="${by + 108}" stroke="#000" stroke-width=".6"/>` + T(x + 14, by + 126, 'SHEET', { size: 9, fill: '#555' }) + T(x + 14, by + 154, num, { size: 30, bold: true });
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${SW} ${SH}" width="${SW}" height="${SH}" font-family="Helvetica, Arial, sans-serif" fill="#000" data-sheet="${esc(num)}"><rect width="${SW}" height="${SH}" fill="#fff"/><rect x="12" y="12" width="${SW - 24}" height="${SH - 24}" fill="none" stroke="#000" stroke-width="1.5"/>${body}${tb}</svg>`;
  }
  function table(x, y, cols, rows, o = {}) {              // cols: [{t, w, a}]  → svg + height; rows wrap to fit
    const size = o.size || 11, lh = size * 1.3, padY = 5; let s = '', cy = y; const W = cols.reduce((a, c) => a + c.w, 0);
    const drawRow = (cells, head) => { const lines = cells.map((c, i) => wrap(c == null ? '' : c, Math.max(4, Math.floor(cols[i].w / (size * 0.53))))); const h = Math.max(...lines.map(l => l.length)) * lh + padY * 2;
      let cx = x; if (head) s += `<rect x="${x}" y="${cy}" width="${W}" height="${h}" fill="#e8eaed"/>`;
      lines.forEach((ls, i) => { ls.forEach((l, j) => { const fill = /^(FAIL|OVER|SHORT|MEASURE)/.test(l) ? '#b00020' : (/^OK\b/.test(l) ? '#0a6b2b' : null); s += T(cols[i].a === 'r' ? cx + cols[i].w - 6 : cx + 6, cy + padY + size + j * lh - 1, l, { size, bold: head || !!fill, anchor: cols[i].a === 'r' ? 'end' : null, fill }); }); cx += cols[i].w; });
      s += `<line x1="${x}" y1="${cy + h}" x2="${x + W}" y2="${cy + h}" stroke="#000" stroke-width="${head ? 1 : .4}"/>`; cy += h; };
    drawRow(cols.map(c => c.t), true); rows.forEach(r => drawRow(r, false));
    let cx = x; s += `<rect x="${x}" y="${y}" width="${W}" height="${cy - y}" fill="none" stroke="#000"/>`; cols.slice(0, -1).forEach(c => { cx += c.w; s += `<line x1="${cx}" y1="${y}" x2="${cx}" y2="${cy}" stroke="#000" stroke-width=".4"/>`; });
    return { svg: s, h: cy - y };
  }
  const heading = (x, y, s) => T(x, y, s, { size: 15, bold: true }) + `<line x1="${x}" y1="${y + 6}" x2="${x + DW - 20}" y2="${y + 6}" stroke="#000" stroke-width="1"/>`;

  // PV-0 cover
  PS.scope = function (D, E) {
    if (D.F.scope) return D.F.scope;
    return `Install a ${f1(D.kw, 2)} kW DC ${D.ground ? 'ground-mounted' : 'roof-mounted'} grid-tied photovoltaic system: ${D.n} ${D.mod.brand} ${D.mod.model} modules, ${E.inverter.label}${E.inverter.optimizer ? ' with ' + D.n + ' ' + E.inverter.optimizer + ' optimizers' : ''}, ` +
      `${E.combiner ? 'an AC combiner panel, ' : ''}a lockable AC disconnect and ${E.interconnect.method === 'load' ? 'a ' + E.pvOcpd + ' A back-fed breaker in the existing ' + E.bus + ' A main panel' : 'a supply-side connection through a ' + E.pvOcpd + ' A fused disconnect'}. ${E.battery ? 'Battery storage: ' + E.battery.label + ', ' + f1(E.battery.kwh, 1) + ' kWh, ' + (E.battery.dc ? 'DC-coupled to the inverter' : 'AC-coupled') + '.' : 'No battery storage.'} ${D.svc.upgraded ? 'Includes a new ' + D.svc.main + ' A service.' : 'Existing ' + D.svc.main + ' A service to remain.'}`;
  };
  function sheetCover(D, E, T0, site, sheets) {
    let s = '', y = 60; const x = 40, F = D.F;
    s += T(x, y, 'PHOTOVOLTAIC SYSTEM — PLAN SET', { size: 24, bold: true }); y += 26; s += T(x, y, `${D.project.name} · ${D.project.address || ''}`, { size: 14 }); y += 30;
    const colW = (DW - 60) * 0.62, x2 = x + colW + 24, w2 = DW - 20 - colW - 24;
    s += T(x, y, 'PROJECT', { size: 13, bold: true }); y += 8;
    const tP = table(x, y, [{ t: 'Item', w: 190 }, { t: 'Value', w: colW - 190 }], [
      ['Owner / site', `${D.project.name} — ${D.project.address || '—'}`],
      ['Parcel / tax ID', F.parcel || '________________'],
      ['Building department', F.ahj || D.project.county || '________________'],
      ['Utility', D.project.utility || '________________'],
      ['Contractor', (F.contractor || '________________') + (F.license ? ' · license ' + F.license : ' · license ____________') + (F.cphone ? ' · ' + F.cphone : '')],
      ['Drawn by', (F.designer || '________________') + ' · ' + D.project.date],
      ['Scope of work', PS.scope(D, E)]
    ], { size: 10.5 }); s += tP.svg; let yL = y + tP.h + 22;
    s += T(x, yL, 'SYSTEM SUMMARY', { size: 13, bold: true }); yL += 8;
    const prod = D.R.annualProd ? `${Math.round(D.R.annualProd).toLocaleString()} kWh per year (${typeof productionModelText === 'function' ? productionModelText(D.R) : 'NREL PVWatts'})` : 'not modeled yet';
    const t1 = table(x, yL, [{ t: 'Item', w: 190 }, { t: 'Value', w: colW - 190 }], [
      ['DC size', `${f1(D.kw, 2)} kW — ${D.n} × ${D.mod.brand} ${D.mod.model}`],
      ['Inverters', E.inverter.label + (E.inverter.optimizer ? ` with ${D.n} × ${E.inverter.optimizer} optimizers` : '')],
      ['AC output', `${f1(E.Itot, 1)} A continuous at ${D.svc.label}`]].concat(E.battery ? [['Battery storage', `${E.battery.label} — ${f1(E.battery.kwh, 1)} kWh usable, ${f1(E.battery.kw, 1)} kW continuous, ${E.battery.chem}, ${E.battery.dc ? 'DC-coupled' : 'AC-coupled, ' + f1(E.battery.I, 1) + ' A'}`]] : []).concat([
      ['Mounting', D.ground ? 'Ground mount' : (D.panels.some(p => p.flatRack) ? 'Roof mount — includes ballasted flat-roof racks' : 'Roof mount, flush to the roof') + (D.ground ? '' : ` · ${F.roofing || 'roof covering to be confirmed'} · ${F.stories || '—'}-story building`)],
      ['Roof framing', D.ground ? 'n/a' : (F.frame ? `${F.frame} at ${F.fspacing} in. on centre, ${F.sheathing} deck` : 'to be measured on site')],
      ['Connection to the service', E.interconnect.method === 'load' ? `Back-fed ${E.pvOcpd} A breaker in the ${E.bus} A main panel` + (E.mainDerated ? `, main breaker reduced to ${E.mainA} A` : '') : `Supply-side connection with a ${E.pvOcpd} A fused disconnect`],
      ['Modeled production', prod],
      ['Design temperatures', `${f1(T0.low, 0)} °C low, ${f1(T0.high, 0)} °C high — ${T0.source}`],
      ['Design loads', `Wind ${D.S.avansWindMph || 115} mph, exposure ${D.S.avansExposure || 'B'}; ground snow ${D.S.avansSnowPsf != null ? D.S.avansSnowPsf : 30} psf` + (D.F.loadsrc ? ' — ' + D.F.loadsrc : ' — program defaults, not yet confirmed for this address')]
    ]), { size: 10.5 }); s += t1.svg; yL += t1.h + 22;
    s += T(x, yL, 'GENERAL NOTES', { size: 13, bold: true }); yL += 18;
    for (const l of ['Field verify before installation: existing roof framing, main panel busbar rating and condition, wire lengths, equipment locations, fire-code setbacks and pathways, and local amendments.',
      'All equipment listed and labeled by a recognized testing laboratory and installed to the makers\' instructions. Working clearance of 30 in. wide by 36 in. deep kept in front of electrical equipment (NEC 110.26).',
      'Conductors exposed on the roof are PV wire or equal, rated 90 °C wet; raceways on the roof are held at least 7/8 in. above the surface.',
      site.source ? 'Roof outline and roof-top objects on PV-2 are traced from the ' + site.source + ' (about ±0.5 m); confirm on site.' : 'No surface model was available: PV-2 shows the modules only.']) { const p = para(x, yL, '• ' + l, Math.floor(colW / 5.9), { size: 10.5 }); s += p.svg; yL += p.h + 5; }
    // right column: vicinity map, sheet index, codes
    let yR = y - 8; s += T(x2, yR, 'VICINITY MAP', { size: 13, bold: true }); yR += 8;
    const vh = Math.round(w2 * 0.62);
    s += site.vicinity ? `<image href="${esc(site.vicinity)}" xlink:href="${esc(site.vicinity)}" x="${x2}" y="${yR}" width="${w2}" height="${vh}" preserveAspectRatio="xMidYMid slice"/>` : `<rect x="${x2}" y="${yR}" width="${w2}" height="${vh}" fill="#eef0f2"/>` + T(x2 + w2 / 2, yR + vh / 2, 'Map not available', { size: 11, anchor: 'middle' });
    s += `<rect x="${x2}" y="${yR}" width="${w2}" height="${vh}" fill="none" stroke="#000"/>` + north(x2 + w2 - 34, yR + 36, '');
    yR += vh + 24; s += T(x2, yR, 'SHEET INDEX', { size: 13, bold: true }); yR += 8;
    const t2 = table(x2, yR, [{ t: 'Sheet', w: 70 }, { t: 'Title', w: w2 - 70 }], sheets.map(q => [q[0], q[1]]), { size: 10.5 }); s += t2.svg; yR += t2.h + 22;
    s += T(x2, yR, 'CODES AND STANDARDS', { size: 13, bold: true }); yR += 18;
    for (const l of [`${F.nec ? F.nec + ' ' : ''}National Electrical Code (NFPA 70): Articles 690, 705, 240, 250, 310.`, `${F.bcode || ''} International Residential / Building / Fire Codes as adopted locally; ASCE 7 wind and snow loads.`, 'UL 1741 / IEEE 1547 inverters; UL 2703 racking; UL 61730 modules.', 'Interconnection rules of ' + (D.project.utility || 'the serving utility') + '.']) { const p = para(x2, yR, '• ' + l, Math.floor(w2 / 5.8), { size: 10.5 }); s += p.svg; yR += p.h + 4; }
    return sheet(D, E, 'PV-0', 'Cover sheet', s);
  }

  // PV-1 site plan on an aerial image
  PS.staticMap = async function (q) {
    const key = (typeof DS_CONFIG !== 'undefined' && DS_CONFIG.GOOGLE_MAPS_KEY) || '';
    const res = await Promise.race([fetch('https://maps.googleapis.com/maps/api/staticmap?' + q + '&key=' + encodeURIComponent(key)), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 15000))]);
    if (!res.ok) throw new Error('HTTP ' + res.status); const blob = await res.blob(); if (!/^image\//.test(blob.type)) throw new Error('not an image');
    return await new Promise((ok, bad) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = bad; fr.readAsDataURL(blob); });
  };
  PS.aerial = async function (D, site) {
    // frame everything that must be on the sheet: modules, marked equipment, property line
    const pts = D.panels.map(p => [p.center.latitude, p.center.longitude]).concat(Object.values(D.equip).map(q => [q.lat, q.lng])).concat((D.parcel || []).map(q => [q.lat, q.lng]));
    let a0 = Infinity, a1 = -Infinity, o0 = Infinity, o1 = -Infinity; pts.forEach(q => { a0 = Math.min(a0, q[0]); a1 = Math.max(a1, q[0]); o0 = Math.min(o0, q[1]); o1 = Math.max(o1, q[1]); });
    const la = (a0 + a1) / 2, lo = (o0 + o1) / 2, ext = Math.max(12, Math.max((a1 - a0) * 110540, (o1 - o0) * 111320 * Math.cos(la * Math.PI / 180)) / 2 + 8);
    let z = 21; const mpp = zz => 156543.03392 * Math.cos(la * Math.PI / 180) / Math.pow(2, zz); while (z > 14 && mpp(z) * 640 < ext * 2.3) z--;
    const out = { z, mpp: mpp(z), data: null, lat: la, lng: lo };
    try { out.data = await PS.staticMap(`center=${la.toFixed(6)},${lo.toFixed(6)}&zoom=${z}&size=640x640&scale=2&maptype=satellite`); } catch (e) { out.error = String(e.message || e); }
    return out;
  };
  function sheetSite(D, E, site) {
    const A = site.aerial || {}, la = A.lat || site.center.lat, lo = A.lng || site.center.lng, z = A.z || 20, mpp = () => A.mpp || 0.1;
    const IMG = 880, x0 = 40, y0 = 70, url = A.data || '';
    const wx = lng => (lng + 180) / 360 * 256 * Math.pow(2, z), wy = lat => { const sn = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + sn) / (1 - sn)) / (4 * Math.PI)) * 256 * Math.pow(2, z); };
    const k = IMG / 640, px = (lat, lng) => [x0 + IMG / 2 + (wx(lng) - wx(lo)) * k, y0 + IMG / 2 + (wy(lat) - wy(la)) * k];
    const dist = (a, b) => Math.hypot((a.lat - b.lat) * 110540, (a.lng - b.lng) * 111320 * Math.cos(a.lat * Math.PI / 180)), ft = m => f1(m / 0.3048, 0) + ' ft';
    let s = heading(40, 44, 'SITE PLAN') + `<clipPath id="cpS"><rect x="${x0}" y="${y0}" width="${IMG}" height="${IMG}"/></clipPath>${url ? `<image href="${esc(url)}" xlink:href="${esc(url)}" x="${x0}" y="${y0}" width="${IMG}" height="${IMG}" preserveAspectRatio="none"/>` : `<rect x="${x0}" y="${y0}" width="${IMG}" height="${IMG}" fill="#eef0f2"/>` + T(x0 + IMG / 2, y0 + 40, 'Aerial image could not be loaded — positions only.', { size: 12, anchor: 'middle', fill: '#b00020' })}<g clip-path="url(#cpS)">`;
    for (const p of D.panels) { const a = getPanelAngles(p), c = panelCorners(p.center, D.S.panelWidthM, D.S.panelHeightM, p.orientation, a.azimuth); s += `<polygon points="${c.map(q => px(q.lat, q.lng).map(v => v.toFixed(1)).join(',')).join(' ')}" fill="rgba(20,60,160,.55)" stroke="#fff" stroke-width=".7"/>`; }
    const rows = []; let minSet = null;
    if (D.parcel) { const P = D.parcel, pp = P.map(q => px(q.lat, q.lng));
      s += `<polygon points="${pp.map(q => q.map(v => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#000" stroke-width="4"/><polygon points="${pp.map(q => q.map(v => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#ffd400" stroke-width="2.2" stroke-dasharray="14 5 3 5"/>`;
      P.forEach((a, i) => { const b = P[(i + 1) % P.length], m = [(pp[i][0] + pp[(i + 1) % P.length][0]) / 2, (pp[i][1] + pp[(i + 1) % P.length][1]) / 2]; s += `<rect x="${m[0] - 24}" y="${m[1] - 9}" width="48" height="17" rx="3" fill="rgba(255,255,255,.9)"/>` + T(m[0], m[1] + 4, ft(dist(a, b)), { size: 10.5, bold: true, anchor: 'middle' }); });
      // shortest distance from any module centre to the property line
      const cosl = Math.cos(la * Math.PI / 180), xy = q => [(q.lng - lo) * 111320 * cosl, (q.lat - la) * 110540], L = P.map(xy); let best = Infinity, bp = null;
      for (const p of D.panels) { const c = xy({ lat: p.center.latitude, lng: p.center.longitude }); for (let i = 0; i < L.length; i++) { const a = L[i], b = L[(i + 1) % L.length], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))), qx = a[0] + t * dx, qy = a[1] + t * dy, d = Math.hypot(c[0] - qx, c[1] - qy); if (d < best) { best = d; bp = [c, [qx, qy]]; } } }
      if (bp) { minSet = Math.max(0, best - Math.max(D.S.panelWidthM, D.S.panelHeightM) / 2); const back = q => px(la + q[1] / 110540, lo + q[0] / (111320 * cosl)), a = back(bp[0]), b = back(bp[1]);
        s += `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="#fff" stroke-width="2.4"/><line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="#c62828" stroke-width="1.3" stroke-dasharray="5 3"/>`; }
      rows.push(['Property line', `${P.length} corners as marked; sides labelled`]); rows.push(['Array to nearest property line', minSet != null ? '≈ ' + ft(minSet) : '—']); }
    else rows.push(['Property line', 'Not marked. Add it in the program ("Draw property line") or from a survey.']);
    const EQ = { meter: ['M', 'Utility meter', '#0f172a'], panel: ['P', 'Main service panel', '#1d4ed8'], disc: ['D', 'AC disconnect', '#b91c1c'], inv: ['I', E.topology === 'micro' ? 'AC combiner' : 'Inverter', '#047857'] };
    const run = (a, b) => { if (!a || !b) return ''; const p1 = px(a.lat, a.lng), p2 = px(b.lat, b.lng); return `<line x1="${p1[0].toFixed(1)}" y1="${p1[1].toFixed(1)}" x2="${p2[0].toFixed(1)}" y2="${p2[1].toFixed(1)}" stroke="#fff" stroke-width="3.2"/><line x1="${p1[0].toFixed(1)}" y1="${p1[1].toFixed(1)}" x2="${p2[0].toFixed(1)}" y2="${p2[1].toFixed(1)}" stroke="#047857" stroke-width="1.6" stroke-dasharray="8 4"/>`; };
    if (D._fence) { const fp = D._fence.corners.map(c => { const g2 = D._fence.ll(c); return px(g2.lat, g2.lng).map(v => v.toFixed(1)).join(','); }).join(' '); s += `<polygon points="${fp}" fill="none" stroke="#fff" stroke-width="4"/><polygon points="${fp}" fill="none" stroke="#000" stroke-width="2" stroke-dasharray="12 4 2 4"/>`; rows.push(['Fence', `${f1(D._fence.perimFt, 0)} ft, ${D._fence.clrFt} ft clear of the modules — see PV-8`]); }
    const q = D.equip, svc = q.panel || q.meter;
    if (q.inv) s += run({ lat: site.center.lat, lng: site.center.lng }, q.inv) + (q.disc ? run(q.inv, q.disc) + run(q.disc, svc) : run(q.inv, svc));
    for (const kk in EQ) if (q[kk]) { const c = px(q[kk].lat, q[kk].lng); s += `<circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="12" fill="${EQ[kk][2]}" stroke="#fff" stroke-width="2"/>` + T(c[0], c[1] + 4.5, EQ[kk][0], { size: 12, bold: true, anchor: 'middle', fill: '#fff' }); }
    s += `</g><rect x="${x0}" y="${y0}" width="${IMG}" height="${IMG}" fill="none" stroke="#000"/>`;
    const m = mpp() / k, nice = [1, 2, 5, 10, 20, 50, 100, 200].map(v => v * 0.3048).find(v => v / m > 90) || 30.48, bx = x0 + 20, byy = y0 + IMG - 22;
    s += `<rect x="${bx - 8}" y="${byy - 22}" width="${nice / m + 16}" height="34" fill="rgba(255,255,255,.85)"/><line x1="${bx}" y1="${byy}" x2="${bx + nice / m}" y2="${byy}" stroke="#000" stroke-width="3"/>` + T(bx, byy - 7, `${Math.round(nice / 0.3048)} ft`, { size: 11, bold: true });
    s += north(x0 + IMG - 46, y0 + 56, 'true north');
    const xr = x0 + IMG + 22, wr = DW - IMG - 44; let y = y0;
    for (const kk in EQ) rows.push([`${EQ[kk][0]} — ${EQ[kk][1]}`, q[kk] ? 'marked' : 'not marked']);
    if (q.meter && q.disc) { const d = dist(q.meter, q.disc) / 0.3048, ppl = /PPL/i.test(D.project.utility || ''); rows.push(['Disconnect to meter', `${f1(d, 0)} ft` + (ppl ? (d <= 3.5 ? ' — beside the meter, as PPL asks' : ' — PPL asks for the disconnect beside and in sight of the meter; another location needs PPL approval') : ' — keep in sight of the meter where the utility requires')]); }
    rows.push(['Wire run, array to ' + (E.topology === 'micro' ? 'combiner' : 'inverter'), D.lenDc + ' ft']); rows.push(['Wire run to the service', D.lenAc + ' ft']);
    const t = table(xr, y, [{ t: 'Item', w: wr * 0.42 }, { t: 'On this plan', w: wr * 0.58 }], rows, { size: 10.5 }); s += t.svg; y += t.h + 16;
    for (const l of ['Blue: PV modules. Green dashed: wire route between marked equipment (straight lines; actual routing follows the building).' + (D.parcel ? ' Yellow: property line. Red dashed: shortest distance from the array to it.' : ''), 'Image: Google aerial imagery, which may be older than current site conditions. Property line as marked by the designer, not a survey.', D.ground ? 'Ground array: trench route to the service to be laid out on site.' : '']) { if (!l) continue; const p = para(xr, y + 8, l, Math.floor(wr / 5.7), { size: 10.5 }); s += p.svg; y += p.h + 8; }
    return sheet(D, E, 'PV-1', 'Site plan', s);
  }
  function north(x, y, label) { return `<g><circle cx="${x}" cy="${y}" r="26" fill="rgba(255,255,255,.9)" stroke="#000"/><path d="M${x} ${y - 22} L${x + 9} ${y + 12} L${x} ${y + 5} L${x - 9} ${y + 12} Z" fill="#000"/>${T(x, y - 30, 'N', { size: 14, bold: true, anchor: 'middle' })}${T(x, y + 40, label, { size: 8.5, anchor: 'middle' })}</g>`; }

  // PV-2 array layout (vector, to scale) with circuit map
  function sheetLayout(D, E, site) {
    const pr = site.proj, polys = D.panels.map(p => { const a = getPanelAngles(p), c = PS.planCorners(D, p); return { p, a, pts: c.map(q => pr(q.lat, q.lng)), ctr: pr(p.center.latitude, p.center.longitude) }; });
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
    const need = PS.setbackIn(D, site), res = D.project.cls !== 'commercial';
    for (const pl of site.planes) { const a = pl.ridge[0], b = pl.ridge[1], off = need * 0.0254 * pl.cosP, c = pl.back(pl.uTop - off, pl.v0), d = pl.back(pl.uTop - off, pl.v1);
      s += `<line x1="${X(a[0]).toFixed(1)}" y1="${Y(a[1]).toFixed(1)}" x2="${X(b[0]).toFixed(1)}" y2="${Y(b[1]).toFixed(1)}" stroke="#000" stroke-width="2.4"/><line x1="${X(c[0]).toFixed(1)}" y1="${Y(c[1]).toFixed(1)}" x2="${X(d[0]).toFixed(1)}" y2="${Y(d[1]).toFixed(1)}" stroke="#c62828" stroke-width="1.2" stroke-dasharray="7 4"/>`; }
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
    if (!D.ground && site.planes.length) {
      const tol = 20, rws = site.planes.sort((a, b) => b.n - a.n).slice(0, 10).map(pl => { const inch = pl.clearM / 0.0254; return [`Roof ${pl.seg + 1}`, `${f1(inch, 0)} in.`, need + ' in.', inch >= need + tol ? 'OK' : (inch < need - tol ? 'SHORT' : 'MEASURE')]; });
      const t3 = table(xr, y, [{ t: 'Top row to upper roof edge', w: wr * 0.34 }, { t: 'Clear', w: wr * 0.2, a: 'r' }, { t: 'Required', w: wr * 0.2, a: 'r' }, { t: 'Result', w: wr * 0.26 }], rws, { size: 10.5 }); s += t3.svg; y += t3.h + 12;
      notes.push(`Heavy line: upper edge of each roof plane with modules. Red dashed line: ${need} in. fire setback below it${site.coverage != null ? ` (array covers ${f1(site.coverage * 100, 0)} % of the roof seen from above; IRC R324.6.2 asks 18 in. up to 33 %, 36 in. above)` : ''}. Measured on a ${site.source ? '0.5 m' : ''} surface grid, so readings within about 20 in. of the limit say MEASURE: confirm with a tape on the roof.`);
      notes.push(res ? 'Pathways: IRC R324.6.1 asks for two 36 in. pathways from eave to ridge on separate roof planes, one on the street or driveway side. Show them here once confirmed on site.' : 'Commercial roofs: IFC 1205.3 asks for a 6 ft clear perimeter (4 ft where both building axes are 250 ft or less) and pathways to roof access and equipment. Confirm with the fire official.');
    } else if (!D.ground) notes.push('Fire-code setbacks and pathways (IRC R324.6 / IFC 1205) could not be measured here; confirm on the roof.');
    if (D.ground && D.R.mountInfo && D.R.mountInfo.ground) { const g = D.R.mountInfo.ground; notes.push(`Rows: ${f1((g.minPitchM || 0) / 0.3048, 1)} ft centre to centre (closest pair); coverage ratio ${f1((g.gcr || 0) * 100, 0)} %.` + (g.site && g.site.slopePct != null ? ` Ground slope about ${f1(g.site.slopePct, 0)} %.` : '')); }
    notes.push('Circuit map is a starting point: the installer may regroup modules within the limits on PV-4.');
    for (const l of notes) { const p = para(xr, y + 10, l, Math.floor(wr / 5.6), { size: 10.5 }); s += p.svg; y += p.h + 8; }
    return sheet(D, E, 'PV-2', D.ground ? 'Ground array layout' : 'Roof array layout', s);
  }

  // PV-3 single-line diagram
  function sheetSLD(D, E, LBL) {
    let s = heading(40, 44, 'SINGLE-LINE DIAGRAM'); const cy = 330, tags = E.circuits, com = D.project.cls === 'commercial', FX = E.fault || {}; let lblPad = 46;
    const box = (x, w, h, title, lines, o = {}) => { let g = `<rect x="${x}" y="${cy - h / 2}" width="${w}" height="${h}" fill="#fff" stroke="#000" stroke-width="${o.heavy ? 2 : 1.3}" ${o.dash ? 'stroke-dasharray="6 4"' : ''}/>`; g += T(x + w / 2, cy - h / 2 - 8, title, { size: 11.5, bold: true, anchor: 'middle' }); let yy = cy + h / 2 + 16 + (/^MAIN S/.test(title) ? 26 : 0); for (const l of lines) for (const ll of wrap(l, Math.max(14, Math.floor((w + lblPad) / 5.6)))) { g += T(x + w / 2, yy, ll, { size: 10, anchor: 'middle' }); yy += 13; } return g; };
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
      const cen = E.inverter.central && E.dc;
      if (cen) nodes.push({ w: 120, h: 110, title: E.dc.boxes > 1 ? `DC COMBINERS (${E.dc.boxes})` : 'DC COMBINER', lines: [`up to ${E.dc.perBox} strings each`, `${E.dc.sFuse} A fuse per string, both poles`, `${E.dc.boxOcpd} A load-break DC disconnect`, `${f1(E.dcMaxV, 0)} V DC max, NEMA 4X`], tagIn: '1', draw: x => fuse(x + 36, E.dc.sFuse) + sw(x + 86) });
      nodes.push({ w: 130, h: 110, title: (E.inverter.count > 1 ? `INVERTERS (${E.inverter.count})` : 'INVERTER'), lines: [E.inverter.model, `${f1(E.inverter.Iu, 1)} A AC each`, cen ? `${E.dc.inputs} protected DC inputs, ${E.dc.inA} A` : se ? 'integrated DC disconnect and rapid shutdown' : 'DC disconnect at inverter', 'UL 1741'], tagIn: se || cen ? '2' : '1', draw: x => `<line x1="${x}" y1="${cy + 55}" x2="${x + 130}" y2="${cy - 55}" stroke="#000" stroke-width=".8"/>${T(x + 30, cy - 22, 'DC', { size: 12, bold: true, anchor: 'middle' })}${T(x + 100, cy + 34, 'AC', { size: 12, bold: true, anchor: 'middle' })}` });
      if (E.combiner) nodes.push({ w: 120, h: 110, title: 'AC COMBINER', lines: [E.combiner.label], tagIn: se || cen ? '3' : '2', draw: x => brk(x + 60, E.combiner.each) });
    }
    if (E.xfmr) { const xc = E.circuits.find(c => c.kind === 'xf-pri') || (E.xfmr.tag && { tag: E.xfmr.tag }); nodes.push({ w: 110, h: 100, title: 'TRANSFORMER', lines: [`${E.xfmr.kva} kVA dry type`, `${E.xfmr.priV} V to ${E.xfmr.secV} V, 3-phase`, 'overcurrent protection both sides'], tagIn: xc ? xc.tag : '', draw: x => `<circle cx="${x + 42}" cy="${cy}" r="20" fill="none" stroke="#000" stroke-width="1.4"/><circle cx="${x + 68}" cy="${cy}" r="20" fill="none" stroke="#000" stroke-width="1.4"/>` }); }
    nodes.push({ w: 110, h: 90, title: 'AC DISCONNECT', lines: [`${BUS_STD.concat([30, 60]).sort((a, b) => a - b).find(b => b >= E.pvOcpd)} A, ${three ? '3' : '2'}-pole, ${load ? 'non-fused' : 'fused ' + E.pvOcpd + ' A'}`, 'lockable, visible blade, NEMA 3R', 'within sight of the meter where the utility requires'].concat(FX.aicPv ? [`${FX.aicPv} kA rating or higher`] : []), tagIn: E.feeder.tag, draw: x => sw(x + 38) + (load ? '' : fuse(x + 80, E.pvOcpd)) });
    if (load) nodes.push({ w: 170, h: 150, title: com ? 'MAIN SWITCHBOARD' : 'MAIN SERVICE PANEL', lines: [`${E.bus} A bus, ${E.mainA} A main breaker` + (D.svc.upgraded ? ' — NEW' : E.mainDerated ? ' — NEW main breaker' : ' — existing'), `${E.pvOcpd} A back-fed PV breaker at the end of the bus opposite the main`].concat(FX.aicSvc ? [D.svc.upgraded ? `${FX.aicSvc} kA rating or higher` : `confirm the panel is rated ${FX.aicSvc} kA or higher`] : []), tagIn: E.feeder.tag, heavy: true, draw: x => brk(x + 36, E.pvOcpd) + `<line x1="${x + 70}" y1="${cy - 60}" x2="${x + 70}" y2="${cy + 60}" stroke="#000" stroke-width="4"/>` + brk(x + 122, D.svc.main) + T(x + 70, cy + 72, 'bus', { size: 9, anchor: 'middle' }) + `<line x1="${x + 70}" y1="${cy + 40}" x2="${x + 100}" y2="${cy + 40}" stroke="#000"/>` + T(x + 104, cy + 44, 'loads', { size: 9 }) });
    else { nodes.push({ w: 96, h: 80, title: 'SUPPLY-SIDE TAP', lines: [], tagIn: E.feeder.tag, draw: x => `<circle cx="${x + 48}" cy="${cy}" r="5"/><line x1="${x + 48}" y1="${cy}" x2="${x + 48}" y2="${cy + 40}" stroke="#000" stroke-width="1.6"/>` });
      nodes.push({ w: 130, h: 120, title: com ? 'MAIN SWITCHBOARD' : 'MAIN SERVICE PANEL', lines: [`${E.bus} A bus, ${E.mainA} A main breaker` + (D.svc.upgraded ? ' — NEW' : E.mainDerated ? ' — NEW main breaker' : ' — existing'), 'tap between the meter and the main breaker, listed connectors (NEC 705.11)'].concat(FX.aicSvc ? [D.svc.upgraded ? `${FX.aicSvc} kA rating or higher` : `confirm the panel is rated ${FX.aicSvc} kA or higher`] : []), dash: false, below: true, draw: x => '' }); }
    nodes.push({ w: 70, h: 70, title: 'UTILITY METER', lines: ['bi-directional (net)', D.project.utility || ''], draw: x => `<circle cx="${x + 35}" cy="${cy}" r="22" fill="#fff" stroke="#000" stroke-width="1.4"/>${T(x + 35, cy + 5, 'M', { size: 16, bold: true, anchor: 'middle' })}` });
    const foldUT = com && FX.kva && nodes.filter(nd => !nd.below).length >= 7;
    if (com && FX.kva && !foldUT) nodes.push({ w: 96, h: 80, title: 'UTILITY TRANSFORMER', lines: [`${FX.kva} kVA${FX.est ? ' (estimated)' : ''}`, `${Math.round(FX.Ixf).toLocaleString('en-US')} A fault current`], draw: x => `<circle cx="${x + 36}" cy="${cy}" r="18" fill="none" stroke="#000" stroke-width="1.4"/><circle cx="${x + 60}" cy="${cy}" r="18" fill="none" stroke="#000" stroke-width="1.4"/>` });
    nodes.push({ w: 90, h: 70, title: 'UTILITY GRID', lines: [D.svc.label], draw: x => `<path d="M${x + 20} ${cy} q8 -18 16 0 t16 0 t16 0" fill="none" stroke="#000" stroke-width="1.6"/>` });
    if (foldUT) nodes[nodes.length - 1].lines.push(`utility transformer ${FX.kva} kVA${FX.est ? ' (estimated)' : ''}`, `${Math.round(FX.Ixf).toLocaleString('en-US')} A fault current`);
    nodes.forEach(nd => { const kk = /DISCONNECT/.test(nd.title) ? 'disc' : /^MAIN S/.test(nd.title) ? 'svc' : /INVERTER/.test(nd.title) ? 'inv' : /^DC COMB/.test(nd.title) ? 'dc' : /COMBINER/.test(nd.title) ? 'comb' : null, ls = kk ? (LBL || []).filter(l => l.at === kk).map(l => l.no) : []; if (ls.length) nd.lines = nd.lines.concat(['Labels ' + ls.join(', ') + ' — see PV-6']); });
    const inline = nodes.filter(nd => !nd.below), totalW = inline.reduce((a, nd) => a + nd.w, 0), gap = Math.max(20, Math.min(84, (DW - 60 - totalW) / (inline.length - 1))); lblPad = Math.max(8, Math.min(46, gap - 10));
    let x = 40 + Math.max(0, (DW - 40 - totalW - gap * (inline.length - 1)) / 2), prevEnd = null, tapX = null;
    for (const nd of nodes) {
      if (nd.below) { const bx = tapX - nd.w / 2 + 85, by = cy + 150, mx = bx + nd.w / 2; s += `<line x1="${tapX}" y1="${cy + 40}" x2="${tapX}" y2="${by}" stroke="#000" stroke-width="1.6"/><rect x="${bx - 60}" y="${by}" width="${nd.w + 120}" height="${Math.min(146, 34 + nd.lines.reduce((t, l) => t + wrap(l, 46).length, 0) * 12)}" fill="#fff" stroke="#000" stroke-width="2"/>` + T(mx, by + 20, nd.title, { size: 11.5, bold: true, anchor: 'middle' }); let ly = by + 38; nd.lines.forEach(l => wrap(l, 46).forEach(ll => { s += T(mx, ly, ll, { size: 9.5, anchor: 'middle' }); ly += 12; })); s += gnd(bx + nd.w + 44, by + Math.min(146, 34 + nd.lines.reduce((t, l) => t + wrap(l, 46).length, 0) * 12)); continue; }
      if (prevEnd != null) s += wire(prevEnd, x, nd.tagIn);
      s += box(x, nd.w, nd.h, nd.title, nd.lines, nd) + nd.draw(x);
      if (E.battery && (E.battery.dc ? /^INVERTER/.test(nd.title) : nd.title === 'AC COMBINER')) { const B = E.battery, lx = x + nd.w - 10, top = cy - nd.h / 2, bw = 196, bh = 96, bx = Math.max(44, lx - bw / 2), by = top - 44 - bh;
        s += `<line x1="${lx}" y1="${top}" x2="${lx}" y2="${by + bh}" stroke="#000" stroke-width="1.6" ${B.dc ? 'stroke-dasharray="7 4"' : ''}/><circle cx="${lx}" cy="${top}" r="2.6"/>`;
        s += `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="#fff" stroke="#000" stroke-width="1.5"/>` + [['BATTERY STORAGE', 11.5, true], [B.label, 9.5], [`${f1(B.kwh, 1)} kWh · ${f1(B.kw, 1)} kW · ${B.chem} · UL 9540`, 9.5], [B.dc ? 'DC-coupled to the inverter battery input' : `AC-coupled · circuit B · ${f1(B.I, 1)} A continuous`, 9.5], [B.dc ? 'maker\'s cable set and DC disconnect' : `${B.ocpd} A 2-pole breaker in the combiner`, 9.5], ['disconnect at the unit · gateway per maker', 9.5]].map((q, k) => T(bx + bw / 2, by + 17 + k * 14.5, q[0], { size: q[1], bold: !!q[2], anchor: 'middle' })).join(''); }
      if (/SUPPLY-SIDE/.test(nd.title)) tapX = x + 48;
      if (/^MAIN S/.test(nd.title)) s += gnd(x + nd.w - 20, cy + nd.h / 2);
      prevEnd = x + nd.w; x += nd.w + gap;
    }
    s += para(40, 80, `Equipment grounding conductor runs with every circuit. Grounding electrode system: existing, to be verified and bonded per NEC 250${E.gec ? ' (' + cuName(E.gec.sz) + ' copper electrode conductor, PV-4A)' : ''}. Rapid shutdown: ${micro || se ? 'module-level electronics, initiated by opening the AC disconnect' : 'listed module-level devices with an initiator at the service'} (NEC 690.12).`, 205, { size: 10.5 }).svg;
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

  // UT-1 utility interconnection worksheet: every answer the Pennsylvania application (PUC standard Level 1–4 form) and the PPL online request ask for.
  function sheetUtility(D, E, T0, site) {
    const F = D.F || {}, kwAc = E.Itot * E.acVolts * (D.svc.three ? Math.sqrt(3) : 1) / 1000, ppl = /PPL/i.test(D.project.utility || ''), bat = D.bat, B = bat && bat.spec || {};
    const level = kwAc <= 10 ? 'Level 1 — certified inverter-based, 10 kW or less' : kwAc <= 2000 ? 'Level 2 — certified inverter-based, over 10 kW up to 2,000 kW' : 'Level 3 — over 2,000 kW';
    const fee = kwAc <= 10 ? '$100' : kwAc <= 2000 ? `$250 + $1 per kW = $${f1(250 + kwAc, 0)}` : `$350 + $2 per kW = $${f1(350 + 2 * kwAc, 0)}`, blank = '________________', prod = D.R.annualProd;
    let s = heading(40, 44, 'UTILITY INTERCONNECTION WORKSHEET' + (D.project.utility ? ' — ' + String(D.project.utility).toUpperCase() : '')), y = 62;
    const rowsL = [
      ['Review level', level], ['Application fee' + (ppl ? ' (PPL schedule)' : ''), ppl ? fee : 'per the utility\'s schedule'],
      ['Customer-generator name', F.owner || (D.project.name !== 'Customer' ? D.project.name : blank)], ['Facility address', D.project.address || blank],
      ['Utility account number', blank], ['Meter number', blank], ['Current annual use (kWh)', blank], ['Estimated in-service date', blank],
      ['Generator owned by', 'customer  /  third party (circle one)'],
      ['Equipment installation contractor', [F.contractor, F.license && 'license ' + F.license, F.cphone].filter(Boolean).join(' · ') || blank], ['Electrical contractor', blank],
      ['Existing service', `${D.svc.label}, ${D.svc.existing} A` + (D.svc.upgraded ? ` (upgraded to ${D.svc.main} A with this project)` : '')],
      ['Point of connection', E.interconnect.method === 'load' ? `Load side: ${E.pvOcpd} A back-fed breaker in the ${E.bus} A main panel` + (E.mainDerated ? `, main breaker reduced to ${E.mainA} A` : '') : `Supply side: ${E.pvOcpd} A fused disconnect ahead of the main breaker`]];
    const rowsR = [
      ['Energy source / inverter type', 'Solar photovoltaic · ' + (E.inverter.central ? 'central inverter' : E.inverter.se ? 'string inverter with optimizers' : /micro/i.test(E.inverter.label) ? 'microinverters' : 'string inverter')],
      ['Inverter manufacturer and model', E.inverter.label], ['Number of inverter units', String(E.inverter.count)],
      ['Inverter rating', `${f1(kwAc, 2)} kW AC total · ${f1(E.Itot, 1)} A AC · ${D.svc.three ? '3' : '1'} phase · ${E.acVolts} V AC`],
      ['DC source rating', `${f1(D.kw, 2)} kW DC — ${D.n} × ${D.mod.brand || ''} ${D.mod.model || ''}`.trim()], ['Power factor / frequency', '100 % (unity) · 60 Hz'],
      ['IEEE 1547 / UL 1741 certification', 'Yes — see the inverter data sheet in this set (confirm the smart-inverter listing the utility asks for)'],
      ['Battery', bat ? `Yes — ${bat.count} × ${B.brand || ''} ${B.model || ''}`.trim() + (B.continuousKw ? `, ${f1(bat.count * B.continuousKw, 1)} kW` : '') + (B.usableKwh ? `, ${f1(bat.count * B.usableKwh, 1)} kWh` : '') + ' · backup / energy offset (circle one)' : 'No'],
      ['Utility-accessible AC disconnect', 'Yes — lockable, visible-break, shown on PV-1 and PV-3' + (D.equip && D.equip.disc && D.equip.meter ? '' : ' (mark the meter and disconnect on the map to show the distance)')],
      ['Export power to the utility', `Yes — up to ${f1(kwAc, 2)} kW AC`], ['Estimated gross annual production', prod ? Math.round(prod).toLocaleString('en-US') + ' kWh' : blank],
      ['Attachments from this plan set', 'One-line diagram PV-3 · site plan PV-1 · equipment data sheets DS pages'], ['After installation', 'Certificate of completion and the electrical inspection approval']];
    const w = (DW - 60) / 2, t1 = table(40, y, [{ t: 'Customer, site and service', w: w * 0.36 }, { t: 'Answer', w: w * 0.64 }], rowsL, { size: 11 }), t2 = table(40 + w + 20, y, [{ t: 'Generating equipment', w: w * 0.36 }, { t: 'Answer', w: w * 0.64 }], rowsR, { size: 11 });
    s += t1.svg + t2.svg; y += Math.max(t1.h, t2.h) + 24;
    const notes = [ppl ? 'PPL Electric Utilities takes interconnection applications only through its online contractor portal (a Distributed Energy Resources work request); no paper form is filed. Type these answers into the portal and upload PV-1, PV-3 and the data sheets (5 MB limit per file).' : 'Copy these answers into the utility\'s interconnection application. In Pennsylvania the form is the Public Utility Commission\'s standard Level 1–4 application.',
      'Blank lines are facts this program does not hold: account and meter numbers from the bill, the electrical contractor, and the planned in-service date.',
      'Changing the system size or the inverter after the application is filed usually means filing again, so apply after the design is final.'];
    for (const l of notes) { const pp = para(40, y, '• ' + l, 190, { size: 11 }); s += pp.svg; y += pp.h + 6; }
    return sheet(D, E, 'UT-1', 'Utility interconnection worksheet', s);
  }

  // PV-4A fault current, transformer and grounding
  function sheetFault(D, E) {
    const X = E.fault, A = n => Math.round(n).toLocaleString('en-US') + ' A'; let s = heading(40, 44, 'FAULT CURRENT, EQUIPMENT RATINGS AND GROUNDING'), y = 62;
    const rows = [
      ['Utility transformer', `${X.kva} kVA, ${D.svc.label}, ${X.z} % impedance` + (X.est ? ' — estimated, not yet confirmed with the utility' : ' — as entered from the utility'), X.est ? 'By the utility — confirm' : ''],
      ['Transformer full-load current', `${X.kva} kVA × 1000 / (${E.acVolts} V${D.svc.three ? ' × 1.732' : ''}) = ${A(X.fla)}`, ''],
      ['Fault current at the transformer', `${A(X.fla)} × 100 / (0.9 × ${X.z} %) = ${A(X.Ixf)} — impedance taken 10 % low, the worst case allowed by the transformer standard`, ''],
      ['Service conductors', `${X.Lsvc} ft of ${X.svcWire} in ${X.raceway}: f = ${X.threeTxt} × L × I / (C × n × E), M = 1 / (1 + f)`, ''],
      ['Fault current at the service equipment', `${A(X.Isvc)} from the utility + ${A(X.pvAdd)} from the ${E.battery && !E.battery.dc ? 'inverters and battery' : 'inverters'} (1.2 × rated output) = ${A(X.Isvc + X.pvAdd)}`, D.svc.upgraded ? `New service equipment and PV breaker: ${X.aicSvc} kA interrupting rating or higher` : `New PV breaker or fused switch: ${X.aicSvc} kA or higher. Existing service equipment: confirm the rating marked on it is at least this`],
      ['Fault current at the AC disconnect', `${D.lenAc} ft of ${E.feeder && E.feeder.wire ? E.feeder.wire : 'feeder'} further: ${A(X.Ipv)} + ${A(X.pvAdd)} = ${A(X.Ipv + X.pvAdd)}`, `AC disconnect${E.combiner ? ' and combiner panel' : ''}: ${X.aicPv} kA or higher`]];
    if (E.xfmr) { const x = E.xfmr; rows.push(['Step transformer', `${x.kva} kVA, ${x.priV} V inverter side to ${x.secV} V service side, ${x.z} % impedance assumed · full-load ${f1(x.Ipri, 0)} A / ${f1(x.Isec, 0)} A`, 'Overcurrent protection on both sides, each at 125 % of rated current or the next size up (NEC 450.3(B))']);
      rows.push(['Fault current on the inverter side', `through the transformer: ${A(X.Iinv)}`, `Inverter-side panel and breakers: ${X.aicInv} kA or higher`]); }
    rows.push(['Grounding electrode conductor', `${cuName(E.gec.sz)} copper for ${E.gec.svcWire} service conductors (NEC Table 250.66); 6 AWG is enough to a ground rod, 4 AWG to a concrete-encased electrode`, 'Existing electrode system to be verified on site']);
    rows.push(['Equipment grounding', 'One equipment grounding conductor with every circuit, sized on PV-3 from the overcurrent device (NEC 250.122); module frames and racking bonded by listed hardware', '']);
    const t = table(40, y, [{ t: 'Item', w: 250 }, { t: 'Calculation', w: DW - 20 - 250 - 330 }, { t: 'What it means for the equipment', w: 330 }], rows, { size: 11 }); s += t.svg; y += t.h + 24;
    const notes = ['Method: Eaton Bussmann point-to-point short-circuit calculation with the conductor "C" values for 600 V copper conductors. The inverter contribution is taken as 1.2 times rated output current, the usual planning figure for inverters.',
      'Every breaker, fused switch and panel must carry an interrupting or short-circuit rating at least equal to the fault current at its terminals (NEC 110.9, 110.10).' + (D.project.cls === 'commercial' ? ' On commercial services the available fault current and the date it was calculated are marked on the service equipment (NEC 110.24).' : ''),
      X.est ? 'These figures rest on an estimated utility transformer. Fault current rises with a larger transformer or a shorter service run, so the ratings above are to be confirmed once the utility gives its data.' : ''];
    for (const l of notes) { if (!l) continue; const pp = para(40, y, '• ' + l, 190, { size: 11 }); s += pp.svg; y += pp.h + 6; }
    return sheet(D, E, 'PV-4A', 'Fault current and grounding', s);
  }

  // PV-5 structural
  function sheetStructural(D, E, ST) {
    let s = heading(40, 44, 'STRUCTURAL SUMMARY — ' + (ST.kind === 'ground' ? 'GROUND MOUNT' : 'ROOF MOUNT')), y = 62;
    const t = table(40, y, [{ t: 'Item', w: 260 }, { t: 'Value', w: DW - 20 - 260 - 300 }, { t: 'Result', w: 300 }], ST.rows.map(r => [r[0], r[1], r[2] ? (/^(OVER|over)/.test(r[2]) ? r[2].replace(/^over/, 'OVER') : (/^(By|Compare) /.test(r[2]) ? r[2] : 'OK — ' + r[2])) : '']), { size: 11 }); s += t.svg; y += t.h + 26;
    for (const l of ST.notes) { const p = para(40, y, '• ' + l, 200, { size: 11 }); s += p.svg; y += p.h + 6; }
    return sheet(D, E, 'PV-5', 'Structural summary', s);
  }

  // PV-6 labels
  PS.labels = function (D, E, fence) {
    const micro = E.topology === 'micro', L = [], RED = '#c62828', ed = (D.F && D.F.nec) || '2020', com = D.project.cls === 'commercial', X = E.fault || {}, A = n => Math.round(n).toLocaleString('en-US');
    L.push({ at: 'disc', c: RED, t: 'PV SYSTEM DISCONNECT', b: [], where: 'AC disconnect', ref: 'NEC 690.13(B)' });
    L.push({ at: 'disc', c: RED, t: 'WARNING — ELECTRIC SHOCK HAZARD', b: ['TERMINALS ON THE LINE AND LOAD SIDES MAY BE', 'ENERGIZED IN THE OPEN POSITION'], where: 'AC disconnect', ref: 'NEC 690.13(B)' });
    L.push({ at: 'svc', c: RED, t: E.battery && !E.battery.dc ? 'PV AND ENERGY STORAGE AC POWER SOURCE' : 'PHOTOVOLTAIC AC POWER SOURCE', b: [`RATED AC OUTPUT CURRENT: ${f1(E.Isrc, 1)} A`, `NOMINAL OPERATING AC VOLTAGE: ${E.acVolts} V`], where: 'Point of connection', ref: 'NEC 690.54' });
    L.push({ at: 'svc', c: '#f9a825', dark: true, t: 'SOLAR PV SYSTEM IS EQUIPPED WITH RAPID SHUTDOWN', b: ['TURN RAPID SHUTDOWN SWITCH TO THE "OFF" POSITION', 'TO SHUT DOWN PV SYSTEM AND REDUCE', 'SHOCK HAZARD IN ARRAY'], where: 'Service equipment; title 3/8 in. high, with a roof diagram', ref: 'NEC 690.56(C)' });
    L.push({ at: 'disc', c: RED, t: 'RAPID SHUTDOWN SWITCH FOR SOLAR PV SYSTEM', b: [], where: 'On or within 3 ft of the switch; reflective, 3/8 in. letters', ref: 'NEC 690.56(C)(2)' });
    if (E.interconnect.method === 'load') L.push({ at: 'svc', c: RED, t: 'WARNING: POWER SOURCE OUTPUT CONNECTION', b: ['DO NOT RELOCATE THIS OVERCURRENT DEVICE'], where: 'Beside the back-fed PV breaker', ref: 'NEC 705.12(B)(3)(2)' });
    if (E.combiner) L.push({ at: 'comb', c: RED, t: 'WARNING: THIS EQUIPMENT FED BY MULTIPLE SOURCES', b: ['TOTAL RATING OF ALL OVERCURRENT DEVICES EXCLUDING', 'MAIN SUPPLY OVERCURRENT DEVICE SHALL NOT', 'EXCEED AMPACITY OF BUSBAR'], where: 'AC combiner panel', ref: 'NEC 705.12(B)(3)(3)' });
    L.push({ at: 'svc', c: RED, t: 'WARNING — DUAL POWER SOURCE', b: ['SECOND SOURCE IS PHOTOVOLTAIC SYSTEM'], where: com ? 'Main switchboard' : 'Main service panel', ref: 'NEC 705.12(C)' });
    L.push({ at: 'svc', c: RED, t: 'CAUTION: MULTIPLE SOURCES OF POWER', b: ['PV DISCONNECT LOCATED: ____________________'].concat(ed === '2023' ? ['SERVICE CONTACT (24 h): ____________________'] : ['(installer to fill in and add a location map)']), where: 'Service equipment — directory with a site map', ref: 'NEC 705.10' });
    if (!micro) { L.push({ at: 'inv', c: RED, t: 'PHOTOVOLTAIC DC DISCONNECT', b: [`MAXIMUM DC VOLTAGE: ${f1(E.dcMaxV || 0, 0)} V`], where: 'Inverter DC disconnect', ref: 'NEC 690.53' });
      L.push({ at: 'dc', c: RED, t: ed === '2017' ? 'WARNING: PHOTOVOLTAIC POWER SOURCE' : 'PHOTOVOLTAIC POWER SOURCE', b: [], where: 'DC raceways and boxes, every 10 ft; 3/8 in. white letters on red', ref: 'NEC 690.31(D)(2)' });
      if (E.dc) L.push({ at: 'dc', c: RED, t: 'PV DC COMBINER DISCONNECT', b: [`MAXIMUM DC VOLTAGE: ${f1(E.dcMaxV || 0, 0)} V`, 'WARNING — ELECTRIC SHOCK HAZARD', 'LINE AND LOAD SIDES MAY BE ENERGIZED IN THE OPEN POSITION'], where: 'Each DC combiner box', ref: 'NEC 690.13(B), 690.53' });
      L.push({ at: 'dc', c: RED, t: 'DO NOT DISCONNECT UNDER LOAD', b: [], where: 'PV connectors that are not rated to interrupt current', ref: 'NEC 690.33(D)(2)' }); }
    if (com) { L.push({ at: 'svc', c: '#ef6c00', t: 'WARNING — ARC FLASH AND SHOCK HAZARD', b: ['APPROPRIATE PPE REQUIRED', 'ONLY QUALIFIED PERSONS MAY SERVICE THIS EQUIPMENT'], where: 'Switchboard, panels and combiner', ref: 'NEC 110.16(A)' });
      L.push({ at: 'svc', c: RED, t: 'AVAILABLE FAULT CURRENT', b: [X.est || !X.Isvc ? '________ A  (enter once the utility confirms)' : `${A(X.Isvc + X.pvAdd)} A`, `DATE CALCULATED: ${X.est ? '____________' : D.project.date}`], where: 'Service equipment', ref: 'NEC 110.24(A)' }); }
    if (E.battery) { L.push({ at: 'bat', c: RED, t: 'ENERGY STORAGE SYSTEM DISCONNECT', b: [`NOMINAL AC VOLTAGE: ${E.acVolts} V`, 'AVAILABLE FAULT CURRENT: ________ A (installer)', 'DATE CALCULATED: ____________'], where: 'Battery disconnect', ref: 'NEC 706.15(C)' }); L.push({ at: 'svc', c: RED, t: 'WARNING — ENERGY STORAGE SYSTEM ON SITE', b: ['BATTERY LOCATED: ____________________', 'THIS BUILDING HAS THREE SOURCES OF POWER'], where: 'Service equipment — directory', ref: 'NEC 706.21, 705.10' }); }
    if (fence) { const hv = (E.dcMaxV || 0) > 1000;
      L.push(hv ? { at: 'fence', c: RED, t: 'DANGER — HIGH VOLTAGE — KEEP OUT', b: [], where: `Each gate and along the fence, ${fence.signs.length} signs (see PV-8)`, ref: 'NEC 110.34(C), OSHA 1910.303(h)(5)' }
                : { at: 'fence', c: '#ef6c00', t: 'WARNING — ELECTRIC SHOCK HAZARD', b: ['SOLAR ELECTRIC EQUIPMENT INSIDE', 'AUTHORIZED PERSONNEL ONLY — KEEP OUT'], where: `Each gate and along the fence, ${fence.signs.length} signs (see PV-8)`, ref: 'NEC 110.27(C), OSHA 1910.303(g)(2)' });
      L.push({ at: 'gate', c: RED, t: 'EMERGENCY CONTACT', b: [(D.F && D.F.contractor ? String(D.F.contractor).toUpperCase() : 'SYSTEM OWNER / OPERATOR') + (D.F && D.F.cphone ? '  ' + D.F.cphone : ': ____________________'), 'PV DISCONNECT LOCATED: ____________________'], where: 'Vehicle gate', ref: 'NEC 705.10' }); }
    L.forEach((l, i) => { l.no = i + 1; }); return L;
  };
  function sheetLabels(D, E, L, page, pages) {
    let s = heading(40, 44, 'WARNING LABELS AND PLACARDS' + (pages > 1 ? ` — ${page + 1} of ${pages}` : ''));
    const cw = (DW - 60) / 3, ch = 148; L.slice(page * 12, page * 12 + 12).forEach((l, i) => { const x = 40 + (i % 3) * (cw + 10), y = 74 + Math.floor(i / 3) * (ch + 56);
      s += `<rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="6" fill="${l.c}" stroke="#000"/>`; const fg = l.dark ? '#000' : '#fff';
      const tl = wrap(l.t, 30); tl.forEach((q, j) => { s += T(x + cw / 2, y + 34 + j * 22, q, { size: 18, bold: true, anchor: 'middle', fill: fg }); });
      l.b.forEach((q, j) => { s += T(x + cw / 2, y + 40 + tl.length * 22 + j * 17, q, { size: 12.5, bold: true, anchor: 'middle', fill: fg }); });
      s += `<circle cx="${x + 12}" cy="${y + ch + 13}" r="10" fill="#fff" stroke="#000"/>` + T(x + 12, y + ch + 17, String(l.no), { size: 10.5, bold: true, anchor: 'middle' }); wrap(`${l.where} — ${l.ref}`, 68).slice(0, 2).forEach((q, j) => { s += T(x + 28, y + ch + 17 + j * 13, q, { size: 10.5 }); }); });
    s += T(40, SH - 44, 'All labels: permanently fixed, not handwritten, and durable for the place they are used (NEC 110.21(B)). Colours as shown: the rapid-shutdown label has a yellow title, DC raceway markings are white on red. Numbers match the call-outs on PV-3' + (L.some(l => l.at === 'fence') ? ' and PV-8.' : '.'), { size: 10.5 });
    return sheet(D, E, page ? 'PV-6' + String.fromCharCode(64 + page) : 'PV-6', 'Labels and placards', s);
  }

  // PV-8 fence, gates and warning signs (ground arrays)
  function sheetFence(D, E, fence, LBL) {
    const AX = 40, AY = 66, AW = DW - 400, AH = SH - 150, all = fence.corners.slice(); let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity;
    all.forEach(q => { e0 = Math.min(e0, q[0]); e1 = Math.max(e1, q[0]); n0 = Math.min(n0, q[1]); n1 = Math.max(n1, q[1]); });
    const sc = Math.min(AW / (e1 - e0 + 8), AH / (n1 - n0 + 8)), ox = AX + (AW - (e1 - e0) * sc) / 2, oy = AY + (AH - (n1 - n0) * sc) / 2, X = e => ox + (e - e0) * sc, Y = n => oy + (n1 - n) * sc, pt = q => X(q[0]).toFixed(1) + ',' + Y(q[1]).toFixed(1), ft = m => f1(m / 0.3048, 0) + ' ft';
    let s = heading(40, 44, 'FENCE, GATE AND WARNING SIGNS');
    for (const p of D.panels) { if (!p.isGround) continue; s += `<polygon points="${PS.planCorners(D, p).map(c => pt(fence.xy(c.lat, c.lng))).join(' ')}" fill="#c6dbef" stroke="#000" stroke-width=".5"/>`; }
    // clear strip between the modules and the fence
    s += `<polygon points="${fence.corners.map(pt).join(' ')}" fill="none" stroke="#000" stroke-width="2.2" stroke-dasharray="16 5 2 5"/>`;
    fence.sides.forEach((sd, i) => { const m = [(sd.a[0] + sd.b[0]) / 2, (sd.a[1] + sd.b[1]) / 2], c = [(e0 + e1) / 2, (n0 + n1) / 2], d = Math.hypot(m[0] - c[0], m[1] - c[1]) || 1, o = [m[0] + (m[0] - c[0]) / d * 26 / sc, m[1] + (m[1] - c[1]) / d * 26 / sc];
      s += `<rect x="${X(o[0]) - 26}" y="${Y(o[1]) - 10}" width="52" height="17" rx="3" fill="#fff"/>` + T(X(o[0]), Y(o[1]) + 3, ft(sd.len), { size: 11, bold: true, anchor: 'middle' }); });
    const g = fence.gate; s += `<line x1="${X(g.a[0])}" y1="${Y(g.a[1])}" x2="${X(g.b[0])}" y2="${Y(g.b[1])}" stroke="#fff" stroke-width="5"/><line x1="${X(g.a[0])}" y1="${Y(g.a[1])}" x2="${X(g.b[0])}" y2="${Y(g.b[1])}" stroke="#1565c0" stroke-width="3"/><circle cx="${X(g.a[0])}" cy="${Y(g.a[1])}" r="4" fill="#1565c0"/><circle cx="${X(g.b[0])}" cy="${Y(g.b[1])}" r="4" fill="#1565c0"/>`;
    const sn = (LBL.find(l => l.at === 'fence') || {}).no, gn = (LBL.find(l => l.at === 'gate') || {}).no;
    fence.signs.forEach(q => { const x = X(q.at[0]), y = Y(q.at[1]), gt = q.kind === 'gate'; s += `<path d="M${x} ${y - 9} L${x + 9} ${y + 7} L${x - 9} ${y + 7} Z" fill="${gt ? '#1565c0' : '#ef6c00'}" stroke="#000" stroke-width=".8"/>` + T(x, y + 5, String(gt ? gn : sn), { size: 8, bold: true, anchor: 'middle', fill: '#fff' }); });
    const nice = [5, 10, 20, 50, 100, 200, 500].map(v => v * 0.3048).find(v => v * sc > 80) || 3.048;
    s += `<line x1="${AX}" y1="${SH - 46}" x2="${AX + nice * sc}" y2="${SH - 46}" stroke="#000" stroke-width="3"/>` + T(AX, SH - 53, `${Math.round(nice / 0.3048)} ft`, { size: 11, bold: true }) + T(AX + nice * sc + 12, SH - 42, 'Drawn to scale. Fence shown square to the module rows; set it out on site to suit the ground and the property line.', { size: 10 });
    s += north(AX + AW - 30, AY + 40, 'true north');
    const xr = AX + AW + 20, wr = DW - AW - 40; let y = AY; const nF = fence.signs.filter(q => q.kind === 'fence').length, hv = (E.dcMaxV || 0) > 1000;
    const t1 = table(xr, y, [{ t: 'Fence schedule', w: wr * 0.42 }, { t: '', w: wr * 0.58 }], [
      ['Fence', fence.type.name + ', line posts at 10 ft, terminal posts at corners and gate'], ['Length', `${f1(fence.perimFt, 0)} ft around, less the gate`], ['Clear of the modules', `${fence.clrFt} ft on every side` + (fence.clrFt >= 10 ? ' — also the 10 ft brush-free strip of IFC 1205.5.1' : ' — IFC 1205.5.1 asks for a 10 ft brush-free strip around the array')],
      ['Vehicle gate', `${f1(g.widthFt, 0)} ft double swing, lockable, on the side nearest the service equipment`], ['Signs on the fence', `${nF} of label ${sn}, no more than ${fence.spFt} ft apart, facing out, about 5 ft 6 in. above grade`], ['Signs on the gate', `label ${sn} and label ${gn}`],
      ['Bonding', `fence bonded to the grounding system at each corner, each side of the gate and at no more than 160 ft: ${fence.bonds} bonds; gate leaves bonded to their posts with flexible jumpers`]], { size: 10.5 }); s += t1.svg; y += t1.h + 14;
    const notes = [`Dash-dot line: fence. Blue: gate. Triangles: sign positions, numbered as on the label sheet PV-6.`,
      hv ? 'This array runs above 1000 V DC, so the enclosure rules for high voltage apply: a fence at least 7 ft high, locked entrances, and DANGER — HIGH VOLTAGE — KEEP OUT signs (NEC 110.31, 110.34(C); OSHA 1910.303(h)).' : 'This array runs at 1000 V or less. The fence keeps unqualified people away from live parts, and its entrances carry warning signs forbidding them to enter (NEC 110.27; OSHA 1910.303(g)(2)). A 7 ft fence is the height the high-voltage rule uses and is adopted here as the standard.',
      'Bonding follows the rule for fences around electrical yards (NEC 250.194), which the code points to for large PV plants over 1000 V; applied here as good practice. Sign spacing follows utility practice (a sign near each corner and at intervals of about 65 ft); the code itself asks only for conspicuous signs at each entrance and on each side.',
      'Check the fence height, setbacks and barbed wire against the local zoning ordinance before ordering.'];
    for (const l of notes) { const pp = para(xr, y + 8, l, Math.floor(wr / 5.6), { size: 10.5 }); s += pp.svg; y += pp.h + 8; }
    return sheet(D, E, 'PV-8', 'Fence, gate and warning signs', s);
  }

  // PV-7 materials
  function sheetBOM(D, E, bom) {
    let s = heading(40, 44, 'BILL OF MATERIALS'); const rows = bom.filter(i => !/Warranty/i.test(i.category)).map(i => [i.category, i.name, String(i.qty)]);
    const el = []; for (const c of E.circuits) { if (!c.cond) continue; const mult = c.kind === 'branch' ? E.inverter.branches : (c.kind === 'dc-string' ? E.groups.length : (c.kind === 'dc-comb' ? E.dc.boxes : (c.kind === 'inv-out' ? E.inverter.count : 1))); const nW = (c.ph3 ? 3 : 2) + (c.neutral ? 1 : 0);
      el.push(['Wire — circuit ' + c.tag, `${cuName(c.cond.sz)} Cu ${c.dc ? 'PV wire / THWN-2' : 'THWN-2'}`, `${Math.ceil(c.len * nW * c.cond.sets * mult * 1.1)} ft`]); el.push(['Ground — circuit ' + c.tag, `${cuName(c.egc)} Cu, green`, `${Math.ceil(c.len * mult * 1.1)} ft`]); el.push(['Raceway — circuit ' + c.tag, c.conduit, `${Math.ceil(c.len * Math.ceil(mult / 4) * 1.1)} ft`]); }
    if (E.dc) { el.push(['DC combiner', `Fused combiner box, ${E.dc.perBox} strings, ${Math.ceil((E.dcMaxV || 1000) / 500) * 500} V DC, load-break disconnect ${E.dc.boxOcpd} A, NEMA 4X`, String(E.dc.boxes)]); el.push(['DC combiner', `String fuses, ${E.dc.sFuse} A gPV, both poles`, String(E.dc.strings * 2)]); }
    if (E.combiner) el.push(['AC combiner', E.combiner.label, '1']);
    if (E.xfmr) el.push(['Transformer', `${E.xfmr.kva} kVA dry type, ${E.xfmr.priV} V to ${E.xfmr.secV} V, 3-phase, NEMA 3R`, '1']);
    if (D._fence) { const fc = D._fence, nS = fc.signs.filter(q => q.kind === 'fence').length; el.push(['Fence', fc.type.name, `${Math.ceil(fc.perimFt - fc.gate.widthFt)} ft`]); el.push(['Fence', `Vehicle gate, ${Math.round(fc.gate.widthFt)} ft double swing, lockable`, '1']); el.push(['Fence', 'Terminal posts (corners and gate) / line posts at 10 ft', `6 / ${Math.max(0, Math.ceil(fc.perimFt / 10) - 6)}`]); el.push(['Fence', 'Warning signs, 10 × 14 in. aluminium', String(nS + 1)]); el.push(['Fence', 'Emergency contact placard at the gate', '1']); el.push(['Fence', 'Bonding jumpers, #6 AWG bare copper with listed clamps, and two flexible gate jumpers', String(fc.bonds)]); }
    if (E.battery) el.push(['Battery storage', `${E.battery.spec.brand} ${E.battery.spec.model}, ${E.battery.spec.usableKwh} kWh, with the maker's system controller / gateway`, String(E.battery.count)]);
    el.push(['AC disconnect', `${E.interconnect.method === 'load' ? 'Non-fused' : 'Fused, service-rated, with ' + E.pvOcpd + ' A fuses'}, ${D.svc.three ? '3' : '2'}-pole, lockable, NEMA 3R`, '1']);
    if (E.interconnect.method === 'load') el.push(['PV breaker', `${E.pvOcpd} A ${D.svc.three ? '3' : '2'}-pole, listed for the main panel`, '1']);
    el.push(['Labels', 'Placard set per PV-6', '1 set']);
    const half = Math.ceil(rows.length / 1), w = (DW - 40) / 2;
    const t1 = table(40, 64, [{ t: 'Category', w: w * 0.28 }, { t: 'Item (from the design)', w: w * 0.58 }, { t: 'Qty', w: w * 0.14, a: 'r' }], rows.slice(0, half), { size: 10.5 }); s += t1.svg;
    const t2 = table(40 + w + 20, 64, [{ t: 'Electrical balance of system (lengths include 10 % spare)', w: w * 0.32 }, { t: 'Item (from PV-3 / PV-4)', w: w * 0.5 }, { t: 'Qty', w: w * 0.18, a: 'r' }], el, { size: 10.5 }); s += t2.svg;
    s += T(40, SH - 44, 'Wire and raceway quantities follow the typed run lengths. Fittings, straps, connectors and small hardware are not itemised.', { size: 10.5 });
    return sheet(D, E, 'PV-7', 'Bill of materials', s);
  }

  // PV-3A three-line diagram: every conductor drawn separately
  function sheetThreeLine(D, E) {
    let s = heading(40, 44, 'THREE-LINE DIAGRAM'); const three = D.svc.three, load = E.interconnect.method === 'load', micro = E.topology === 'micro';
    const hots = three ? ['L1', 'L2', 'L3'] : ['L1', 'L2'], lines = hots.concat(['N', 'G']), y0 = 250, dy = 46, yOf = i => y0 + i * dy;
    const col = { L1: '#000', L2: '#c62828', L3: '#1d4ed8', N: '#6b7280', G: '#0a7d32' };
    const stages = [];
    stages.push({ t: micro ? 'MICROINVERTER BRANCH CIRCUITS' : (E.inverter.count > 1 ? `INVERTERS (${E.inverter.count})` : 'INVERTER'), sub: micro ? `${E.inverter.branches} branch circuit${E.inverter.branches > 1 ? 's' : ''}, up to ${E.inverter.perBranch} ${E.inverter.model} each` : `${E.inverter.model}, ${f1(E.inverter.Iu, 1)} A each`, dev: 'src', w: 190 });
    if (E.combiner) stages.push({ t: 'AC COMBINER PANEL', sub: `${E.combiner.bus} A bus · (${E.combiner.breakers}) ${E.combiner.each} A breakers`, dev: 'brk', a: E.combiner.each, w: 170 });
    if (E.xfmr) stages.push({ t: 'TRANSFORMER', sub: `${E.xfmr.kva} kVA · ${E.xfmr.priV} V to ${E.xfmr.secV} V`, dev: 'xf', w: 150 });
    stages.push({ t: 'AC DISCONNECT', sub: load ? 'non-fused, lockable' : `fused ${E.pvOcpd} A, service-rated`, dev: load ? 'sw' : 'swf', a: E.pvOcpd, w: 170 });
    stages.push({ t: load ? 'MAIN SERVICE PANEL' : 'SUPPLY-SIDE CONNECTION', sub: load ? `${E.bus} A bus, ${E.mainA} A main · ${E.pvOcpd} A back-fed breaker` : `at the ${D.svc.main} A service, ahead of the main breaker`, dev: load ? 'brk' : 'tap', a: E.pvOcpd, w: 190 });
    stages.push({ t: 'UTILITY METER', sub: D.project.utility || 'net meter', dev: 'meter', w: 130 });
    const totalW = stages.reduce((a, q) => a + q.w, 0), gap = Math.min(120, (DW - 60 - totalW) / (stages.length - 1)); let x = 40 + (DW - 40 - totalW - gap * (stages.length - 1)) / 2;
    const circ = E.circuits.filter(c => c.cond && !c.dc); let prev = null;
    stages.forEach((st, si) => { const top = y0 - 44, h = dy * (lines.length - 1) + 88;
      if (prev != null) { lines.forEach((ln, i) => { if (st.dev === 'meter' && ln === 'G') return; if (ln === 'N' && E.xfmr && stages.findIndex(q => q.dev === 'xf') >= si) return; s += `<line x1="${prev}" y1="${yOf(i)}" x2="${x}" y2="${yOf(i)}" stroke="${col[ln]}" stroke-width="${ln === 'G' ? 1.4 : 2}" ${ln === 'G' ? 'stroke-dasharray="7 4"' : ''}/>`; });
        const c = circ[Math.min(si - 1, circ.length - 1)]; if (c && st.dev !== 'meter') { const by = (gap < 96 ? y0 + dy * (lines.length - 1) + 58 : yOf(lines.length - 1) + 30); s += T((prev + x) / 2, by, `circuit ${c.tag}`, { size: 10, bold: true, anchor: 'middle' }) + T((prev + x) / 2, by + 13, cuName(c.cond.sz), { size: 9.5, anchor: 'middle' }) + T((prev + x) / 2, by + 25, cuName(c.egc) + ' ground', { size: 9.5, anchor: 'middle' }); } }
      s += `<rect x="${x}" y="${top}" width="${st.w}" height="${h}" fill="#fff" stroke="#000" stroke-width="1.5"/>` + T(x + st.w / 2, top - 22, st.t, { size: 11.5, bold: true, anchor: 'middle' }) + T(x + st.w / 2, top - 8, st.sub, { size: 9.5, anchor: 'middle' });
      const cx = x + st.w / 2;
      lines.forEach((ln, i) => { const yy = yOf(i), hot = i < hots.length;
        if (st.dev === 'meter' && ln === 'G') return;
        if (ln === 'N' && E.xfmr && si < stages.findIndex(q => q.dev === 'xf')) return;
        s += T(x + 8, yy - 6, ln, { size: 9.5, bold: true, fill: col[ln] });
        if (hot && (st.dev === 'brk')) s += `<line x1="${x}" y1="${yy}" x2="${cx - 14}" y2="${yy}" stroke="${col[ln]}" stroke-width="2"/><path d="M${cx - 14} ${yy} q14 -16 28 0" fill="none" stroke="${col[ln]}" stroke-width="2"/><line x1="${cx + 14}" y1="${yy}" x2="${x + st.w}" y2="${yy}" stroke="${col[ln]}" stroke-width="2"/>` + (i === 0 ? T(cx, yy - 16, st.a + ' A', { size: 9.5, anchor: 'middle' }) : '');
        else if (hot && (st.dev === 'sw' || st.dev === 'swf')) s += `<line x1="${x}" y1="${yy}" x2="${cx - 30}" y2="${yy}" stroke="${col[ln]}" stroke-width="2"/><line x1="${cx - 30}" y1="${yy}" x2="${cx - 8}" y2="${yy - 13}" stroke="${col[ln]}" stroke-width="2"/><circle cx="${cx - 30}" cy="${yy}" r="2.4" fill="${col[ln]}"/><circle cx="${cx - 4}" cy="${yy}" r="2.4" fill="${col[ln]}"/>` + (st.dev === 'swf' ? `<line x1="${cx - 4}" y1="${yy}" x2="${cx + 12}" y2="${yy}" stroke="${col[ln]}" stroke-width="2"/><rect x="${cx + 12}" y="${yy - 5}" width="24" height="10" fill="#fff" stroke="${col[ln]}" stroke-width="1.4"/><line x1="${cx + 36}" y1="${yy}" x2="${x + st.w}" y2="${yy}" stroke="${col[ln]}" stroke-width="2"/>` : `<line x1="${cx - 4}" y1="${yy}" x2="${x + st.w}" y2="${yy}" stroke="${col[ln]}" stroke-width="2"/>`) + (i === 0 && st.dev === 'swf' ? T(cx + 24, yy - 12, st.a + ' A', { size: 9.5, anchor: 'middle' }) : '');
        else if (st.dev === 'meter') s += `<line x1="${x}" y1="${yy}" x2="${x + st.w}" y2="${yy}" stroke="${col[ln]}" stroke-width="2"/>`;
        else if (hot && st.dev === 'xf') s += `<line x1="${x}" y1="${yy}" x2="${cx - 22}" y2="${yy}" stroke="${col[ln]}" stroke-width="2"/><circle cx="${cx - 11}" cy="${yy}" r="11" fill="none" stroke="${col[ln]}" stroke-width="1.6"/><circle cx="${cx + 11}" cy="${yy}" r="11" fill="none" stroke="${col[ln]}" stroke-width="1.6"/><line x1="${cx + 22}" y1="${yy}" x2="${x + st.w}" y2="${yy}" stroke="${col[ln]}" stroke-width="2"/>`;
        else if (ln === 'N' && st.dev === 'xf') s += `<line x1="${cx}" y1="${yy}" x2="${x + st.w}" y2="${yy}" stroke="${col[ln]}" stroke-width="2"/><circle cx="${cx}" cy="${yy}" r="3" fill="${col[ln]}"/><line x1="${cx}" y1="${yy}" x2="${cx}" y2="${yOf(lines.length - 1)}" stroke="#0a7d32" stroke-width="1.4"/>` + T(cx + 6, yy + 22, 'new neutral, bonded', { size: 8.5 });
        else if (st.dev === 'src') s += `<line x1="${cx}" y1="${yy}" x2="${x + st.w}" y2="${yy}" stroke="${col[ln]}" stroke-width="${ln === 'G' ? 1.4 : 2}" ${ln === 'G' ? 'stroke-dasharray="7 4"' : ''}/><circle cx="${cx}" cy="${yy}" r="3" fill="${col[ln]}"/>`;
        else s += `<line x1="${x}" y1="${yy}" x2="${x + st.w}" y2="${yy}" stroke="${col[ln]}" stroke-width="${ln === 'G' ? 1.4 : 2}" ${ln === 'G' ? 'stroke-dasharray="7 4"' : ''}/>` + (ln === 'G' ? `<circle cx="${cx}" cy="${yy}" r="3" fill="${col[ln]}"/>` : (st.dev === 'tap' && hot ? `<circle cx="${cx}" cy="${yy}" r="4" fill="${col[ln]}"/>` : ''));
      });
      if (st.dev === 'meter') s += `<circle cx="${cx}" cy="${yOf((hots.length - 1) / 2)}" r="24" fill="#fff" stroke="#000" stroke-width="1.5"/>` + T(cx, yOf((hots.length - 1) / 2) + 5, 'kWh', { size: 12, bold: true, anchor: 'middle' });
      if (st.dev === 'src') s += T(cx - 60, yOf(1), micro ? 'from roof' : 'DC in', { size: 9.5 });
      if (/MAIN SERVICE|SUPPLY-SIDE/.test(st.t)) { const gy = yOf(lines.length - 1); s += `<line x1="${cx + 30}" y1="${yOf(hots.length)}" x2="${cx + 30}" y2="${gy}" stroke="#0a7d32" stroke-width="1.4"/><circle cx="${cx + 30}" cy="${yOf(hots.length)}" r="3" fill="#0a7d32"/>` + T(cx + 36, (yOf(hots.length) + gy) / 2 + 3, 'main bonding jumper', { size: 8.5 }) + `<line x1="${cx}" y1="${gy}" x2="${cx}" y2="${gy + 46}" stroke="#0a7d32" stroke-width="1.4"/><line x1="${cx - 12}" y1="${gy + 46}" x2="${cx + 12}" y2="${gy + 46}" stroke="#0a7d32"/><line x1="${cx - 7}" y1="${gy + 51}" x2="${cx + 7}" y2="${gy + 51}" stroke="#0a7d32"/><line x1="${cx - 3}" y1="${gy + 56}" x2="${cx + 3}" y2="${gy + 56}" stroke="#0a7d32"/>` + T(cx, gy + 72, 'grounding electrode (existing)', { size: 9, anchor: 'middle' }); }
      prev = x + st.w; x += st.w + gap; });
    let y = yOf(lines.length - 1) + 130;
    const t = table(40, y, [{ t: 'Conductor', w: 120 }, { t: 'Colour (typical)', w: 220 }, { t: 'Notes', w: DW - 360 }], [
      ['L1' + (three ? ', L2, L3' : ', L2'), three ? 'black, red, blue (208 V) or brown, orange, yellow (480 V)' : 'black, red', 'Ungrounded conductors. Every pole opens together at breakers and at the disconnect.'],
      ['N', 'white or grey', 'Grounded conductor. Not switched. Bonded to ground only at the service equipment.'],
      ['G', 'green or bare', 'Equipment grounding conductor, with every circuit; bonds every enclosure, the racking and module frames.']], { size: 10.5 }); s += t.svg; y += t.h + 16;
    s += T(40, y, 'Conductor and breaker sizes for each circuit are on PV-3 and PV-4. Module-side wiring (factory leads' + (micro ? ' to microinverters' : ' and DC strings') + ') is shown on PV-3.' + (E.battery ? ' Battery storage connects ' + (E.battery.dc ? 'to the inverter battery input (DC)' : 'at the AC combiner panel through a ' + E.battery.ocpd + ' A 2-pole breaker (L1, L2, N, G)') + '; see PV-3.' : ''), { size: 10.5 });
    return sheet(D, E, 'PV-3A', 'Three-line diagram', s);
  }

  // PV-5A roof attachment detail (sloped roofs)
  function sheetAttach(D, E, bom) {
    const F = D.F; let s = heading(40, 44, 'ROOF ATTACHMENT DETAIL'); const ox = 70, oy = 380;
    const att = bom.find(i => /Attachment/i.test(i.category)), rail = bom.find(i => /Racking · Rail/.test(i.category));
    let g = `<defs><pattern id="wd" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(20)"><line x1="0" y1="5" x2="10" y2="5" stroke="#9a7b4f" stroke-width="1"/></pattern></defs>`;
    g += `<rect x="0" y="0" width="640" height="80" fill="url(#wd)" stroke="#000" stroke-width="1.3"/>`;                          // rafter
    g += `<rect x="0" y="-16" width="640" height="16" fill="#e7dcc6" stroke="#000"/>`;                                           // deck
    g += `<rect x="0" y="-24" width="640" height="8" fill="#6b7280" stroke="#000" stroke-width=".8"/>`;                          // roof covering
    g += `<rect x="230" y="-29" width="180" height="5" fill="#cbd5e1" stroke="#000" stroke-width=".8"/>`;                        // flashing
    g += `<rect x="296" y="-44" width="48" height="15" fill="#94a3b8" stroke="#000"/><rect x="300" y="-92" width="12" height="48" fill="#94a3b8" stroke="#000"/>`;   // L-foot
    g += `<line x1="330" y1="-48" x2="330" y2="56" stroke="#000" stroke-width="3.2"/><rect x="323" y="-53" width="14" height="6" fill="#000"/>`;                    // lag screw
    g += `<rect x="250" y="-126" width="170" height="34" fill="#dbe4ee" stroke="#000" stroke-width="1.2"/>`;                    // rail
    g += `<rect x="20" y="-150" width="330" height="24" fill="#eef3fb" stroke="#000" stroke-width="1.2"/><rect x="362" y="-150" width="258" height="24" fill="#eef3fb" stroke="#000" stroke-width="1.2"/><rect x="346" y="-158" width="20" height="32" fill="#475569" stroke="#000"/>`;   // modules + mid clamp
    g += `<line x1="352" y1="0" x2="352" y2="56" stroke="#000" stroke-width=".7"/><line x1="346" y1="0" x2="358" y2="0" stroke="#000"/><line x1="346" y1="56" x2="358" y2="56" stroke="#000"/>`;
    s += `<g transform="translate(${ox} ${oy})">${g}</g>`;
    const calls = [[560, -138, `PV module — ${D.mod.brand} ${D.mod.model}`], [356, -152, 'Mid clamp, bonds module frames (UL 2703)'], [410, -110, rail ? rail.name : 'Mounting rail'], [308, -70, 'L-foot, stainless hardware'],
      [400, -27, att ? att.name : 'Flashed roof attachment'], [620, -20, `Roof covering: ${F.roofing || 'to be confirmed'}`], [620, -8, `Roof deck: ${F.sheathing || 'to be confirmed'}`],
      [333, 30, '5/16 in. stainless lag screw into the framing member, pilot hole sealed'], [354, 44, '2-1/2 in. minimum thread embedment'], [600, 50, F.frame ? `Framing: ${F.frame} at ${F.fspacing} in. on centre` : 'Framing: size and spacing to be measured on site']];
    const lx = ox + 690; calls.forEach((c, i) => { const px = ox + c[0], py = oy + c[1], ly = oy - 190 + i * 32; s += `<polyline points="${px},${py} ${lx - 26},${ly} ${lx - 6},${ly}" fill="none" stroke="#000" stroke-width=".8"/><circle cx="${px}" cy="${py}" r="2.4"/>` + T(lx, ly + 4, c[2], { size: 11 }); });
    const wLb = (D.mod.weight_kg || 22) * 2.20462, aFt2 = ((D.mod.length_mm || 1762) / 304.8) * ((D.mod.width_mm || 1134) / 304.8), pitched = D.panels.filter(p => !p.flatRack).length, W = DW - 20;
    const t = table(40, 560, [{ t: 'Attachment schedule', w: 300 }, { t: 'Value', w: W / 2 - 300 }, { t: 'Attachment schedule', w: 260 }, { t: 'Value', w: W / 2 - 260 }], [
      ['Roof framing', F.frame ? `${F.frame} at ${F.fspacing} in. on centre` : 'to be measured on site', 'Rail', rail ? rail.name : 'per racking maker'],
      ['Roof deck / covering', `${F.sheathing || '—'} / ${F.roofing || '—'}`, 'Fastener', '5/16 in. × 4 in. stainless lag screw, one per attachment, 2-1/2 in. minimum thread embedment'],
      ['Attachment', att ? `${att.name} — ${att.qty} total` : 'flashed attachment', 'Module weight', `${f1(wLb, 1)} lb each; ${f1(wLb / aFt2 + 0.5, 2)} psf with racking`],
      ['Attachment spacing along the rail', `${F.attspace || 48} in. maximum, into framing members, staggered between rails`, 'Dead load per attachment', att && att.qty ? `${f1(pitched * (wLb + 0.5 * aFt2) / att.qty, 0)} lb` : '—'],
      ['Array height above roof', '10 in. or less, parallel to the roof', 'Flashing / sealing', 'Flashing lapped under the upslope course; penetration sealed with roofing sealant']], { size: 10.5 }); s += t.svg;
    s += T(40, SH - 60, 'Section through one attachment, looking across the slope. Not to scale. Attachment spacing and fastener size are confirmed against the racking maker\'s span tables for the wind and snow loads on PV-5.', { size: 10.5 });
    if (D.panels.some(p => p.flatRack)) s += T(40, SH - 44, 'Ballasted flat-roof racks: ballast layout and slip-sheet detail per the racking maker\'s project drawings.', { size: 10.5 });
    return sheet(D, E, 'PV-5A', 'Roof attachment detail', s);
  }

  // DS sheets: equipment data sheets, first pages rendered from the PDFs on the site
  PS.datasheetList = function (D, E) {
    const S = D.S, out = [], add = (label, url) => { if (url && !out.some(o => o.url === url)) out.push({ label, url }); };
    add(`Module — ${D.mod.brand} ${D.mod.model}`, D.mod.datasheet);
    if (E.topology === 'micro') { const r = ((INVERTER_DB[S.inverterBrand] || {}).micro || []).find(m => m.model === E.inverter.model); add(`Microinverter — ${E.inverter.model}`, r && r.datasheet); }
    else if (E.topology === 'string') { const r = ((INVERTER_DB[S.inverterBrand] || {}).stringInverter || []).find(m => m.model === E.inverter.model); add(`Inverter — ${E.inverter.model}`, r && r.datasheet);
      if (E.inverter.optimizer) { const o = (INVERTER_DB.solaredge.optimizer || []).find(m => m.model === E.inverter.optimizer); add(`Optimizer — ${E.inverter.optimizer}`, o && o.datasheet); } }
    else { const r = (INVERTER_DB.central || []).find(m => m.model === E.inverter.model); add(`Inverter — ${E.inverter.model}`, r && r.datasheet); }
    if (E.battery) add(`Battery — ${E.battery.spec.brand} ${E.battery.spec.model}`, E.battery.spec.datasheet);
    return out;
  };
  PS.datasheets = async function (D, E) {
    const list = PS.datasheetList(D, E), pages = [];
    if (!list.length || typeof ensurePdfJs !== 'function') return { list, pages };
    try {
      const lib = await Promise.race([ensurePdfJs(), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 15000))]);
      for (const it of list) { try {
        const pdf = await lib.getDocument({ url: it.url }).promise, n = Math.min(pdf.numPages, 2);
        for (let i = 1; i <= n; i++) { const pg = await pdf.getPage(i), v0 = pg.getViewport({ scale: 1 }), sc = Math.min(1500 / v0.height, 1500 / v0.width, 2.2), vp = pg.getViewport({ scale: sc }), cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
          const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); await pg.render({ canvasContext: cx, viewport: vp }).promise;
          pages.push({ label: it.label, page: i, of: pdf.numPages, w: cv.width, h: cv.height, data: cv.toDataURL('image/jpeg', 0.82), url: it.url }); }
      } catch (e) { it.error = String(e && e.message || e); } }
    } catch (e) { list.forEach(it => { it.error = String(e && e.message || e); }); }
    return { list, pages };
  };
  function sheetData(D, E, pg, num) {
    const maxW = DW - 40, maxH = SH - 110, k = Math.min(maxW / pg.w, maxH / pg.h), w = pg.w * k, h = pg.h * k;
    const s = heading(40, 44, `EQUIPMENT DATA SHEET — ${pg.label}`) + `<image href="${pg.data}" xlink:href="${pg.data}" x="${40 + (maxW - w) / 2}" y="62" width="${w}" height="${h}"/>` + T(40, SH - 30, `Maker's data sheet, page ${pg.page} of ${pg.of}. Full document: solarmason.com${pg.url}`, { size: 10 });
    return sheet(D, E, num, 'Equipment data sheet', s);
  }

  // Article numbers by code edition (text on the sheets is written to the 2020 numbering)
  function necEdition(svg, ed) {
    const swap = ed === '2017' ? [['705.12(B)(3)(2)', '705.12(B)(2)(3)(b)'], ['NEC 705.11', 'NEC 705.12(A)'], ['(NEC 705.11)', '(NEC 705.12(A))'], ['690.31(D)(2)', '690.31(G)(3)'], ['690.56(C)(2)', '690.56(C)(3)'], ['NEC 705.12(C)', 'NEC 705.12(B)(3)']]
      : ed === '2023' ? [['690.56(C)(2)', '690.12(D)(2)'], ['NEC 690.56(C)', 'NEC 690.12(D)'], ['NEC 690.53', 'NEC 690.7(D)']] : [];
    for (const [a, b] of swap) svg = svg.split(a).join(b);
    return svg;
  }

  // ═══════════ BUILD + OPEN ═══════════
  PS.build = async function () {
    const D = PS.collect();
    if (!D.n) throw new Error('There are no panels in the design yet. Place panels and press Calculate first.');
    const [T0, site] = await Promise.all([PS.designTemps(D.project.lat, D.project.lng), PS.site(D)]);
    if (D.F && D.F.owner) D.project.name = D.F.owner;
    const E = PS.electrical(D, T0), bom = (typeof computeBOM === 'function' ? computeBOM() : []) || [], ST = PS.structural(D, bom), fence = PS.fence(D), LBL = PS.labels(D, E, fence), lp = Math.max(1, Math.ceil(LBL.length / 12)), lpIdx = Array.from({ length: lp }, (_, i) => i); D._fence = fence;
    const [aerial, vic, ds] = await Promise.all([PS.aerial(D, site), PS.staticMap(`center=${site.center.lat.toFixed(5)},${site.center.lng.toFixed(5)}&zoom=14&size=480x300&scale=2&maptype=roadmap&markers=color:red%7C${site.center.lat.toFixed(5)},${site.center.lng.toFixed(5)}`).catch(() => null), PS.datasheets(D, E)]);
    site.aerial = aerial; site.vicinity = vic;
    const sloped = !D.ground && D.panels.some(p => !p.flatRack);
    const index = [['PV-0', 'Cover sheet'], ['PV-1', 'Site plan'], ['PV-2', D.ground ? 'Ground array layout and circuit map' : 'Roof array layout, fire setbacks and circuit map'], ['PV-3', 'Single-line diagram'], ['PV-3A', 'Three-line diagram'], ['PV-4', 'Electrical calculations'], ['PV-4A', 'Fault current and grounding'], ['PV-5', 'Structural summary']]
      .concat(sloped ? [['PV-5A', 'Roof attachment detail']] : []).concat(lpIdx.map(i => [i ? 'PV-6' + String.fromCharCode(64 + i) : 'PV-6', 'Labels and placards' + (lp > 1 ? ` (${i + 1} of ${lp})` : '')])).concat([['PV-7', 'Bill of materials']]).concat(fence ? [['PV-8', 'Fence, gate and warning signs']] : []).concat([['UT-1', 'Utility interconnection worksheet']]).concat(ds.pages.map((pg, i) => ['DS-' + (i + 1), pg.label + (pg.of > 1 ? ` (page ${pg.page})` : '')]));
    let sheets = [sheetCover(D, E, T0, site, index), sheetSite(D, E, site), sheetLayout(D, E, site), sheetSLD(D, E, LBL), sheetThreeLine(D, E), sheetCalcs(D, E, T0), sheetFault(D, E), sheetStructural(D, E, ST)]
      .concat(sloped ? [sheetAttach(D, E, bom)] : []).concat(lpIdx.map(i => sheetLabels(D, E, LBL, i, lp))).concat([sheetBOM(D, E, bom)]).concat(fence ? [sheetFence(D, E, fence, LBL)] : []).concat([sheetUtility(D, E, T0, site)]).concat(ds.pages.map((pg, i) => sheetData(D, E, pg, 'DS-' + (i + 1))));
    sheets = sheets.map(sv => necEdition(sv, D.F.nec || '2020'));
    // what is still blank, so the page can say so
    const missing = [];
    if (!D.F.contractor) missing.push('contractor name'); if (!D.F.license) missing.push('contractor license'); if (!D.F.parcel) missing.push('parcel number'); if (!D.F.ahj) missing.push('building department');
    if (sloped && !D.F.frame) missing.push('roof framing'); if (!D.F.loadsrc) missing.push('wind and snow design loads (confirm for this address)'); if (!D.parcel) missing.push('property line');
    for (const [k, n] of [['meter', 'utility meter'], ['panel', 'main panel'], ['disc', 'AC disconnect'], ['inv', 'inverter / combiner']]) if (!D.equip[k]) missing.push(n + ' position');
    const noSheet = ds.list.filter(it => it.error || !ds.pages.some(pg => pg.url === it.url)).map(it => it.label);
    return { D, E, T0, site, ST, bom, sheets, index, missing, noSheet, ds };
  };
  PS.html = function (r) {
    const title = 'Plan set — ' + (r.D.project.address || r.D.project.name), util = id => /^(PV-0|PV-1|PV-3|PV-4A|UT-1|DS-)/.test(id) && id !== 'PV-3A';
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>@page{size:17in 11in;margin:0}body{margin:0;background:#5b6470;font-family:Helvetica,Arial,sans-serif}.bar{position:sticky;top:0;z-index:5;background:#101820;color:#fff;padding:10px 16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}.bar b{margin-right:auto;font-size:14px}.bar button{font:inherit;font-size:13px;padding:7px 14px;border-radius:6px;border:1px solid #fff;background:#fff;color:#101820;cursor:pointer}.bar span{font-size:12px;opacity:.85}.pg{margin:18px auto;width:min(96vw,1632px);background:#fff;box-shadow:0 4px 18px rgba(0,0,0,.35)}.pg svg{display:block;width:100%;height:auto}
@media print{.bar{display:none}body{background:#fff}.pg{margin:0;width:17in;height:11in;box-shadow:none;page-break-after:always;break-after:page}.pg svg{width:17in;height:11in}body.utilonly .pg:not(.u){display:none}}</style></head><body>
<div class="bar"><b>${esc(title)}</b><span>${r.sheets.length} sheets · 11 × 17 in landscape</span><button id="bp">Print / save as PDF</button><button id="bu">Print utility package</button><button id="bs">Download sheets as SVG</button></div>
${r.sheets.map((s, i) => `<div class="pg${util(r.index[i][0]) ? ' u' : ''}">${s}</div>`).join('\n')}
</body></html>`;
  };
  PS.open = async function (win) {
    const r = await PS.build();
    const w = win || window.open('', '_blank'); if (!w) throw new Error('The browser blocked the new window. Allow pop-ups for this site and try again.');
    w.document.open(); w.document.write(PS.html(r)); w.document.close();
    const d = w.document, bp = d.getElementById('bp'), bs = d.getElementById('bs'), bu = d.getElementById('bu');
    if (bp) {
      bp.onclick = () => { d.body.classList.remove('utilonly'); w.print(); };
      bu.onclick = () => { d.body.classList.add('utilonly'); w.print(); setTimeout(() => d.body.classList.remove('utilonly'), 1500); };      // cover, site plan, single-line diagram, data sheets
      bs.onclick = () => { d.querySelectorAll('.pg svg').forEach((sv, i) => setTimeout(() => { const blob = new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(sv)], { type: 'image/svg+xml' }), a = d.createElement('a'); a.href = URL.createObjectURL(blob); a.download = (sv.getAttribute('data-sheet') || 'sheet-' + i) + '.svg'; d.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }, i * 350)); };
    }
    PS.last = r; return r;
  };
  window.SMPlanSet = PS;
})();
