/* Solar Mason side of the SEMS ⇄ Solar Mason hand-off.
   ONE schema: handoff/sems-solarmason.schema.json, owned by SEMS. The copy in this folder is made by
   handoff/sync-from-sems.sh and is never edited here. This file reads and writes packages of that schema:

     validate(pkg)                    check any package against the schema
     readStructural(pkg)              check a package written by SEMS and return what the electrical design starts from
     summarize(planSet)               reduce a finished plan set (the object PS.build() returns) to plain numbers
     buildExport(summary, base, o)    write a package with the electrical design; base is the SEMS package it started from, or null
   Pure functions: nothing here touches the page, the map or the network, so the same code runs in the browser and in Node.
   Every package is checked on the way in and on the way out. A package that does not match is refused with the reasons. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./sems-schema.js'), require('./sems-handoff-schema.js'));
  else root.SMHandoff = factory(root.SEMSSchema, root.SEMSHandoffSchema);
})(typeof self !== 'undefined' ? self : this, function (SCH, SCHEMA) {
  'use strict';
  // The shared `origin` shape (docs/UNIFIED-BACKEND.md 6a). Not recorded is never US-made.
  const originOf = q => (q && typeof q === 'object' && (q.usMade === true || q.usMade === false) && typeof q.basis === 'string' && q.basis) ? { country: /^[A-Z]{2}$/.test(q.country || '') ? q.country : null, usMade: q.usMade, basis: q.basis } : { country: null, usMade: null, basis: 'not recorded' };
  const FORMAT = 'sems-solarmason-handoff', SCHEMA_VERSION = '2.3.0', TOOL = 'Solar Mason Design Studio', IN = 0.0254;
  const NOTICE = 'Electrical design by the Solar Mason Design Studio. PRELIMINARY: the code values it uses have not been verified by an engineer against the adopted National Electrical Code. Human engineer review required.';
  const CARRIED = 'Structural design by the SEMS Array Configurator, carried unchanged.';
  SCH.compile(SCHEMA);
  /* Unified entity IDs (docs/UNIFIED-BACKEND.md, owned by SEMS): a type prefix, an underscore, a 26-character lower-case ULID.
     The prefix list and the generator are the same as ID_PREFIXES and newId in the SEMS repository's site/js/sems-handoff.js;
     tests/handoff.test.js fails if the two lists differ. Add a prefix in SEMS first, then here. */
  // The approved-list entry of an inverter model: its unified ID (the family's inv_ ID, the same in SEMS) and the list model
  // numbers it stands for. Empty when the list is not loaded or the model is not on it: an ID is never made up here.
  const approvedInverter = model => { const A = (typeof SMApproved === 'object' && SMApproved) || (typeof window !== 'undefined' && window.SMApproved) || null, a = A && A.find(model); return a ? { id: a.id, listModels: a.models.map(m => m.model), approvedList: { document: A.source.document, updated: A.source.updated } } : {}; };
  const ID_PREFIXES = { project: 'prj', site: 'site', array: 'arr', row: 'row', section: 'sec', post: 'post', module: 'mod', inverter: 'inv', racking: 'rack', load: 'load', conductor: 'cond', package: 'pkg', calculation: 'calc', codeReference: 'ref',
    part: 'part', bom: 'bom', bomLine: 'boml', vendor: 'vnd', purchaseOrder: 'po', permit: 'prm', inspection: 'insp', priceSchedule: 'prc' };
  const B32 = '0123456789abcdefghjkmnpqrstvwxyz', ID_RE = /^[a-z]{2,8}_[0-9a-hjkmnp-tv-z]{26}$/;
  function newId(entity, now, rnd) {
    const pre = ID_PREFIXES[entity]; if (!pre) throw new Error('No ID prefix is reserved for "' + entity + '". Add it in the SEMS repository (ID_PREFIXES and docs/UNIFIED-BACKEND.md) first.');
    let ms = now == null ? Date.now() : +now, time = ''; for (let i = 0; i < 10; i++) { time = B32[ms % 32] + time; ms = Math.floor(ms / 32); }
    const bytes = new Uint8Array(16); if (rnd) for (let i = 0; i < 16; i++) bytes[i] = Math.floor(rnd() * 256); else if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes); else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    let tail = ''; for (let i = 0; i < 16; i++) tail += B32[bytes[i] % 32];
    return pre + '_' + time + tail;
  }
  const isId = (v, entity) => typeof v === 'string' && ID_RE.test(v) && (!entity || v.indexOf(ID_PREFIXES[entity] + '_') === 0);
  const num = v => typeof v === 'number' && isFinite(v), r = (v, p) => num(v) ? +v.toFixed(p == null ? 2 : p) : null, str = (v, n) => typeof v === 'string' ? v.slice(0, n || 300) : '';
  const clone = o => o == null ? null : JSON.parse(JSON.stringify(o));
  const fail = (errors) => ({ ok: false, errors: errors.map(e => typeof e === 'string' ? { path: '/', message: e } : e) });

  function validate(pkg) {
    if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) return fail(['This is not a hand-off package.']);
    if (pkg.format !== FORMAT) return fail(['This is not a SEMS and Solar Mason hand-off package (format is ' + JSON.stringify(pkg.format) + ').']);
    if (typeof pkg.schemaVersion !== 'string' || !/^2\.\d+\.\d+$/.test(pkg.schemaVersion)) return fail(['This package is schema version ' + JSON.stringify(pkg.schemaVersion) + '; this tool reads version 2.']);
    return SCH.validate(SCHEMA, pkg);
  }

  /* What the electrical design starts from. Positions are metres east and north of the centre of the array,
     front row to the south, rows running west to east (the schema's x and y). */
  function readStructural(pkg) {
    const v = validate(pkg); if (!v.ok) return v;
    if (!pkg.geometry || !pkg.module) return fail(['This package has no structural layout yet (it was written electrical-first). There is nothing to start the electrical design from.']);
    const g = pkg.geometry, m = pkg.module, sc = pkg.structuralCalcs, warn = [];
    const W = num(g.widthIn) ? g.widthIn : Math.max(0, ...g.rows.map(q => Math.max(0, ...(q.sections || []).map(s => (s.xIn || 0) + (s.widthIn || 0))))), Dp = num(g.depthIn) ? g.depthIn : Math.max(0, ...g.rows.map(q => (q.yIn || 0) + (q.depthIn || 0)));
    const rows = g.rows.map((row, i) => ({ index: num(row.index) ? row.index : i, modules: row.modules != null ? row.modules : (row.sections || []).reduce((t, s) => t + (s.modules || 0), 0),
      sections: (row.sections || []).map(s => { const type = /10/.test(s.series) ? 'AVANS_10' : /8/.test(s.series) ? 'AVANS_8' : null; if (!type) warn.push('Section series "' + s.series + '" is not one this tool can place.');
        const cx = num(s.moduleXIn) && num(s.moduleWidthIn) ? s.moduleXIn + s.moduleWidthIn / 2 : (s.xIn || 0) + (s.widthIn || 0) / 2, cy = (row.yIn || 0) + (row.depthIn || 0) / 2;
        return { type, series: s.series, modules: s.modules != null ? s.modules : null, eastM: r((cx - W / 2) * IN, 3), northM: r((cy - Dp / 2) * IN, 3) }; }) }));
    const placed = rows.reduce((t, q) => t + q.sections.reduce((u, s) => u + (s.modules || 0), 0), 0);
    if (placed && placed !== g.modules) warn.push('The sections add up to ' + placed + ' modules but the package says ' + g.modules + '.');
    if (sc && !sc.passes) warn.push('The structural calculation in this package does not pass.');
    const unverified = sc ? sc.codeReferences.filter(q => q.status !== 'verified').length : null;
    return { ok: true, errors: [], warnings: warn, notices: pkg.package.notices.slice(), packageId: pkg.package.id, from: pkg.package.producer.system, direction: pkg.package.direction, status: pkg.package.status,
      project: { id: isId(pkg.project.id, 'project') ? pkg.project.id : null, name: pkg.project.name, customer: pkg.project.customer || '', address: pkg.project.address || '', job: pkg.project.job || '', latitude: num(pkg.project.latitude) ? pkg.project.latitude : null, longitude: num(pkg.project.longitude) ? pkg.project.longitude : null },
      module: { name: m.name || '', watts: m.watts, lengthM: r(m.lengthIn * IN, 4), widthM: r(m.widthIn * IN, 4), weightLb: num(m.weightLb) ? m.weightLb : null, orientation: m.orientation || 'portrait' },
      array: { modules: g.modules, dcKw: num(g.dcKw) ? g.dcKw : r(g.modules * m.watts / 1000, 3), tiltDeg: num(g.tiltDeg) ? g.tiltDeg : null, widthM: r(W * IN, 2), depthM: r(Dp * IN, 2), rows },
      site: pkg.site ? { windMph: pkg.site.windMph, exposure: pkg.site.exposure, groundSnowPsf: pkg.site.groundSnowPsf } : null,
      structural: sc ? { passes: !!sc.passes, preliminary: !!sc.preliminary, references: sc.codeReferences.length, unverifiedReferences: unverified, foundation: pkg.members && pkg.members.foundation ? (pkg.members.foundation.text || pkg.members.foundation.label || pkg.members.foundation.type) : '', post: pkg.members && pkg.members.post ? (pkg.members.post.name || pkg.members.post.type) : '' } : null,
      electrical: clone(pkg.electrical) };
  }

  /* A finished plan set reduced to plain numbers. r is what PS.build() returns: { D, E, register, ... }. */
  function summarize(ps) {
    const D = ps.D, E = ps.E, three = !!D.svc.three, k3 = three ? Math.sqrt(3) : 1, inv = E.inverter || {}, X = E.fault || null, acKw = E.Itot * E.acVolts * k3 / 1000;
    const other = [];
    if (E.combiner) other.push({ item: E.combiner.label, quantity: 1, unit: 'each' });
    if (E.xfmr) other.push({ item: `${E.xfmr.kva} kVA dry-type transformer, ${E.xfmr.priV} V to ${E.xfmr.secV} V, 3-phase`, quantity: 1, unit: 'each' });
    other.push({ item: `AC disconnect, ${E.interconnect.method === 'load' ? 'non-fused' : 'fused'}, for a ${E.pvOcpd} A overcurrent device`, quantity: 1, unit: 'each' });
    if (E.battery) other.push({ item: 'Battery storage: ' + E.battery.label, quantity: E.battery.count || 1, unit: 'each' });
    const open = (E.notes || []).length + E.checks.filter(c => c.pass === false && !c.failText).length;
    return {
      codeEdition: 'NEC ' + ((D.F && D.F.nec) || '2020'), moduleCount: D.n, dcKw: r(D.kw, 3), topology: E.topology,
      module: D.mod ? { name: [D.mod.brand, D.mod.model].filter(Boolean).join(' '), watts: D.mod.w || null, lengthM: D.S && D.S.panelHeightM || null, widthM: D.S && D.S.panelWidthM || null, weightLb: D.mod.weightLb || null } : null,
      project: { name: D.project.name || '', address: D.project.address || '', latitude: num(D.project.lat) ? r(D.project.lat, 6) : null, longitude: num(D.project.lng) ? r(D.project.lng, 6) : null },
      groups: (E.groups || []).map(g => ({ id: g.id, modules: g.n, kind: g.kind })), modulesPerString: E.topology === 'string' ? (inv.perString || null) : null, stringCount: E.topology === 'string' ? (E.groups || []).length : null,
      inverter: Object.assign({ manufacturer: inv.se ? 'SolarEdge' : (/Enphase/.test(inv.label || '') ? 'Enphase' : ''), model: String(inv.model || 'inverter'), quantity: Math.max(1, inv.count || 1), acKw: r(acKw / Math.max(1, inv.count || 1), 3), acVoltage: E._invV || E.acVolts, phases: (E._invV ? E._inv3 : three) ? 3 : 1 }, approvedInverter(inv.model)),
      optimizer: inv.optimizer ? { model: String(inv.optimizer), quantity: inv.nOpt || D.n } : null, other,
      acKw: r(acKw, 3), dcAcRatio: acKw > 0 ? r(D.kw / acKw, 3) : null, maxSystemVoltageV: num(E.dcMaxV) ? r(E.dcMaxV, 1) : (num(E.vocCold) ? r(E.vocCold, 1) : null), stringVocColdV: E.topology === 'string' && !inv.se && num(E.dcMaxV) ? r(E.dcMaxV, 1) : null,
      acCurrentA: r(E.Isrc, 1), overcurrentDeviceA: E.pvOcpd, interconnection: E.interconnect.method === 'load' ? `load side: ${E.pvOcpd} A back-fed breaker in a ${E.interconnect.bus} A panel with a ${E.interconnect.main} A main` : `supply side: ${E.pvOcpd} A fused disconnect ahead of the ${E.interconnect.main} A main`,
      service: D.svc.label + ', ' + D.svc.main + ' A', open,
      circuits: E.circuits.map(c => ({ tag: c.tag, from: c.from, to: c.to, currentA: r(c.I, 1), overcurrentDeviceA: c.ocpd || null, conductors: c.wire || null, ground: c.egc || null, raceway: c.conduit || null, lengthFt: num(c.len) ? c.len : null, voltageDropPct: r(c.vd, 2) })),
      checks: E.checks.map(c => ({ check: c.name, calculated: c.value, limit: c.limit, reference: c.ref || '', result: c.pass == null ? 'confirm' : c.pass ? 'ok' : (c.failText ? 'note' : 'fail') })), voltageDropTotalPct: r(E.vdTotal, 2),
      faultCurrent: X ? { utilityTransformerKva: X.kva, impedancePct: X.z, estimated: !!X.est, atServiceA: r(X.Isvc + X.pvAdd, 0), atDisconnectA: r(X.Ipv + X.pvAdd, 0), serviceRatingKa: X.aicSvc, disconnectRatingKa: X.aicPv } : null,
      openItems: (E.notes || []).concat(E.checks.filter(c => c.pass === false && !c.failText).map(c => `Check not passed: ${c.name} — ${c.value} against ${c.limit}${c.ref ? ' (' + c.ref + ')' : ''}.`)), assumptions: (E.assumptions || []).slice(),
      codeReferences: (ps.register || []).map((q, i) => ({ id: 'sm-e-' + (i + 1), cite: (/^(Table |Chapter |\d)/.test(q.source) ? 'NEC ' : '') + q.source, text: q.item, status: q.verifiedBy ? 'verified' : 'unverified', verifiedBy: q.verifiedBy || null, verifiedOn: q.verifiedOn || null, comparison: null }))
    };
  }

  /* The electrical part of a package, from a summary. Named fields are the schema's; the rest rides in the open parts it allows. */
  function electricalFrom(s, rows) {
    const al = { moduleCount: s.moduleCount, dcKw: s.dcKw, modulesPerString: s.modulesPerString, stringCount: s.stringCount, strings: s.groups.map(g => ({ id: g.id, modules: g.modules, inverter: null, mppt: null, kind: g.kind })), notes: s.topology === 'micro' ? 'Microinverters: the groups listed are AC branch circuits, not DC strings.' : s.topology === 'central' ? 'Central inverter: DC collection is designed by the engineer of record.' : '' };
    if (rows && rows.length) al.rows = rows.map(q => ({ modules: q.modules }));
    return { status: s.open ? 'draft' : 'designed', arrayLayout: al,
      equipment: { inverters: [s.inverter], optimizers: s.optimizer, other: s.other },
      calcsSummary: { codeEdition: s.codeEdition, acKw: s.acKw, dcAcRatio: s.dcAcRatio, maxSystemVoltageV: s.maxSystemVoltageV, stringVocColdV: s.stringVocColdV, acCurrentA: s.acCurrentA, overcurrentDeviceA: s.overcurrentDeviceA, interconnection: s.interconnection, verified: false,
        notes: (s.open ? s.open + ' open item' + (s.open > 1 ? 's' : '') + ' on the electrical design; see openItems. ' : '') + 'Not verified: ' + s.codeReferences.filter(q => q.status !== 'verified').length + ' of ' + s.codeReferences.length + ' code references have not been checked by an engineer.',
        service: s.service, voltageDropTotalPct: s.voltageDropTotalPct, circuits: s.circuits, checks: s.checks, faultCurrent: s.faultCurrent, openItems: s.openItems, assumptions: s.assumptions, codeReferences: s.codeReferences } };
  }

  /* Write a package. base = the SEMS package the design started from (everything structural is carried back unchanged), or null
     for an electrical-first package. o: { now: Date, id: string, version: string, rows: [{modules}], projectId: the project's unified ID when this page already has one }.
     A project that came from SEMS keeps the ID SEMS gave it; an electrical-first project gets one here (whichever app sees the project first mints it). Returns { ok, errors, package }. */
  function buildExport(summary, base, o) {
    o = o || {}; const now = o.now || new Date(), stamp = now.toISOString().replace(/\.\d+Z$/, 'Z');
    const id = o.id || ('solarmason-' + stamp.replace(/[-:TZ]/g, '') + '-' + Math.random().toString(16).slice(2, 10));
    if (base) { const v = validate(base); if (!v.ok) return { ok: false, errors: v.errors, package: null, stage: 'the package this design started from' }; }
    const rows = o.rows || (base && base.geometry ? base.geometry.rows.map(q => ({ modules: q.modules != null ? q.modules : (q.sections || []).reduce((t, x) => t + (x.modules || 0), 0) })).filter(q => q.modules > 0) : null);
    if (base && base.geometry && base.geometry.modules !== summary.moduleCount) summary = Object.assign({}, summary, { openItems: summary.openItems.concat(`Module count differs: the electrical design has ${summary.moduleCount} modules and the structural layout has ${base.geometry.modules}.`), open: summary.open + 1 });
    // The electrical design must be for the module the structure was designed for. A different wattage is an open item, never a silent mix.
    if (base && base.module && summary.module && num(summary.module.watts) && Math.abs(summary.module.watts - base.module.watts) > 0.5) summary = Object.assign({}, summary, { openItems: summary.openItems.concat(`Module differs: the electrical design uses a ${summary.module.watts} W module (${summary.module.name || 'not named'}) and the structural design a ${base.module.watts} W module (${base.module.name || 'not named'}). Select the structural design's module in Solar Mason and calculate again, or change the module in SEMS.`), open: summary.open + 1 });
    const electrical = electricalFrom(summary, base && base.geometry && base.geometry.modules !== summary.moduleCount ? null : rows), M = summary.module, P = summary.project;
    const pkg = base ? clone(base) : { format: FORMAT, schemaVersion: SCHEMA_VERSION, package: null, units: { length: 'in', force: 'lb', moment: 'lb-ft', pressure: 'psf', speed: 'mph' },
      project: { id: isId(o.projectId, 'project') ? o.projectId : newId('project', now), name: P.name || P.address || 'Solar Mason project', address: P.address || '', preparedBy: 'Solar Mason', date: stamp.slice(0, 10), latitude: P.latitude, longitude: P.longitude },
      module: M && num(M.watts) && num(M.lengthM) && num(M.widthM) ? { name: M.name || '', id: 'custom', watts: M.watts, lengthIn: r(M.lengthM / IN, 2), widthIn: r(M.widthM / IN, 2), weightLb: num(M.weightLb) ? M.weightLb : null, weightAssumed: !num(M.weightLb), orientation: 'portrait', origin: originOf(o.moduleOrigin) } : null,
      site: null, geometry: null, loads: null, members: null, structuralCalcs: null, electrical: null };
    const notices = (base ? base.package.notices.filter(n => n !== NOTICE && n !== CARRIED) : []).concat(base && base.structuralCalcs ? [CARRIED] : []).concat([NOTICE]);
    pkg.package = { id, exportedAt: stamp, producer: { system: 'SolarMason', tool: TOOL, version: str(o.version || 'plan set engine', 60) }, direction: 'electrical-to-structural', status: 'preliminary', engineerReviewRequired: true, notices, basedOn: base ? base.package.id : null };
    pkg.electrical = electrical;
    const v = validate(pkg);
    return v.ok ? { ok: true, errors: [], package: pkg } : { ok: false, errors: v.errors, package: null, stage: 'the package being written' };
  }

  const explain = v => (v.errors || []).slice(0, 8).map(e => (e.path && e.path !== '/' ? e.path + ' ' : '') + e.message).join('; ') + ((v.errors || []).length > 8 ? '; and ' + (v.errors.length - 8) + ' more' : '');
  return { FORMAT, SCHEMA_VERSION, ID_PREFIXES, newId, isId, validate, readStructural, summarize, electricalFrom, buildExport, explain };
});
