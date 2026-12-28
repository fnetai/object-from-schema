import { buildSchemaModel, check, checkFormat, formatFaultLines } from '@fnet/schema';

/**
 * Single-value validator backed by `@fnet/schema`.
 *
 * Builds the model directly from the value keywords of one question (never calls `inspectSchema`,
 * so uncovered keywords elsewhere in the schema never block an interactive prompt).
 *
 * Compatibility kept vs 0.1.26:
 * - `format: "url"` is checked as `"uri"` (so `https://a.b` and `http://localhost` remain valid).
 * - `format: "time"` accepts `checkFormat("time", v)` or `HH:MM` / `HH:MM:SS` with real numbers.
 * - `format: "date-time"` accepts `checkFormat("date-time", v)`, real `YYYY-MM-DD`, or
 *   `YYYY-MM-DD[T ]HH:MM(:SS(.frac)?)?(tz)?` with real date/time numbers.
 * - Invalid regex patterns or unbuildable single-value schemas warn once and let the value through.
 *
 * Lines come from `formatFaultLines(..., { mode: 'pipeline' })` (first fault only, never echoes
 * the user's typed value).
 */

const VALUE_KEYWORDS = [
  'type', 'nullable', 'enum', 'const', 'format', 'minLength', 'maxLength', 'pattern',
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'not',
];

const SHORT_TIME_RE = /^(\d\d):(\d\d)(?::(\d\d))?$/;
const DT_SPLIT_RE = /[tT ]/;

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

function pickValueSchema(node) {
  const out = {};
  for (const key of VALUE_KEYWORDS) {
    if (node[key] !== undefined) {
      if (key === 'format' && isRelaxedFormat(node[key])) continue;
      out[key] = node[key];
    }
  }
  return out;
}

function formatFirstFault(fault, path) {
  const adjusted = {
    ...fault,
    instancePath: path ? `/${escapePointer(path)}` : '',
  };
  const lines = formatFaultLines([adjusted], { mode: 'pipeline' });
  return lines[0] || `${path || 'input'}: invalid value`;
}

function firstFaultFor(node, input) {
  if (input === null || input === undefined) return null;
  if (!node || typeof node !== 'object') return null;

  const valueSchema = pickValueSchema(node);
  if (Object.keys(valueSchema).length > 0) {
    try {
      const model = buildSchemaModel(valueSchema, { useDefaults: false });
      const faults = check(model, input);
      if (faults.length > 0) return faults[0];
    } catch (err) {
      const key = err?.message || String(err);
      if (node.pattern !== undefined) {
        warnOnce(`pattern:${node.pattern}`, `Invalid regex pattern: ${node.pattern}`);
      } else {
        warnOnce(`schema:${key}`, `Warning: could not validate schema (${key})`);
      }
      return null;
    }
  }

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

  return null;
}

/**
 * What a value breaks in a schema.
 *
 * @param {Object} node - The schema of the value.
 * @param {any} input - The value.
 * @param {string} [path=''] - Where the value is, for the message.
 * @returns {null|{message: string, constraint: string}} null when nothing is broken.
 */
export function violationOf(node, input, path = '') {
  const fault = firstFaultFor(node, input);
  if (!fault) return null;
  return {
    message: formatFirstFault(fault, path),
    constraint: fault.keyword,
  };
}

/**
 * The answer a prompt wants from its `validate`: true, or the message to show.
 *
 * @param {Object} node - The schema of the value.
 * @param {any} input - The value.
 * @param {string} path - Where the value is, for the message.
 * @returns {true|string}
 */
export default function checkValue(node, input, path) {
  const violation = violationOf(node, input, path);
  if (violation === null) return true;
  return violation.message;
}
