/**
 * Utility functions for validating inputs against JSON Schema constraints.
 */
import schemaCache from './schemaCache';

/**
 * Validates a string against string constraints.
 *
 * @param {string} input - The string to validate.
 * @param {Object} constraints - The constraints to validate against.
 * @param {number} [constraints.minLength] - The minimum length of the string.
 * @param {number} [constraints.maxLength] - The maximum length of the string.
 * @param {string} [constraints.pattern] - The regex pattern the string must match.
 * @returns {string|true} - True if valid, error message if invalid.
 */
export function validateString(input, constraints) {
  if (input === null || input === undefined) {
    return true; // Skip validation for null/undefined (handled by required check)
  }

  // Check cache first
  const cacheKey = schemaCache.createValidationKey(input, { type: 'string', ...constraints });
  const cachedResult = schemaCache.getValidation(cacheKey);
  if (cachedResult !== undefined) {
    return cachedResult;
  }

  const { minLength, maxLength, pattern } = constraints;

  if (minLength !== undefined && input.length < minLength) {
    const result = `Input must be at least ${minLength} characters long.`;
    schemaCache.setValidation(cacheKey, result);
    return result;
  }

  if (maxLength !== undefined && input.length > maxLength) {
    const result = `Input must be at most ${maxLength} characters long.`;
    schemaCache.setValidation(cacheKey, result);
    return result;
  }

  if (pattern !== undefined) {
    try {
      const regex = new RegExp(pattern);
      if (!regex.test(input)) {
        const result = `Input must match pattern: ${pattern}`;
        schemaCache.setValidation(cacheKey, result);
        return result;
      }
    } catch (error) {
      console.warn(`Invalid regex pattern: ${pattern}`);
    }
  }

  schemaCache.setValidation(cacheKey, true);
  return true;
}

/**
 * Validates a number against numeric constraints.
 *
 * @param {number} input - The number to validate.
 * @param {Object} constraints - The constraints to validate against.
 * @param {number} [constraints.minimum] - The minimum value.
 * @param {number} [constraints.maximum] - The maximum value.
 * @param {number} [constraints.exclusiveMinimum] - The exclusive minimum value.
 * @param {number} [constraints.exclusiveMaximum] - The exclusive maximum value.
 * @param {number} [constraints.multipleOf] - The value must be a multiple of this.
 * @returns {string|true} - True if valid, error message if invalid.
 */
export function validateNumber(input, constraints) {
  if (input === null || input === undefined) {
    return true; // Skip validation for null/undefined (handled by required check)
  }

  // Check cache first
  const cacheKey = schemaCache.createValidationKey(input, { type: 'number', ...constraints });
  const cachedResult = schemaCache.getValidation(cacheKey);
  if (cachedResult !== undefined) {
    return cachedResult;
  }

  const { minimum, maximum, exclusiveMinimum, exclusiveMaximum, multipleOf } = constraints;

  if (minimum !== undefined && input < minimum) {
    const result = `Input must be greater than or equal to ${minimum}.`;
    schemaCache.setValidation(cacheKey, result);
    return result;
  }

  if (maximum !== undefined && input > maximum) {
    const result = `Input must be less than or equal to ${maximum}.`;
    schemaCache.setValidation(cacheKey, result);
    return result;
  }

  if (exclusiveMinimum !== undefined && input <= exclusiveMinimum) {
    const result = `Input must be greater than ${exclusiveMinimum}.`;
    schemaCache.setValidation(cacheKey, result);
    return result;
  }

  if (exclusiveMaximum !== undefined && input >= exclusiveMaximum) {
    const result = `Input must be less than ${exclusiveMaximum}.`;
    schemaCache.setValidation(cacheKey, result);
    return result;
  }

  if (multipleOf !== undefined) {
    // Handle floating point precision issues
    const remainder = (input / multipleOf) % 1;
    if (remainder !== 0 && Math.abs(remainder - 1) > Number.EPSILON && Math.abs(remainder) > Number.EPSILON) {
      const result = `Input must be a multiple of ${multipleOf}.`;
      schemaCache.setValidation(cacheKey, result);
      return result;
    }
  }

  schemaCache.setValidation(cacheKey, true);
  return true;
}

/**
 * Validates an array against array constraints.
 *
 * @param {Array} input - The array to validate.
 * @param {Object} constraints - The constraints to validate against.
 * @param {number} [constraints.minItems] - The minimum number of items.
 * @param {number} [constraints.maxItems] - The maximum number of items.
 * @param {boolean} [constraints.uniqueItems] - Whether items must be unique.
 * @returns {string|true} - True if valid, error message if invalid.
 */
export function validateArray(input, constraints) {
  if (input === null || input === undefined) {
    return true; // Skip validation for null/undefined (handled by required check)
  }

  // For arrays, we don't cache the validation result because the array content might change
  // even if the array reference stays the same

  const { minItems, maxItems, uniqueItems } = constraints;

  if (minItems !== undefined && input.length < minItems) {
    return `Array must contain at least ${minItems} items.`;
  }

  if (maxItems !== undefined && input.length > maxItems) {
    return `Array must contain at most ${maxItems} items.`;
  }

  if (uniqueItems === true) {
    const uniqueValues = new Set(input.map(item => JSON.stringify(item)));
    if (uniqueValues.size !== input.length) {
      return 'Array items must be unique.';
    }
  }

  return true;
}

/**
 * Validates an object against object constraints.
 *
 * @param {Object} input - The object to validate.
 * @param {Object} constraints - The constraints to validate against.
 * @param {number} [constraints.minProperties] - The minimum number of properties.
 * @param {number} [constraints.maxProperties] - The maximum number of properties.
 * @returns {string|true} - True if valid, error message if invalid.
 */
export function validateObject(input, constraints) {
  if (input === null || input === undefined) {
    return true; // Skip validation for null/undefined (handled by required check)
  }

  // For objects, we don't cache the validation result because the object content might change
  // even if the object reference stays the same

  const { minProperties, maxProperties } = constraints;
  const propertyCount = Object.keys(input).length;

  if (minProperties !== undefined && propertyCount < minProperties) {
    return `Object must have at least ${minProperties} properties.`;
  }

  if (maxProperties !== undefined && propertyCount > maxProperties) {
    return `Object must have at most ${maxProperties} properties.`;
  }

  return true;
}

/**
 * Validates a value against format constraints.
 *
 * @param {string} input - The value to validate.
 * @param {string} format - The format to validate against.
 * @returns {string|true} - True if valid, error message if invalid.
 */
export function validateFormat(input, format) {
  if (input === null || input === undefined || format === undefined) {
    return true; // Skip validation for null/undefined or no format
  }

  // Check cache first
  const cacheKey = schemaCache.createValidationKey(input, { format });
  const cachedResult = schemaCache.getValidation(cacheKey);
  if (cachedResult !== undefined) {
    return cachedResult;
  }

  let result = true;

  switch (format) {
    case 'email':
      // Simple email validation
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input)) {
        result = 'Must be a valid email address.';
      }
      break;
    case 'uri':
    case 'url':
      try {
        new URL(input);
      } catch (error) {
        result = 'Must be a valid URL.';
      }
      break;
    case 'date':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) {
        result = 'Must be a valid date in YYYY-MM-DD format.';
      }
      break;
    case 'date-time':
      try {
        if (isNaN(Date.parse(input))) {
          result = 'Must be a valid date-time.';
        }
      } catch (error) {
        result = 'Must be a valid date-time.';
      }
      break;
    case 'time':
      if (!/^\d{2}:\d{2}(:\d{2})?$/.test(input)) {
        result = 'Must be a valid time in HH:MM or HH:MM:SS format.';
      }
      break;
    case 'ipv4':
      if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(input)) {
        result = 'Must be a valid IPv4 address.';
      }
      break;
    case 'ipv6':
      // Simple IPv6 validation (not comprehensive)
      if (!/^([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$/.test(input)) {
        result = 'Must be a valid IPv6 address.';
      }
      break;
    default:
      // For unknown formats, we don't validate
      console.warn(`Unknown format: ${format}`);
      break;
  }

  schemaCache.setValidation(cacheKey, result);
  return result;
}

/**
 * Validates a value against enum constraints.
 *
 * @param {any} input - The value to validate.
 * @param {Array} enumValues - The allowed values.
 * @returns {string|true} - True if valid, error message if invalid.
 */
export function validateEnum(input, enumValues) {
  if (input === null || input === undefined || !Array.isArray(enumValues)) {
    return true; // Skip validation for null/undefined or no enum
  }

  // Check cache first
  const cacheKey = schemaCache.createValidationKey(input, { enum: enumValues });
  const cachedResult = schemaCache.getValidation(cacheKey);
  if (cachedResult !== undefined) {
    return cachedResult;
  }

  if (!enumValues.some(value => value === input)) {
    const result = `Value must be one of: ${enumValues.join(', ')}.`;
    schemaCache.setValidation(cacheKey, result);
    return result;
  }

  schemaCache.setValidation(cacheKey, true);
  return true;
}

/**
 * Validates a value against const constraint.
 *
 * @param {any} input - The value to validate.
 * @param {any} constValue - The required constant value.
 * @returns {string|true} - True if valid, error message if invalid.
 */
export function validateConst(input, constValue) {
  if (input === null || input === undefined || constValue === undefined) {
    return true; // Skip validation for null/undefined or no const
  }

  // Check cache first
  const cacheKey = schemaCache.createValidationKey(input, { const: constValue });
  const cachedResult = schemaCache.getValidation(cacheKey);
  if (cachedResult !== undefined) {
    return cachedResult;
  }

  if (input !== constValue) {
    const result = `Value must be exactly: ${constValue}.`;
    schemaCache.setValidation(cacheKey, result);
    return result;
  }

  schemaCache.setValidation(cacheKey, true);
  return true;
}

/**
 * Validates a value against multiple types.
 *
 * @param {any} input - The value to validate.
 * @param {string|Array<string>} types - The allowed types.
 * @returns {string|true} - True if valid, error message if invalid.
 */
export function validateType(input, types) {
  if (input === null || input === undefined) {
    return true; // Skip validation for null/undefined (handled by required check)
  }

  if (!types) {
    return true; // No type constraint
  }

  // Check cache first
  const cacheKey = schemaCache.createValidationKey(input, { type: types });
  const cachedResult = schemaCache.getValidation(cacheKey);
  if (cachedResult !== undefined) {
    return cachedResult;
  }

  const typeArray = Array.isArray(types) ? types : [types];

  // Check if the input matches any of the allowed types
  const isValid = typeArray.some(type => {
    switch (type) {
      case 'string':
        return typeof input === 'string';
      case 'number':
        return typeof input === 'number' && !isNaN(input);
      case 'integer':
        return typeof input === 'number' && !isNaN(input) && Number.isInteger(input);
      case 'boolean':
        return typeof input === 'boolean';
      case 'array':
        return Array.isArray(input);
      case 'object':
        return typeof input === 'object' && input !== null && !Array.isArray(input);
      case 'null':
        return input === null;
      default:
        console.warn(`Unknown type: ${type}`);
        return false;
    }
  });

  if (!isValid) {
    const result = `Value must be of type: ${typeArray.join(' or ')}.`;
    schemaCache.setValidation(cacheKey, result);
    return result;
  }

  schemaCache.setValidation(cacheKey, true);
  return true;
}
