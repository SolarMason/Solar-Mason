/* A small JSON Schema checker, no library. It reads the part of JSON Schema (draft 2020-12) that the
   SEMS and Solar Mason hand-off schema uses, and nothing else:
     type (one name or a list), const, enum, required, properties, additionalProperties (true, false or a schema),
     items, minItems, maxItems, minimum, exclusiveMinimum, maximum, minLength, maxLength, pattern,
     format "date-time" and "date", $ref to "#/$defs/...", anyOf, oneOf, allOf, not.
   A keyword it does not know makes compile() throw, so a schema can never be half-checked without anyone noticing.
   validate(schema, value) returns { ok, errors: [{ path, message }] }. Paths read like  /geometry/rows/0/yIn . */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.SEMSSchema = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const KNOWN = ['$schema', '$id', '$defs', '$ref', '$comment', 'title', 'description', 'examples', 'default', 'type', 'const', 'enum', 'required', 'properties', 'additionalProperties',
    'items', 'minItems', 'maxItems', 'minimum', 'exclusiveMinimum', 'maximum', 'minLength', 'maxLength', 'pattern', 'format', 'anyOf', 'oneOf', 'allOf', 'not'];
  const typeOf = v => v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? (isFinite(v) ? (Number.isInteger(v) ? 'integer' : 'number') : 'not-a-number') : typeof v;
  const isType = (v, t) => { const k = typeOf(v); return k === t || (t === 'number' && k === 'integer'); };
  const same = (a, b) => a === b || (a && b && typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));
  const show = v => { const s = JSON.stringify(v); return s === undefined ? String(v) : (s.length > 60 ? s.slice(0, 57) + '...' : s); };
  const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/, DATE = /^\d{4}-\d{2}-\d{2}$/;

  /* Every keyword in the schema must be one this file reads. */
  function compile(schema) {
    const walk = (s, where) => {
      if (s === true || s === false) return;
      if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error('Schema at ' + (where || '/') + ' is not an object');
      Object.keys(s).forEach(k => { if (KNOWN.indexOf(k) < 0) throw new Error('Schema keyword "' + k + '" at ' + (where || '/') + ' is not supported by this checker'); });
      if (s.$ref !== undefined && resolve(schema, s.$ref) === undefined) throw new Error('Schema reference ' + s.$ref + ' at ' + (where || '/') + ' points nowhere');
      if (s.pattern !== undefined) new RegExp(s.pattern);
      ['properties', '$defs'].forEach(k => { if (s[k]) Object.keys(s[k]).forEach(p => walk(s[k][p], where + '/' + k + '/' + p)); });
      ['items', 'additionalProperties', 'not'].forEach(k => { if (s[k] !== undefined && typeof s[k] === 'object') walk(s[k], where + '/' + k); });
      ['anyOf', 'oneOf', 'allOf'].forEach(k => { if (s[k]) s[k].forEach((x, i) => walk(x, where + '/' + k + '/' + i)); });
    };
    walk(schema, '');
    return schema;
  }
  function resolve(rootSchema, ref) {
    if (typeof ref !== 'string' || ref.indexOf('#/') !== 0) return undefined;
    return ref.slice(2).split('/').reduce((o, k) => (o && typeof o === 'object' ? o[k.replace(/~1/g, '/').replace(/~0/g, '~')] : undefined), rootSchema);
  }

  function check(rootSchema, s, v, path, errs) {
    const fail = msg => errs.push({ path: path || '/', message: msg });
    if (s === true) return; if (s === false) return fail('is not allowed here');
    if (s.$ref) check(rootSchema, resolve(rootSchema, s.$ref), v, path, errs);
    if (s.type !== undefined) {
      const types = Array.isArray(s.type) ? s.type : [s.type];
      if (!types.some(t => isType(v, t))) { fail('must be ' + types.join(' or ') + ', found ' + (v === undefined ? 'nothing' : typeOf(v) + ' ' + show(v))); return; }
    }
    if (s.const !== undefined && !same(v, s.const)) fail('must be ' + show(s.const) + ', found ' + show(v));
    if (s.enum && !s.enum.some(x => same(x, v))) fail('must be one of ' + s.enum.map(show).join(', ') + ', found ' + show(v));
    if (typeof v === 'number') {
      if (s.minimum !== undefined && v < s.minimum) fail('must be at least ' + s.minimum + ', found ' + v);
      if (s.exclusiveMinimum !== undefined && v <= s.exclusiveMinimum) fail('must be more than ' + s.exclusiveMinimum + ', found ' + v);
      if (s.maximum !== undefined && v > s.maximum) fail('must be at most ' + s.maximum + ', found ' + v);
    }
    if (typeof v === 'string') {
      if (s.minLength !== undefined && v.length < s.minLength) fail(s.minLength === 1 ? 'must not be empty' : 'must be at least ' + s.minLength + ' characters');
      if (s.maxLength !== undefined && v.length > s.maxLength) fail('must be at most ' + s.maxLength + ' characters');
      if (s.pattern !== undefined && !new RegExp(s.pattern).test(v)) fail('must match ' + s.pattern + ', found ' + show(v));
      if (s.format === 'date-time' && !DATE_TIME.test(v)) fail('must be a date and time like 2026-12-29T18:55:00Z, found ' + show(v));
      if (s.format === 'date' && !DATE.test(v)) fail('must be a date like 2026-12-29, found ' + show(v));
    }
    if (Array.isArray(v)) {
      if (s.minItems !== undefined && v.length < s.minItems) fail('must have at least ' + s.minItems + ' item' + (s.minItems === 1 ? '' : 's') + ', found ' + v.length);
      if (s.maxItems !== undefined && v.length > s.maxItems) fail('must have at most ' + s.maxItems + ' items, found ' + v.length);
      if (s.items !== undefined) v.forEach((x, i) => check(rootSchema, s.items, x, path + '/' + i, errs));
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      (s.required || []).forEach(k => { if (!Object.prototype.hasOwnProperty.call(v, k) || v[k] === undefined) errs.push({ path: path + '/' + k, message: 'is required and is missing' }); });
      const props = s.properties || {};
      Object.keys(v).forEach(k => {
        if (v[k] === undefined) return;
        if (Object.prototype.hasOwnProperty.call(props, k)) check(rootSchema, props[k], v[k], path + '/' + k, errs);
        else if (s.additionalProperties === false) errs.push({ path: path + '/' + k, message: 'is not a field of this schema' });
        else if (s.additionalProperties && typeof s.additionalProperties === 'object') check(rootSchema, s.additionalProperties, v[k], path + '/' + k, errs);
      });
    }
    if (s.allOf) s.allOf.forEach(x => check(rootSchema, x, v, path, errs));
    if (s.anyOf) { const tries = s.anyOf.map(x => { const e = []; check(rootSchema, x, v, path, e); return e; }); if (!tries.some(e => !e.length)) fail('matches none of the allowed forms (' + tries.map(e => e[0].path + ' ' + e[0].message).join('; ') + ')'); }
    if (s.oneOf) { const n = s.oneOf.filter(x => { const e = []; check(rootSchema, x, v, path, e); return !e.length; }).length; if (n !== 1) fail('must match exactly one of the allowed forms, matches ' + n); }
    if (s.not) { const e = []; check(rootSchema, s.not, v, path, e); if (!e.length) fail('is not allowed here'); }
  }

  function validate(schema, value) {
    const errors = [];
    check(schema, schema, value, '', errors);
    return { ok: errors.length === 0, errors: errors };
  }
  /* One readable block of text for an error message. */
  function explain(errors, max) {
    const list = errors.slice(0, max || 12).map(e => '  ' + e.path + ' ' + e.message);
    if (errors.length > list.length) list.push('  ... and ' + (errors.length - list.length) + ' more');
    return list.join('\n');
  }
  return { compile: compile, validate: validate, explain: explain };
});
