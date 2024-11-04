import processAnyOf from "./processAnyOf";
import processOneOf from './processOneOf';
import processSchemaProperty from "./processSchemaProperty";
import processArrayItems from "./processArrayItems";

/**
 * Recursively collects user inputs based on the provided schema.
 * Supports nested objects, arrays, default values, optional fields, oneOf, anyOf, allOf.
 * Uses `ref` values if provided for default inputs. If the value is `undefined`, it will return `null`.
 * 
 * @param {Object} schema - JSON Schema object to base the prompts on.
 * @param {string} path - Current path in the schema (for nested objects).
 * @param {Array<string>} requiredFields - List of required fields for the current schema.
 * @param {Object} refObject - The reference object to use for default values (if available).
 * @returns {Promise<Object>} The collected input as an object.
 */
export default async function collectInputsForSchema(schema, path = '', requiredFields = [], refObject = {}) {
  const obj = { ...refObject };  // Start with the refObject if available

  // Process schema properties
  if (schema.properties) {
    for (const [key, value] of Object.entries(schema.properties)) {
      obj[key] = await processSchemaProperty(key, value, path, requiredFields, obj[key], schema);
      if (obj[key] === undefined) {
        obj[key] = null;  // Convert undefined to null
      }
    }
  }

  // Process schema arrays (`items` support)
  if (schema.type === 'array' && schema.items) {
    obj[path.trim()] = await processArrayItems(schema.items, path);
  }

  // Process schema oneOf
  if (schema.oneOf) {
    const selectedOneOf = await processOneOf(schema, path, obj);
    if (selectedOneOf) {
      Object.assign(obj, selectedOneOf);
    }
  }

  // Process schema anyOf
  if (schema.anyOf) {
    const selectedAnyOf = await processAnyOf(schema, path, obj);
    if (selectedAnyOf) {
      Object.assign(obj, selectedAnyOf);
    }
  }

  // Process schema allOf
  if (schema.allOf) {
    for (const subSchema of schema.allOf) {
      const collectedSubSchema = await collectInputsForSchema(subSchema, path, subSchema.required || [], obj);
      Object.assign(obj, collectedSubSchema);
    }
  }

  return obj;
}