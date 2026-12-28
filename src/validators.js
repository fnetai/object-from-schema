import { buildSchemaModel, check, formatFaultLines } from '@fnet/schema';

/**
 * Collection constraint helpers backed by `@fnet/schema`.
 */

function checkCollection(schema, input) {
  const model = buildSchemaModel(schema, { useDefaults: false });
  const faults = check(model, input);
  if (faults.length === 0) return true;
  const lines = formatFaultLines([faults[0]], { mode: 'pipeline', value: input });
  return lines[0] || 'input: invalid value';
}

/**
 * Validates an array against array constraints (`minItems`, `maxItems`, `uniqueItems`).
 *
 * @param {Array} input - The array to validate.
 * @param {Object} constraints - The constraints to validate against.
 * @returns {string|true} - True if valid, error message if invalid.
 */
export function validateArray(input, constraints) {
  if (input === null || input === undefined) {
    return true;
  }
  const schema = { type: 'array' };
  if (constraints.minItems !== undefined) schema.minItems = constraints.minItems;
  if (constraints.maxItems !== undefined) schema.maxItems = constraints.maxItems;
  if (constraints.uniqueItems !== undefined) schema.uniqueItems = constraints.uniqueItems;
  return checkCollection(schema, input);
}

/**
 * Validates an object against object constraints (`minProperties`, `maxProperties`).
 *
 * @param {Object} input - The object to validate.
 * @param {Object} constraints - The constraints to validate against.
 * @returns {string|true} - True if valid, error message if invalid.
 */
export function validateObject(input, constraints) {
  if (input === null || input === undefined) {
    return true;
  }
  const schema = { type: 'object' };
  if (constraints.minProperties !== undefined) schema.minProperties = constraints.minProperties;
  if (constraints.maxProperties !== undefined) schema.maxProperties = constraints.maxProperties;
  return checkCollection(schema, input);
}
