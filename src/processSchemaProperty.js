import fnetPrompt from '@fnet/prompt';

import processAnyOf from "./processAnyOf";
import processOneOf from './processOneOf';
import collectInputsForSchema from "./collectInputsForSchema";
import getPromptType from "./getPromptType";
import processArrayItems from "./processArrayItems";
import resolveRef from "./resolveRef";
import PromptManager from "./promptManager";
import { formatError } from "./errorHandler";
import checkValue from './checkValue';
import { hasEntries } from './processEntries';
import { valueOfChoice, memberOfEnum } from './choiceValue';

// Create a global prompt manager instance
const promptManager = new PromptManager();

// The name of a question is where its answer is kept, and a dot in it is read as a path: the
// answer of a property called `a.b` would be kept as `{ a: { b } }` and not found again. The
// key of a property is therefore not used as the name of its question.
const PROMPT_NAME = 'value';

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

  // A const has one possible value: there is nothing to ask.
  if (node.const !== undefined) {
    return node.const;
  }

  // If existingValue is provided, use it as the initial value
  const initialValue = existingValue !== undefined ? existingValue : (hasDefault ? defaultValue : undefined);

  // Handle nested objects, and a map that does not say it is one
  if (node.type === 'object' || (node.type === undefined && hasEntries(node))) {
    const nextRequiredFields = node.required || [];
    return await collectInputsForSchema(node, `${fullPath}.`, nextRequiredFields, existingValue || {}, { rootSchema });
  }

  // Handle arrays
  if (node.type === 'array' && node.items) {
    // Check if the array has an x-prompt attribute with type multiselect
    if (node['x-prompt'] && node['x-prompt'].type === 'multiselect' && node['x-prompt'].choices) {
      // Use multiselect prompt
      const promptConfig = {
        type: 'multiselect',
        name: PROMPT_NAME,
        message: node['x-prompt'].message || `Select items for ${fullPath}:`,
        choices: node['x-prompt'].choices,
        ...(node['x-prompt'].hint ? { hint: node['x-prompt'].hint } : {}),
        ...(node['x-prompt'].prefix ? { prefix: node['x-prompt'].prefix } : {}),
        ...(node['x-prompt'].footer ? { footer: node['x-prompt'].footer } : {}),
      };

      const answer = await fnetPrompt([promptConfig]);
      return valueOfChoice(node['x-prompt'].choices, answer[PROMPT_NAME] || []);
    } else {
      // Use standard array processing
      return await processArrayItems(node.items, fullPath, {
        rootSchema,
        arraySchema: {
          minItems: node.minItems,
          maxItems: node.maxItems,
          uniqueItems: node.uniqueItems,
          description: node.description,
          title: node.title
        }
      });
    }
  }

  // An array given by position (prefixItems): one question for each place.
  if (node.type === 'array' && Array.isArray(node.prefixItems)) {
    const tuple = [];
    for (let index = 0; index < node.prefixItems.length; index++) {
      const itemKey = `${key}[${index}]`;
      const existingItem = Array.isArray(existingValue) ? existingValue[index] : undefined;
      tuple.push(await processSchemaProperty(itemKey, node.prefixItems[index], path, [itemKey], existingItem, { rootSchema }));
    }
    return tuple;
  }

  // An array that says nothing about its items: they are asked as texts.
  if (node.type === 'array') {
    return await processArrayItems({ type: 'string' }, fullPath, {
      rootSchema,
      arraySchema: {
        minItems: node.minItems,
        maxItems: node.maxItems,
        uniqueItems: node.uniqueItems,
        description: node.description,
        title: node.title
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
  // What the prompt answered, as the value the schema means (see choiceValue.js).
  const xPromptChoices = node['x-prompt'] && typeof node['x-prompt'] === 'object' ? node['x-prompt'].choices : undefined;
  const toValue = (answer) => memberOfEnum(node.enum, valueOfChoice(xPromptChoices, answer));

  const validateInput = (input) => {
    input = toValue(input);

    // An answer that is not required may be left empty, or skipped by its word.
    if (!isRequired && (input === null || input === undefined || input === '' || input === '__skip')) {
      return true;
    }

    // Required field validation
    if (isRequired && (input === null || input === undefined || input === '')) {
      return 'This field is required.';
    }
    if (typeof input === 'string' && isRequired && input.trim() === '') {
      return 'This field is required.';
    }

    return checkValue(node, input, fullPath, { rootSchema });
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
    name: PROMPT_NAME,
    message: `${node.description || node.title || `Enter the value for ${fullPath}:`}${isRequired ? ' (required)' : ''}${initialValue !== undefined ? ` [Current: ${initialValue}]` : ''}`,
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

  // Process custom x-prompt attribute if present
  if (node['x-prompt']) {
    // If x-prompt is a string, use it as the message
    if (typeof node['x-prompt'] === 'string') {
      promptConfig.message = `${node['x-prompt']}${isRequired ? ' (required)' : ''}${initialValue !== undefined ? ` [Current: ${initialValue}]` : ''}`;
    }
    // If x-prompt is an object, merge its properties with promptConfig
    else if (typeof node['x-prompt'] === 'object' && node['x-prompt'] !== null) {
      // Extract message separately to handle required and current value indicators
      if (node['x-prompt'].message) {
        promptConfig.message = `${node['x-prompt'].message}${isRequired ? ' (required)' : ''}${initialValue !== undefined ? ` [Current: ${initialValue}]` : ''}`;
      }

      // Handle special case for type
      if (node['x-prompt'].type) {
        promptConfig.type = node['x-prompt'].type;
      }

      // Handle special case for choices
      if (node['x-prompt'].choices) {
        // If choices is an array of strings, convert to the format expected by Enquirer
        if (Array.isArray(node['x-prompt'].choices) &&
            node['x-prompt'].choices.length > 0 &&
            typeof node['x-prompt'].choices[0] === 'string') {
          promptConfig.choices = node['x-prompt'].choices.map(choice => ({
            name: choice,
            value: choice,
            message: choice
          }));
        } else {
          // Otherwise, use the choices as provided
          promptConfig.choices = node['x-prompt'].choices;
        }
      }

      // Handle special case for validate function
      if (node['x-prompt'].validate) {
        // If validate is a string, convert it to a function
        if (typeof node['x-prompt'].validate === 'string') {
          try {
            // Create a function from the string
            // eslint-disable-next-line no-new-func
            const validateFn = new Function('return ' + node['x-prompt'].validate)();
            promptConfig.validate = validateFn;
          } catch (error) {
            console.warn(`Failed to parse validate function: ${node['x-prompt'].validate}`);
            promptConfig.validate = validateInput;
          }
        } else {
          promptConfig.validate = node['x-prompt'].validate;
        }
      } else {
        promptConfig.validate = validateInput;
      }

      // Merge all other properties
      Object.entries(node['x-prompt']).forEach(([key, value]) => {
        if (!['message', 'type', 'choices', 'validate'].includes(key)) {
          promptConfig[key] = value;
        }
      });

      // Ensure our initial value is preserved unless explicitly overridden
      if (!node['x-prompt'].initial && initialValue !== undefined) {
        promptConfig.initial = initialValue;
      }
    }
  }

  // A number question answers 0 when nothing was typed and there is no default. That is not an
  // answer: a required number is asked again, an optional one is left out.
  if (promptConfig.type === 'numeral' || promptConfig.type === 'number') {
    const nothingTyped = (question) => !!question && typeof question.isValue === 'function'
      && !question.isValue(question.input) && !question.isValue(question.initial);

    const check = promptConfig.validate;
    promptConfig.validate = function (value, state) {
      if (nothingTyped(this)) return isRequired ? 'This field is required.' : true;
      return typeof check === 'function' ? check.call(this, value, state) : true;
    };

    const given = promptConfig.result;
    promptConfig.result = function (value) {
      if (nothingTyped(this)) return '';
      return typeof given === 'function' ? given.call(this, value) : value;
    };
  }

  // Use the prompt manager for interactive navigation
  promptConfig.name = PROMPT_NAME;
  promptManager.addPrompt(promptConfig);
  const results = await promptManager.run();
  promptManager.reset(); // Reset for the next use

  return results[PROMPT_NAME] !== '' ? toValue(results[PROMPT_NAME]) : initialValue;
}