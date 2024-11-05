import fnetPrompt from '@fnet/prompt';
import processAnyOf from "./processAnyOf";
import processOneOf from './processOneOf';
import collectInputsForSchema from "./collectInputsForSchema";
import getPromptType from "./getPromptType";
import processArrayItems from "./processArrayItems";

/**
 * Process a single schema property and collect the corresponding user input.
 * Uses values from `refObject` as defaults if available.
 * Handles `oneOf`, `anyOf`, `allOf`, and `$ref` if present in the value.
 * 
 * @param {string} key - Property key in the schema.
 * @param {Object} node - Schema property object.
 * @param {string} path - Current path in the schema (for nested objects).
 * @param {Array<string>} requiredFields - List of required fields for the current schema.
 * @param {any} existingValue - The value from the `refObject` to be used as default (if available).
 * @param {Object} rootSchema - The root schema to resolve $refs.
 * @returns {Promise<any>} The collected or defaulted user input for the property.
 */
export default async function processSchemaProperty (key, node, path, requiredFields, existingValue, { rootSchema } = {}) {
  const fullPath = `${path}${key}`; // Construct the full path for the property
  const isRequired = requiredFields.includes(key); // Check if the field is required
  const defaultValue = node.default;
  const hasDefault = defaultValue !== undefined;

  // Step 1: Resolve $ref, if present, by replacing node with the referenced schema from rootSchema
  if (node.$ref) {
    const refPath = node.$ref.replace('#/$defs/', '');
    node = rootSchema.$defs[refPath];
    if (!node) {
      throw new Error(`Reference ${node.$ref} not found in $defs.`);
    }
  }

  // Step 2: Handle oneOf, anyOf, and allOf before processing properties
  // Handle `oneOf` by selecting a single valid option from the provided schemas
  if (node.oneOf) {
    return await processOneOf(node, fullPath, existingValue || {}, { rootSchema });
  }

  // Handle `anyOf` by allowing multiple selections from the provided schemas
  if (node.anyOf) {
    return await processAnyOf(node, fullPath, existingValue || {}, rootSchema);
  }

  // Handle `allOf` by merging results from each sub-schema
  if (node.allOf) {
    let combinedResult = {};
    for (const subSchema of node.allOf) {
      const collectedSubSchema = await collectInputsForSchema(subSchema, `${fullPath}.`, subSchema.required || [], existingValue || {}, {rootSchema});
      Object.assign(combinedResult, collectedSubSchema);
    }
    return combinedResult;
  }

  // Step 3: Process nested objects (if type is 'object')
  if (node.type === 'object') {
    const nextRequiredFields = node.required || [];
    return await collectInputsForSchema(node, `${fullPath}.`, nextRequiredFields, existingValue || {}, rootSchema);
  }

  // Step 4: Process arrays (if type is 'array')
  if (node.type === 'array' && node.items) {
    return await processArrayItems(node.items, fullPath, { rootSchema });
  }

  // Step 5: For primitive types, prompt the user for input
  const promptType = getPromptType(node.type, node.subtype);
  const initialValue = existingValue !== undefined ? existingValue : (hasDefault ? defaultValue : undefined);

  const answer = await fnetPrompt([
    {
      type: promptType,
      name: key,
      message: `${node.description || `Enter the value for ${fullPath}:`}${isRequired ? ' (required)' : ''}${initialValue !== undefined ? ` [Current: ${initialValue}]` : ''}`,
      initial: initialValue,
      validate: (input) => {
        if (isRequired && (input === null || input === undefined || input === '')) {
          return 'This field is required.';
        }
        if (typeof input === 'string' && isRequired && input.trim() === '') {
          return 'This field is required.';
        }
        return true;
      },
    }
  ]);

  // Return the collected input, or fallback to the initial value if input is empty
  return answer[key] !== '' ? answer[key] : initialValue;
}