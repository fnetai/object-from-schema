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
 * @param {Object} value - Schema property object.
 * @param {string} path - Current path in the schema (for nested objects).
 * @param {Array<string>} requiredFields - List of required fields for the current schema.
 * @param {any} existingValue - The value from the `refObject` to be used as default (if available).
 * @param {Object} rootSchema - The root schema to resolve $refs.
 * @returns {Promise<any>} The collected or defaulted user input for the property.
 */
export default async function processSchemaProperty(key, value, path, requiredFields, existingValue, rootSchema) {
  const fullPath = `${path}${key}`;
  const isRequired = requiredFields.includes(key);
  const defaultValue = value.default;
  const hasDefault = defaultValue !== undefined;

  // If the property has a $ref, resolve it from $defs in the root schema
  if (value.$ref) {
    const refPath = value.$ref.replace('#/$defs/', '');
    value = rootSchema.$defs[refPath];
    if (!value) {
      throw new Error(`Reference ${value.$ref} not found in $defs.`);
    }
  }

  // If existingValue is provided, use it as the initial value
  const initialValue = existingValue !== undefined ? existingValue : (hasDefault ? defaultValue : undefined);

  // Handle nested objects
  if (value.type === 'object') {
    const nextRequiredFields = value.required || [];
    return await collectInputsForSchema(value, `${fullPath}.`, nextRequiredFields, existingValue || {}, rootSchema);
  }

  // Handle arrays
  if (value.type === 'array' && value.items) {
    return await processArrayItems(value.items, fullPath, rootSchema);
  }

  // Handle oneOf in value
  if (value.oneOf) {
    return await processOneOf(value, fullPath, existingValue || {}, rootSchema);
  }

  // Handle anyOf in value
  if (value.anyOf) {
    return await processAnyOf(value, fullPath, existingValue || {}, rootSchema);
  }

  // Handle allOf in value
  if (value.allOf) {
    let combinedResult = {};
    for (const subSchema of value.allOf) {
      const collectedSubSchema = await collectInputsForSchema(subSchema, `${fullPath}.`, subSchema.required || [], existingValue || {}, rootSchema);
      Object.assign(combinedResult, collectedSubSchema);
    }
    return combinedResult;
  }

  const promptType = getPromptType(value.type, value.subtype);

  // Handle primitive types
  const answer = await fnetPrompt([
    {
      type: promptType,
      name: key,
      message: `${value.description || `Enter the value for ${fullPath}:`}${isRequired ? ' (required)' : ''}${initialValue !== undefined ? ` [Current: ${initialValue}]` : ''}`,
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

  return answer[key] !== '' ? answer[key] : initialValue;
}