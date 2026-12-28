import collectInputsForSchema from "./collectInputsForSchema";
import processSchemaProperty from "./processSchemaProperty";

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
  const branchNamed = new Set();
  const conds = Array.isArray(schema?.allOf)
    ? schema.allOf.filter((s) => s && typeof s === 'object' && s.if)
    : [];
  for (const sub of conds) {
    for (const name of namesOf(sub.if)) ifRead.add(name);
    for (const name of namesOf(sub.then)) branchNamed.add(name);
    for (const name of namesOf(sub.else)) branchNamed.add(name);
  }
  const required = new Set(requiredFields);
  const deferred = new Set();
  for (const name of branchNamed) {
    if (!ifRead.has(name) && !required.has(name)) deferred.add(name);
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
  if (!schema.if || (!schema.then && !schema.else) || !schema.properties) return [];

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
export default async function processConditional(schema, path, data, { rootSchema, deferred = [], requiredFields = [] }) {
  // If there's no if/then/else, return the data as is
  if (!schema.if || (!schema.then && !schema.else)) {
    return data;
  }

  // Evaluate the condition against the data
  const conditionMet = evaluateCondition(schema.if, data);
  const branch = conditionMet ? schema.then : schema.else;

  let result = data;
  if (branch !== null && typeof branch === 'object') {
    const asked = branchWithBase(schema, branch, { deferred, data });
    const branchRequired = [...requiredFields.filter(name => namesOf(branch).includes(name)), ...(branch.required || [])];
    const branchResult = await collectInputsForSchema(asked, path, branchRequired, data, { rootSchema });
    result = { ...data, ...branchResult };
  }

  // What the branch did not name is still a property of the schema.
  const left = deferred.filter(name => !namesOf(branch).includes(name));
  for (const name of left) {
    const value = await processSchemaProperty(name, schema.properties[name], path, requiredFields, result[name], { rootSchema });
    result[name] = value === undefined ? null : value;
  }

  return result;
}

/**
 * Evaluate a condition schema against data.
 * This is a simplified implementation that checks if the data matches the properties in the condition.
 * 
 * @param {Object} condition - The condition schema to evaluate.
 * @param {Object} data - The data to evaluate against.
 * @returns {boolean} Whether the condition is met.
 */
function evaluateCondition(condition, data) {
  // If condition has properties, check if data matches those properties
  if (condition.properties) {
    for (const [key, value] of Object.entries(condition.properties)) {
      // Check for const value
      if (value.const !== undefined) {
        if (data[key] !== value.const) {
          return false;
        }
      }
      
      // Check for enum values
      if (value.enum) {
        if (!value.enum.includes(data[key])) {
          return false;
        }
      }
      
      // Check for type
      if (value.type) {
        const type = Array.isArray(value.type) ? value.type : [value.type];
        
        // Check if the data type matches any of the allowed types
        const typeMatches = type.some(t => {
          switch (t) {
            case 'string': return typeof data[key] === 'string';
            case 'number': return typeof data[key] === 'number' && !isNaN(data[key]);
            case 'integer': return typeof data[key] === 'number' && !isNaN(data[key]) && Number.isInteger(data[key]);
            case 'boolean': return typeof data[key] === 'boolean';
            case 'array': return Array.isArray(data[key]);
            case 'object': return typeof data[key] === 'object' && data[key] !== null && !Array.isArray(data[key]);
            case 'null': return data[key] === null;
            default: return false;
          }
        });
        
        if (!typeMatches) {
          return false;
        }
      }
    }
  }
  
  // If condition has required fields, check if they exist in the data
  if (condition.required) {
    for (const field of condition.required) {
      if (data[field] === undefined) {
        return false;
      }
    }
  }
  
  // If we've made it this far, the condition is met
  return true;
}
