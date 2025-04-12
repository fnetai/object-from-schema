import fnetPrompt from '@fnet/prompt';

import processAnyOf from "./processAnyOf";
import processOneOf from './processOneOf';
import collectInputsForSchema from "./collectInputsForSchema";
import getPromptType from "./getPromptType";
import processArrayItems from "./processArrayItems";
import resolveRef from "./resolveRef";
import PromptManager from "./promptManager";
import { formatError, handleValidationError } from "./errorHandler";
import {
  validateString,
  validateNumber,
  validateArray,
  validateObject,
  validateFormat,
  validateEnum,
  validateConst,
  validateType
} from './validators';

// Create a global prompt manager instance
const promptManager = new PromptManager();

/**
 * Process a single schema property and collect the corresponding user input.
 * Uses values from refObject as defaults if available.
 * Handles oneOf, anyOf, allOf, and $ref if present in the value.
 *
 * @param {string} key - Property key in the schema.
 * @param {Object} value - Schema property object.
 * @param {string} path - Current path in the schema (for nested objects).
 * @param {Array<string>} requiredFields - List of required fields for the current schema.
 * @param {any} existingValue - The value from the refObject to be used as default (if available).
 * @param {Object} rootSchema - The root schema to resolve $refs.
 * @returns {Promise<any>} The collected or defaulted user input for the property.
 */
export default async function processSchemaProperty (key, node, path, requiredFields, existingValue, { rootSchema } = {}){
  const fullPath = `${path}${key}`;
  const isRequired = requiredFields.includes(key);
  const defaultValue = node.default;
  const hasDefault = defaultValue !== undefined;

  // If the property has a $ref, resolve it
  if (node.$ref) {
    try {
      node = await resolveRef(node.$ref, rootSchema);
    } catch (error) {
      const formattedError = formatError(error, {
        context: 'Reference Resolution',
        path: fullPath
      });
      console.error(formattedError);
      throw new Error(formattedError);
    }
  }

  // If existingValue is provided, use it as the initial value
  const initialValue = existingValue !== undefined ? existingValue : (hasDefault ? defaultValue : undefined);

  // Handle nested objects
  if (node.type === 'object') {
    const nextRequiredFields = node.required || [];
    return await collectInputsForSchema(node, `${fullPath}.`, nextRequiredFields, existingValue || {}, { rootSchema });
  }

  // Handle arrays
  if (node.type === 'array' && node.items) {
    return await processArrayItems(node.items, fullPath, {
      rootSchema,
      arraySchema: {
        minItems: node.minItems,
        maxItems: node.maxItems,
        uniqueItems: node.uniqueItems
      }
    });
  }

  // Handle oneOf in value
  if (node.oneOf) {
    return await processOneOf(node, fullPath, existingValue || {}, { rootSchema });
  }

  // Handle anyOf in value
  if (node.anyOf) {
    return await processAnyOf(node, fullPath, existingValue || {}, { rootSchema });
  }

  // Handle allOf in value
  if (node.allOf) {
    let combinedResult = {};
    for (const subSchema of node.allOf) {
      const collectedSubSchema = await collectInputsForSchema(subSchema, `${fullPath}.`, subSchema.required || [], existingValue || {}, { rootSchema });
      Object.assign(combinedResult, collectedSubSchema);
    }
    return combinedResult;
  }

  // Determine the prompt type based on schema properties
  let promptType = getPromptType(node.type, node.subtype);

  // Use select type for enum values
  if (node.enum) {
    promptType = 'select';
  }

  // Create a validation function that combines all applicable validators
  const validateInput = (input) => {
    // Required field validation
    if (isRequired && (input === null || input === undefined || input === '')) {
      return 'This field is required.';
    }
    if (typeof input === 'string' && isRequired && input.trim() === '') {
      return 'This field is required.';
    }

    // Type validation
    const typeValidation = validateType(input, node.type);
    if (typeValidation !== true) {
      return handleValidationError(typeValidation, {
        path: fullPath,
        value: input,
        constraint: `type: ${Array.isArray(node.type) ? node.type.join(', ') : node.type}`
      });
    }

    // Format validation for strings
    if (node.format && typeof input === 'string') {
      const formatValidation = validateFormat(input, node.format);
      if (formatValidation !== true) {
        return handleValidationError(formatValidation, {
          path: fullPath,
          value: input,
          constraint: `format: ${node.format}`
        });
      }
    }

    // String-specific validations
    if (node.type === 'string' && typeof input === 'string') {
      const stringValidation = validateString(input, {
        minLength: node.minLength,
        maxLength: node.maxLength,
        pattern: node.pattern
      });
      if (stringValidation !== true) {
        return handleValidationError(stringValidation, {
          path: fullPath,
          value: input,
          constraint: `string constraints: ${JSON.stringify({
            minLength: node.minLength,
            maxLength: node.maxLength,
            pattern: node.pattern
          })}`
        });
      }
    }

    // Number-specific validations
    if ((node.type === 'number' || node.type === 'integer') && typeof input === 'number') {
      const numberValidation = validateNumber(input, {
        minimum: node.minimum,
        maximum: node.maximum,
        exclusiveMinimum: node.exclusiveMinimum,
        exclusiveMaximum: node.exclusiveMaximum,
        multipleOf: node.multipleOf
      });
      if (numberValidation !== true) {
        return handleValidationError(numberValidation, {
          path: fullPath,
          value: input,
          constraint: `numeric constraints: ${JSON.stringify({
            minimum: node.minimum,
            maximum: node.maximum,
            exclusiveMinimum: node.exclusiveMinimum,
            exclusiveMaximum: node.exclusiveMaximum,
            multipleOf: node.multipleOf
          })}`
        });
      }
    }

    // Enum validation
    if (node.enum) {
      const enumValidation = validateEnum(input, node.enum);
      if (enumValidation !== true) {
        return handleValidationError(enumValidation, {
          path: fullPath,
          value: input,
          constraint: `enum: [${node.enum.map(v => JSON.stringify(v)).join(', ')}]`
        });
      }
    }

    // Const validation
    if (node.const !== undefined) {
      const constValidation = validateConst(input, node.const);
      if (constValidation !== true) {
        return handleValidationError(constValidation, {
          path: fullPath,
          value: input,
          constraint: `const: ${JSON.stringify(node.const)}`
        });
      }
    }

    return true;
  };

  // Prepare choices for enum if applicable
  let choices;
  if (node.enum) {
    choices = node.enum.map(value => ({
      name: value.toString(),
      value: value,
      message: value.toString() // Display value
    }));
  }

  // Handle primitive types
  const promptConfig = {
    type: promptType,
    name: key,
    message: `${node.description || `Enter the value for ${fullPath}:`}${isRequired ? ' (required)' : ''}${initialValue !== undefined ? ` [Current: ${initialValue}]` : ''}`,
    initial: initialValue,
    validate: validateInput,
    required: isRequired
  };

  // Add choices if enum is defined
  if (choices) {
    promptConfig.choices = choices;

    // For select prompts, find the initial value in choices
    if (promptType === 'select' && initialValue !== undefined) {
      const initialChoice = choices.findIndex(choice => choice.value === initialValue);
      if (initialChoice !== -1) {
        promptConfig.initial = initialChoice;
      }
    }
  }

  // Use the prompt manager for interactive navigation
  promptManager.addPrompt(promptConfig);
  const results = await promptManager.run();
  promptManager.reset(); // Reset for the next use

  return results[key] !== '' ? results[key] : initialValue;
}