import collectInputsForSchema from "./collectInputsForSchema";

/**
 * Process conditional schemas (if/then/else) in a JSON schema.
 * 
 * @param {Object} schema - The schema containing if/then/else.
 * @param {string} path - The current path in the schema.
 * @param {Object} data - The current data object to evaluate against the condition.
 * @param {Object} options - Additional options.
 * @param {Object} options.rootSchema - The root schema to resolve $refs.
 * @returns {Promise<Object>} The collected data based on the condition.
 */
export default async function processConditional(schema, path, data, { rootSchema }) {
  // If there's no if/then/else, return the data as is
  if (!schema.if || (!schema.then && !schema.else)) {
    return data;
  }

  // Evaluate the condition against the data
  const conditionMet = evaluateCondition(schema.if, data);

  // If condition is met, process the 'then' schema
  if (conditionMet && schema.then) {
    const thenResult = await collectInputsForSchema(
      schema.then,
      path,
      schema.then.required || [],
      data,
      { rootSchema }
    );
    return { ...data, ...thenResult };
  }
  
  // If condition is not met, process the 'else' schema
  if (!conditionMet && schema.else) {
    const elseResult = await collectInputsForSchema(
      schema.else,
      path,
      schema.else.required || [],
      data,
      { rootSchema }
    );
    return { ...data, ...elseResult };
  }

  // If no matching branch or no branch provided, return the data as is
  return data;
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
