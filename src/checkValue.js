import { buildSchemaModel, check, checkFormat, formatFaultLines, resolveLocalRef } from '@fnet/schema';
import { findAnchor } from './resolveRef';

/**
 * Single-value and condition validator backed by `@fnet/schema`.
 *
 * Builds models directly from the schema keywords (never calls `inspectSchema`, so uncovered
 * keywords elsewhere never block an interactive prompt).
 *
 * Compatibility kept vs 0.1.26:
 * - `format: "url"` is checked as `"uri"` everywhere (including inside `not` and `if`).
 * - `format: "time"` accepts `checkFormat("time", v)` or `HH:MM` / `HH:MM:SS` with real numbers.
 * - `format: "date-time"` accepts `checkFormat("date-time", v)`, real `YYYY-MM-DD`, or
 *   `YYYY-MM-DD[T ]HH:MM(:SS(.frac)?)?(tz)?` with real date/time numbers.
 * - An invalid `pattern` or uncompilable `$ref`/`not` drops ONLY that keyword (warns once) and
 *   still checks every other keyword.
 * - A `not` subschema with nothing checkable (e.g. unknown `format`, `title`, `contentEncoding`)
 *   is ignored rather than refusing every answer.
 * - `not` with only `enum` or `const` names the forbidden value(s).
 *
 * Lines come from `formatFaultLines(..., { mode: 'pipeline' })` (first fault only, never echoes
 * the user's typed value).
 */

const VALUE_KEYWORDS = [
  '$ref', 'type', 'nullable', 'enum', 'const', 'format', 'minLength', 'maxLength', 'pattern',
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'not',
];

const CHECKABLE_KEYWORDS = new Set([
  ...VALUE_KEYWORDS,
  'anyOf', 'oneOf', 'allOf', 'if', 'then', 'else',
  'properties', 'required', 'additionalProperties', 'patternProperties', 'propertyNames',
  'minProperties', 'maxProperties', 'dependentRequired', 'dependentSchemas', 'dependencies',
  'items', 'prefixItems', 'contains', 'minContains', 'maxContains', 'minItems', 'maxItems', 'uniqueItems',
]);

const KNOWN_FORMATS = new Set([
  'date', 'time', 'date-time', 'iso-time', 'iso-date-time', 'duration',
  'uri', 'uri-reference', 'uri-template', 'url', 'email', 'hostname',
  'ipv4', 'ipv6', 'regex', 'uuid', 'json-pointer', 'json-pointer-uri-fragment',
  'relative-json-pointer', 'byte', 'int32', 'int64',
]);

const SHORT_TIME_RE = /^(\d\d):(\d\d)(?::(\d\d))?$/;
const DT_SPLIT_RE = /[tT ]/;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const warned = new Set();

export function warnOnce(key, message) {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(message);
}

const escapePointer = (seg) => String(seg).replace(/~/g, '~0').replace(/\//g, '~1');

function isShortTime(str) {
  const m = SHORT_TIME_RE.exec(str);
  if (!m) return false;
  const hr = +m[1];
  const min = +m[2];
  const sec = m[3] !== undefined ? +m[3] : 0;
  return hr <= 23 && min <= 59 && sec <= 59;
}

function isRelaxedDateTime(str) {
  if (checkFormat('date', str)) return true;
  const parts = str.split(DT_SPLIT_RE);
  if (parts.length !== 2) return false;
  return checkFormat('date', parts[0]) && (checkFormat('time', parts[1]) || isShortTime(parts[1]));
}

function checkRelaxedFormat(format, input) {
  if (format === 'url') return checkFormat('uri', input);
  if (format === 'time') return checkFormat('time', input) || isShortTime(input);
  if (format === 'date-time') return checkFormat('date-time', input) || isRelaxedDateTime(input);
  return true;
}

function isRelaxedFormat(format) {
  return format === 'url' || format === 'time' || format === 'date-time';
}

function isCheckableNot(sub) {
  if (typeof sub === 'boolean') return true;
  if (!isObj(sub)) return false;
  const keys = Object.keys(sub).filter((k) => CHECKABLE_KEYWORDS.has(k));
  if (keys.length === 0) return false;
  if (sub.format !== undefined && !KNOWN_FORMATS.has(sub.format)) return false;
  return true;
}

function resolveAnyLocalRef(rootSchema, ref) {
  if (!rootSchema || typeof rootSchema !== 'object') {
    return { ok: false, reason: `unresolved $ref "${ref}"` };
  }
  const resolved = resolveLocalRef(rootSchema, ref);
  if (resolved.ok) return resolved;
  if (typeof ref === 'string' && ref.startsWith('#') && ref.length > 1 && !ref.startsWith('#/')) {
    const anchored = findAnchor(rootSchema, ref.slice(1));
    if (anchored !== undefined) return { ok: true, target: anchored };
  }
  return resolved;
}

function compilePatternFallback(val) {
  if (typeof val !== 'string') return { kind: 'invalid' };
  try {
    new RegExp(val, 'u');
    return { kind: 'unicode' };
  } catch {
    try {
      return { kind: 'plain', re: new RegExp(val) };
    } catch {
      return { kind: 'invalid' };
    }
  }
}

function createRefCtx(rootSchema) {
  const defs = {};
  const mapped = new Map();
  const probes = [];
  const plainPatterns = [];
  let counter = 0;

  return {
    rootSchema,
    defs,
    probes,
    plainPatterns,
    rewriteRef(ref) {
      if (typeof ref !== 'string' || !ref.startsWith('#')) return null;
      if (mapped.has(ref)) return mapped.get(ref);
      const res = resolveAnyLocalRef(rootSchema, ref);
      if (!res.ok) return null;
      const key = `__ofs_ref_${counter++}`;
      const newRef = `#/$defs/${key}`;
      mapped.set(ref, newRef);
      // Register placeholder before recursing so recursive $refs resolve once all defs are built.
      defs[key] = {};
      defs[key] = sanitizeNode(res.target, this, { topLevelValue: false, conjunctive: false });
      return newRef;
    },
    wrap(schema) {
      if (!isObj(schema)) return schema;
      const out = { ...schema };
      if (Object.keys(defs).length > 0) out.$defs = { ...defs, ...(isObj(schema.$defs) ? schema.$defs : {}) };
      return out;
    },
  };
}

function tryCompileSub(sub, refCtx) {
  try {
    buildSchemaModel(refCtx.wrap(sub), { useDefaults: false });
    return true;
  } catch (err) {
    return err?.message || String(err);
  }
}

function sanitizeNode(node, refCtx, { pickValueOnly = false, topLevelValue = false, pathSegs = [], conjunctive = true } = {}) {
  if (typeof node === 'boolean') return node;
  if (!isObj(node)) return node;

  const out = {};
  const entries = pickValueOnly
    ? VALUE_KEYWORDS.filter((k) => k !== 'not' && node[k] !== undefined).map((k) => [k, node[k]])
    : Object.entries(node);

  for (const [key, val] of entries) {
    if (key === 'pattern') {
      const compiled = compilePatternFallback(val);
      if (compiled.kind === 'unicode') {
        out.pattern = val;
      } else if (compiled.kind === 'plain' && conjunctive) {
        // Apply non-/u regex directly only where every rule is conjunctive (root and nested properties).
        refCtx.plainPatterns.push({ pathSegs, pattern: val, re: compiled.re });
      } else if (compiled.kind === 'plain') {
        warnOnce(`pattern-nonu:${val}`, `Warning: pattern "${val}" is not valid in Unicode mode and was skipped in this branch or $ref.`);
      } else {
        warnOnce(`pattern:${val}`, `Invalid regex pattern: ${val}`);
      }
      continue;
    }

    if (key === 'format') {
      if (topLevelValue && isRelaxedFormat(val)) continue;
      out.format = val === 'url' ? 'uri' : val;
      continue;
    }

    if (key === '$ref') {
      const rewritten = refCtx.rewriteRef(val);
      if (rewritten) {
        out.$ref = rewritten;
        // Defer probing until all recursive definitions in refCtx.defs are populated.
        refCtx.probes.push({ owner: out, key: '$ref', raw: val, sub: { $ref: rewritten } });
      } else {
        warnOnce(`ref:${val}`, `Warning: could not resolve $ref "${val}"`);
      }
      continue;
    }

    if (key === 'not') {
      if (!isCheckableNot(val)) continue;
      const cleanNot = sanitizeNode(val, refCtx, { pickValueOnly: false, topLevelValue: false, pathSegs, conjunctive: false });
      if (isObj(cleanNot) && !isCheckableNot(cleanNot)) continue;
      out.not = cleanNot;
      refCtx.probes.push({ owner: out, key: 'not', raw: 'not', sub: cleanNot });
      continue;
    }

    if (key === 'properties') {
      if (isObj(val)) {
        const subMap = {};
        for (const [pk, pv] of Object.entries(val)) {
          subMap[pk] = sanitizeNode(pv, refCtx, { pickValueOnly: false, topLevelValue: false, pathSegs: [...pathSegs, pk], conjunctive });
        }
        out[key] = subMap;
      }
      continue;
    }

    if (key === 'patternProperties' || key === 'dependentSchemas') {
      if (isObj(val)) {
        const subMap = {};
        for (const [pk, pv] of Object.entries(val)) {
          subMap[pk] = sanitizeNode(pv, refCtx, { pickValueOnly: false, topLevelValue: false, pathSegs, conjunctive: false });
        }
        out[key] = subMap;
      }
      continue;
    }

    if (key === 'allOf') {
      if (Array.isArray(val)) {
        out[key] = val.map((item) => sanitizeNode(item, refCtx, { pickValueOnly: false, topLevelValue: false, pathSegs, conjunctive }));
      }
      continue;
    }

    if (key === 'anyOf' || key === 'oneOf' || key === 'prefixItems') {
      if (Array.isArray(val)) {
        out[key] = val.map((item) => sanitizeNode(item, refCtx, { pickValueOnly: false, topLevelValue: false, pathSegs, conjunctive: false }));
      }
      continue;
    }

    if (key === 'items' || key === 'additionalProperties' || key === 'propertyNames' || key === 'contains' || key === 'if' || key === 'then' || key === 'else') {
      out[key] = sanitizeNode(val, refCtx, { pickValueOnly: false, topLevelValue: false, pathSegs, conjunctive: false });
      continue;
    }

    if (key === 'dependencies' && isObj(val)) {
      const deps = {};
      for (const [dk, dv] of Object.entries(val)) {
        deps[dk] = Array.isArray(dv) ? dv : sanitizeNode(dv, refCtx, { pickValueOnly: false, topLevelValue: false, pathSegs, conjunctive: false });
      }
      out[key] = deps;
      continue;
    }

    out[key] = val;
  }

  return out;
}

function checkPlainPattern(entry, rootVal) {
  let cur = rootVal;
  for (const seg of entry.pathSegs) {
    if (!isObj(cur) || !Object.hasOwn(cur, seg)) return null;
    cur = cur[seg];
  }
  if (typeof cur !== 'string') return null;
  if (!entry.re.test(cur)) {
    return {
      instancePath: '',
      schemaPath: '#/pattern',
      keyword: 'pattern',
      params: { pattern: entry.pattern },
      message: `must match pattern "${entry.pattern}"`,
    };
  }
  return null;
}

/**
 * Build an `@fnet/schema` model for a single value schema or condition schema, dropping only
 * individual keywords that fail to compile (with a single warning) while keeping all others.
 *
 * @param {object|boolean} schema
 * @param {object} [rootSchema]
 * @param {{ pickValueOnly?: boolean, topLevelValue?: boolean }} [options]
 * @returns {{ model: object|null, empty: boolean, plainPatterns: Array<object> }}
 */
export function buildSafeModel(schema, rootSchema, { pickValueOnly = false, topLevelValue = false } = {}) {
  const refCtx = createRefCtx(rootSchema);
  const clean = sanitizeNode(schema, refCtx, { pickValueOnly, topLevelValue });

  // Run deferred probes now that every reachable definition in refCtx.defs is populated.
  for (const p of refCtx.probes) {
    const probe = tryCompileSub(p.sub, refCtx);
    if (probe !== true) {
      if (p.key === '$ref') {
        warnOnce(`ref:${p.raw}:${probe}`, `Warning: could not resolve $ref "${p.raw}" (${probe})`);
      } else {
        warnOnce(`not:${probe}`, `Warning: could not evaluate "not" schema (${probe})`);
      }
      delete p.owner[p.key];
    }
  }

  if (typeof clean === 'boolean') {
    return { model: buildSchemaModel(clean, { useDefaults: false }), empty: false, plainPatterns: [] };
  }
  if (!isObj(clean) || Object.keys(clean).length === 0) {
    return { model: null, empty: refCtx.plainPatterns.length === 0, plainPatterns: refCtx.plainPatterns };
  }
  try {
    return { model: buildSchemaModel(refCtx.wrap(clean), { useDefaults: false }), empty: false, plainPatterns: refCtx.plainPatterns };
  } catch (err) {
    const msg = err?.message || String(err);
    warnOnce(`schema:${msg}`, `Warning: could not validate schema (${msg})`);
    return { model: null, empty: refCtx.plainPatterns.length === 0, plainPatterns: refCtx.plainPatterns };
  }
}

export function checkPlainPatterns(plainPatterns, value) {
  for (const entry of plainPatterns) {
    const fault = checkPlainPattern(entry, value);
    if (fault) return fault;
  }
  return null;
}

function formatSimpleNot(node, path) {
  const sub = node?.not;
  if (!isObj(sub)) return null;
  const keys = Object.keys(sub).filter((k) => CHECKABLE_KEYWORDS.has(k));
  if (keys.length === 1 && keys[0] === 'enum' && Array.isArray(sub.enum)) {
    return `${path || 'input'}: must not be one of: ${sub.enum.join(', ')}`;
  }
  if (keys.length === 1 && keys[0] === 'const' && sub.const !== undefined) {
    return `${path || 'input'}: must not be ${sub.const}`;
  }
  return null;
}

function formatFirstFault(fault, path, node) {
  if (fault.keyword === 'not') {
    const simple = formatSimpleNot(node, path);
    if (simple) return simple;
  }
  const adjusted = {
    ...fault,
    instancePath: path ? `/${escapePointer(path)}` : '',
  };
  const lines = formatFaultLines([adjusted], { mode: 'pipeline' });
  return lines[0] || `${path || 'input'}: invalid value`;
}

function firstFaultFor(node, input, rootSchema) {
  if (input === null || input === undefined) return null;
  if (!node || typeof node !== 'object') return null;

  const { model, empty, plainPatterns } = buildSafeModel(node, rootSchema, { pickValueOnly: true, topLevelValue: true });
  if (model) {
    try {
      const faults = check(model, input);
      if (faults.length > 0) return faults[0];
    } catch (err) {
      const msg = err?.message || String(err);
      warnOnce(`check:${msg}`, `Warning: could not validate value (${msg})`);
      return null;
    }
  }

  const plainFault = checkPlainPatterns(plainPatterns, input);
  if (plainFault) return plainFault;

  if (typeof input === 'string' && isRelaxedFormat(node.format) && !checkRelaxedFormat(node.format, input)) {
    const reportedFormat = node.format === 'url' ? 'uri' : node.format;
    return {
      instancePath: '',
      schemaPath: '#/format',
      keyword: 'format',
      params: { format: reportedFormat },
      message: `must match format "${reportedFormat}"`,
    };
  }

  // Evaluate top-level `not` recursively so plain patterns, `url`, and short `time`/`date-time`
  // behave identically inside `not` as outside.
  if (node.not !== undefined && isCheckableNot(node.not)) {
    if (typeof node.not === 'boolean') {
      if (node.not === true) {
        return { instancePath: '', schemaPath: '#/not', keyword: 'not', params: {}, message: 'must NOT be valid' };
      }
    } else if (isObj(node.not)) {
      const rawNotSafe = buildSafeModel(node.not, rootSchema, { pickValueOnly: true, topLevelValue: true });
      const notHasRelaxed = typeof input === 'string' && isRelaxedFormat(node.not.format);
      const notHasNot = node.not.not !== undefined && isCheckableNot(node.not.not);
      // Skip `not` if every checkable keyword inside `node.not` was dropped as uncompilable (e.g. missing $ref).
      if (!rawNotSafe.empty || notHasRelaxed || notHasNot) {
        const sub = { ...(node.type !== undefined ? { type: node.type } : {}), ...node.not };
        if (firstFaultFor(sub, input, rootSchema) === null) {
          return { instancePath: '', schemaPath: '#/not', keyword: 'not', params: {}, message: 'must NOT be valid' };
        }
      }
    }
  }

  return null;
}

/**
 * What a value breaks in a schema.
 *
 * @param {Object} node - The schema of the value.
 * @param {any} input - The value.
 * @param {string} [path=''] - Where the value is, for the message.
 * @param {{ rootSchema?: Object }} [options] - Optional root schema for resolving `$ref`s.
 * @returns {null|{message: string, constraint: string}} null when nothing is broken.
 */
export function violationOf(node, input, path = '', { rootSchema } = {}) {
  const fault = firstFaultFor(node, input, rootSchema);
  if (!fault) return null;
  return {
    message: formatFirstFault(fault, path, node),
    constraint: fault.keyword,
  };
}

/**
 * The answer a prompt wants from its `validate`: true, or the message to show.
 *
 * @param {Object} node - The schema of the value.
 * @param {any} input - The value.
 * @param {string} path - Where the value is, for the message.
 * @param {{ rootSchema?: Object }} [options] - Optional root schema for resolving `$ref`s.
 * @returns {true|string}
 */
export default function checkValue(node, input, path, { rootSchema } = {}) {
  const violation = violationOf(node, input, path, { rootSchema });
  if (violation === null) return true;
  return violation.message;
}
