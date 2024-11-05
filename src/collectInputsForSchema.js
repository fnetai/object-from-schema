import processAnyOf from "./processAnyOf";
import processOneOf from './processOneOf';
import processSchemaProperty from "./processSchemaProperty";
import processArrayItems from "./processArrayItems";

/**
 * Recursively collects user inputs based on the provided schema.
 * Supports nested objects, arrays, default values, optional fields, oneOf, anyOf, allOf.
 * Uses `ref` values if provided for default inputs. If the value is `undefined`, it will return `null`.
 * 
 * @param {Object} node - JSON Schema object to base the prompts on.
 * @param {string} path - Current path in the schema (for nested objects).
 * @param {Array<string>} requiredFields - List of required fields for the current schema.
 * @param {Object} refObject - The reference object to use for default values (if available).
 * @returns {Promise<Object>} The collected input as an object.
 */
export default async function collectInputsForSchema(node, path = '', requiredFields = [], refObject = {}, { rootSchema } = {}) {
  // Initialize the object with any default values provided in refObject
  const obj = { ...refObject };  

  // First, handle `oneOf` if it exists, as only one schema option should be valid
  if (node.oneOf) {
    const selectedOneOf = await processOneOf(node, path, obj, { rootSchema });
    if (selectedOneOf) {
      Object.assign(obj, selectedOneOf); // Merge the selected schema properties into obj
      return obj; // Return immediately after selecting one option, as this schema is exclusive
    }
  }

  // Next, handle `anyOf`, allowing multiple schema options to be valid
  if (node.anyOf) {
    const selectedAnyOf = await processAnyOf(node, path, obj, { rootSchema });
    if (selectedAnyOf) {
      Object.assign(obj, selectedAnyOf); // Merge properties of all selected schemas into obj
    }
  }

  // Process `allOf`, which requires that all sub-schemas be valid
  if (node.allOf) {
    for (const subSchema of node.allOf) {
      const collectedSubSchema = await collectInputsForSchema(subSchema, path, subSchema.required || [], obj, { rootSchema });
      Object.assign(obj, collectedSubSchema); // Merge properties from each sub-schema
    }
  }

  // Now, process `properties` after handling the main schema options above
  if (node.properties) {
    for (const [key, value] of Object.entries(node.properties)) {
      // Collect input for each property using processSchemaProperty function
      obj[key] = await processSchemaProperty(key, value, path, requiredFields, obj[key], { rootSchema });
      
      // If the collected value is undefined, set it to null for consistency
      if (obj[key] === undefined) {
        obj[key] = null;
      }
    }
  }

  // Finally, process arrays if the type is 'array' and `items` is defined in the schema
  if (node.type === 'array' && node.items) {
    obj[path.trim()] = await processArrayItems(node.items, path, { rootSchema });
  }

  return obj;
}