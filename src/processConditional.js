import { check } from '@fnet/schema';
import collectInputsForSchema from "./collectInputsForSchema";
import processSchemaProperty from "./processSchemaProperty";
import { buildSafeModel, checkPlainPatterns, warnOnce } from './checkValue';
import { OMIT_VALUE } from './ask';
import { allowsNull } from './xPrompt';

export const namesOf = (branch) => branch !== null && typeof branch === 'object'
  ? [...(branch.required || []), ...Object.keys(branch.properties || {})]
  : [];

/**
 * Partition an object's properties when `allOf` contains `if` / `then` / `else` subschemas.
 *
 * - Group 1 (read by an `if`): asked in the first walk, required or not.
 * - Group 2 (named only by `then` / `else` and not required by the schema): deferred until a
 *   matching branch names them.
 * - Group 3 (named by none of them): ordinary properties asked in the first walk.
 *
 * @param {Object} schema - The object schema.
 * @param {Array<string>} [requiredFields] - Required property names for the object.
 * @returns {{ ifRead: Set<string>, deferred: Set<string> }}
 */
export function allOfConditionalState(schema, requiredFields = []) {
  const ifRead = new Set();
  const deferred = new Set();
  const required = new Set(requiredFields);
  const conds = Array.isArray(schema?.allOf)
    ? schema.allOf.filter((s) => s && typeof s === 'object' && s.if !== undefined)
    : [];
  for (const sub of conds) {
    const ownIf = new Set(namesOf(sub.if));
    for (const name of ownIf) ifRead.add(name);
    for (const name of [...namesOf(sub.then), ...namesOf(sub.else)]) {
      if (!ownIf.has(name) && !required.has(name)) deferred.add(name);
    }
  }
  return { ifRead, deferred };
}

/**
 * The properties of the schema that `then` or `else` decide about: the ones they name, by
 * `required` or by `properties`. They are asked after the condition is known, so that the
 * branch that holds can say whether they are required and add to what they are.
 *
 * A property the `if` reads is not one of them: it has to be answered first.
 *
 * @param {Object} schema - The schema containing if/then/else.
 * @returns {Array<string>} The names, in the order of the schema's properties.
 */
export function conditionalProperties(schema) {
  if (schema.if === undefined || (!schema.then && !schema.else) || !schema.properties) return [];

  const read = namesOf(schema.if);
  const named = new Set([...namesOf(schema.then), ...namesOf(schema.else)]);
  return Object.keys(schema.properties).filter(name => named.has(name) && !read.includes(name));
}

// A branch as it is asked: a property it names takes what the schema says about it, and what
// the branch says on top. `then: { required: [zip] }` has no properties of its own, so
// without this there would be nothing to ask.
//
// A property that the branch only requires, and that already has its answer (the `if` reads
// it, so it was asked before), is not asked a second time.
function branchWithBase(schema, branch, { deferred, data }) {
  const base = schema.properties || {};
  const own = branch.properties || {};
  const named = new Set(namesOf(branch));
  const answered = (name) => data[name] !== undefined && data[name] !== null && data[name] !== '';

  const properties = {};
  for (const name of Object.keys(base)) {
    if (!named.has(name)) continue;
    if (Object.hasOwn(own, name) || deferred.includes(name) || !answered(name)) {
      properties[name] = { ...base[name], ...own[name] };
    }
  }
  for (const [name, value] of Object.entries(own)) {
    if (!Object.hasOwn(base, name)) properties[name] = value;
  }

  return Object.keys(properties).length > 0 ? { ...branch, properties } : branch;
}

/**
 * Process conditional schemas (if/then/else) in a JSON schema.
 *
 * @param {Object} schema - The schema containing if/then/else.
 * @param {string} path - The current path in the schema.
 * @param {Object} data - The current data object to evaluate against the condition.
 * @param {Object} options - Additional options.
 * @param {Object} options.rootSchema - The root schema to resolve $refs.
 * @param {Array<string>} [options.deferred] - Properties of the schema that were left for
 *   the branch (see conditionalProperties); the ones the branch does not name are asked here
 *   as the schema has them.
 * @param {Array<string>} [options.requiredFields] - The required fields of the schema.
 * @returns {Promise<Object>} The collected data based on the condition.
 */
export default async function processConditional(schema, path, data, { rootSchema, session, deferred = [], requiredFields = [] }) {
  // If there's no if/then/else, return the data as is
  if (schema.if === undefined || (!schema.then && !schema.else)) {
    return data;
  }

  // Evaluate the condition against the data
  const conditionMet = conditionHolds(schema.if, data, { rootSchema });
  const branch = conditionMet ? schema.then : schema.else;

  let result = data;
  if (branch !== null && typeof branch === 'object') {
    const asked = branchWithBase(schema, branch, { deferred, data });
    const branchRequired = [...requiredFields.filter(name => namesOf(branch).includes(name)), ...(branch.required || [])];
    const branchResult = await collectInputsForSchema(asked, path, branchRequired, data, { rootSchema, session });
    if (branchResult && typeof branchResult === 'object' && !Array.isArray(branchResult)) {
      result = branchResult;
    }
  }

  // What the branch did not name is still a property of the schema.
  const left = deferred.filter(name => !namesOf(branch).includes(name));
  for (const name of left) {
    const propSchema = schema.properties[name];
    const value = await processSchemaProperty(name, propSchema, path, requiredFields, result[name], { rootSchema, session });
    if (value === OMIT_VALUE || value === undefined) {
      if (allowsNull(propSchema)) {
        result[name] = null;
      } else {
        delete result[name];
      }
    } else {
      result[name] = value;
    }
  }

  return result;
}

function admitsNull(subSchema) {
  if (!subSchema || typeof subSchema !== 'object') return false;
  if (subSchema.const === null) return true;
  if (Array.isArray(subSchema.enum) && subSchema.enum.includes(null)) return true;
  if (subSchema.type === 'null') return true;
  if (Array.isArray(subSchema.type) && subSchema.type.includes('null')) return true;
  if (subSchema.nullable === true) return true;
  return false;
}

/**
 * Evaluate a JSON Schema `if` condition against collected `data` using `@fnet/schema`.
 *
 * Keeps one deliberate difference from JSON Schema 2020-12: a property named by `if` that has
 * no answer (absent or `undefined`, or `null` unless the condition admits `null`) makes the
 * condition NOT hold.
 *
 * @param {Object} condition - The condition schema to evaluate.
 * @param {Object} data - The data collected so far.
 * @returns {boolean} Whether the condition holds.
 */
export function conditionHolds(condition, data, { rootSchema } = {}) {
  if (condition === true) return true;
  if (condition === false) return false;
  if (!condition || typeof condition !== 'object') return false;
  const obj = data && typeof data === 'object' ? data : {};

  // Strip unanswered keys (undefined, or null unless the condition admits null) so both
  // absent-property checks and `not: { required: [...] }` treat unanswered fields as absent.
  const cleaned = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (v === null && !admitsNull(condition.properties?.[k])) continue;
    cleaned[k] = v;
  }

  if (condition.properties && typeof condition.properties === 'object') {
    for (const [key, propSchema] of Object.entries(condition.properties)) {
      if (!Object.hasOwn(cleaned, key)) return false;
    }
  }
  if (Array.isArray(condition.required)) {
    for (const key of condition.required) {
      if (!Object.hasOwn(cleaned, key)) return false;
    }
  }

  const { model, empty, plainPatterns } = buildSafeModel(condition, rootSchema, { pickValueOnly: false, topLevelValue: false });
  if (empty) return true;
  if (model) {
    try {
      if (check(model, cleaned).length > 0) return false;
    } catch (err) {
      const msg = err?.message || String(err);
      warnOnce(`condition:${msg}`, `Warning: could not evaluate condition schema (${msg})`);
      return false;
    }
  }
  return checkPlainPatterns(plainPatterns, cleaned) === null;
}
