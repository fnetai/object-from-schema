import processAnyOf from "./processAnyOf";
import processOneOf from './processOneOf';
import collectInputsForSchema, { askSingleQuestion } from "./collectInputsForSchema";
import getPromptType from "./getPromptType";
import processArrayItems from "./processArrayItems";
import resolveRef from "./resolveRef";
import { formatError } from "./errorHandler";
import checkValue from './checkValue';
import { hasEntries } from './processEntries';
import { valueOfChoice, memberOfEnum } from './choiceValue';
import { OMIT_VALUE } from './ask';
import {
  allowsNull,
  isObjectXPrompt,
  isSecretPrompt,
  isSingleQuestionArray,
  isSingleQuestionObject,
  normalizeChoices,
  parseResultFn,
  parseValidateFn,
} from './xPrompt';

const DOOR_BATCH_TYPES = new Set([
  'input',
  'text',
  'numeral',
  'number',
  'confirm',
  'toggle',
  'select',
  'autocomplete',
  'multiselect',
]);

function functionReadsContext(rawFn, fallbackParser) {
  const fn = fallbackParser(rawFn);
  if (typeof fn !== 'function') return false;
  if (fn.length > 1) return true;
  const src = Function.prototype.toString.call(fn);
  return /\b(?:this|answers|enquirer|state)\b/.test(src);
}

function isDynamicXPrompt(xp) {
  if (!xp) return false;
  if (xp.skip !== undefined) return true;
  if (typeof xp.initial === 'function') return true;
  if (typeof xp.choices === 'function') return true;
  if (xp.validate !== undefined && functionReadsContext(xp.validate, (raw) => parseValidateFn(raw, undefined))) {
    return true;
  }
  if (xp.result !== undefined && functionReadsContext(xp.result, parseResultFn)) {
    return true;
  }
  return false;
}

function buildLeafQuestion(key, node, path, requiredFields, existingValue, { rootSchema, defaultValue, hasDefault }) {
  const fullPath = `${path}${key}`;
  const isRequired = requiredFields.includes(key);
  const initialValue = existingValue !== undefined ? existingValue : (hasDefault ? defaultValue : undefined);

  // Determine the prompt type based on schema properties
  let promptType = getPromptType(node.type, node.subtype);

  // Use select type for enum values
  if (node.enum) {
    promptType = 'select';
  }

  const xp = isObjectXPrompt(node) ? node['x-prompt'] : null;
  if (xp?.type) {
    promptType = xp.type;
  }

  const isSecret = isSecretPrompt(node, promptType);

  // What the prompt answered, as the value the schema means (see choiceValue.js).
  const xPromptChoices = xp?.choices;
  const toValue = (answer) => memberOfEnum(node.enum, valueOfChoice(xPromptChoices, answer));

  const validateInput = (input) => {
    input = toValue(input);

    // An answer that is not required may be left empty, or skipped.
    if (!isRequired && (input === null || input === undefined || input === '')) {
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

  if (xp?.choices) {
    choices = normalizeChoices(xp.choices);
  }

  let baseMessage = node.description || node.title || `Enter the value for ${fullPath}:`;
  if (typeof node['x-prompt'] === 'string') {
    baseMessage = node['x-prompt'];
  } else if (xp?.message) {
    baseMessage = xp.message;
  }
  const message = `${baseMessage}${isRequired ? ' (required)' : ''}${formatCurrentHint(initialValue, isSecret)}`;

  const hasCustomValidate = xp?.validate !== undefined;
  const validate = hasCustomValidate
    ? parseValidateFn(xp.validate, validateInput)
    : validateInput;

  const finalInitial = (xp && xp.initial !== undefined && existingValue === undefined)
    ? xp.initial
    : (initialValue !== undefined ? initialValue : xp?.initial);

  return {
    path: fullPath,
    title: node.title,
    description: node.description,
    baseMessage,
    message,
    kind: promptType,
    schema: node,
    type: promptType,
    required: isRequired,
    secret: isSecret,
    skippable: !isRequired,
    choices,
    initial: finalInitial,
    validate,
    validateAfterResult: !hasCustomValidate && Boolean(xp?.result),
    result: parseResultFn(xp?.result),
    toValue,
    xPrompt: xp || undefined,
  };
}

/**
 * Return `{ key, q }` when a property is a plain leaf eligible to be batched into
 * one host-asker form for its enclosing object, or `null` otherwise.
 */
export async function tryBuildBatchableQuestion(key, rawNode, path, requiredFields, existingValue, { rootSchema } = {}) {
  if (!rawNode || typeof rawNode !== 'object') return null;
  const defaultValue = rawNode.default;
  const hasDefault = defaultValue !== undefined;
  let node = rawNode;

  if (node.$ref) {
    try {
      node = await resolveRef(node.$ref, rootSchema);
    } catch {
      return null;
    }
  }

  if (!node || typeof node !== 'object') return null;
  if (node.const !== undefined || node.type === 'null') return null;
  if (node.type === 'object' || (node.type === undefined && hasEntries(node))) return null;
  if (node.type === 'array') return null;
  if (node.oneOf || node.anyOf || node.allOf) return null;

  let promptType = getPromptType(node.type, node.subtype);
  if (node.enum) promptType = 'select';
  const xp = isObjectXPrompt(node) ? node['x-prompt'] : null;
  if (xp?.type) promptType = xp.type;

  if (isSecretPrompt(node, promptType)) return null;
  if (!DOOR_BATCH_TYPES.has(promptType)) return null;
  if (isDynamicXPrompt(xp)) return null;

  return {
    key,
    q: buildLeafQuestion(key, node, path, requiredFields, existingValue, {
      rootSchema,
      defaultValue,
      hasDefault,
    }),
  };
}

function formatCurrentHint(initialValue, isSecret) {
  if (isSecret || initialValue === undefined || initialValue === null || initialValue === '') {
    return '';
  }
  if (typeof initialValue === 'object') {
    return '';
  }
  return ` [Current: ${initialValue}]`;
}

/**
 * Process a single schema property and collect the corresponding user input.
 * Uses values from refObject as defaults if available.
 * Handles oneOf, anyOf, allOf, and $ref if present in the value.
 *
 * @param {string} key - Property key in the schema.
 * @param {Object} node - Schema property object.
 * @param {string} path - Current path in the schema (for nested objects).
 * @param {Array<string>} requiredFields - List of required fields for the current schema.
 * @param {any} existingValue - The value from the refObject to be used as default (if available).
 * @param {Object} options - Additional options.
 * @returns {Promise<any>} The collected or defaulted user input for the property.
 */
export default async function processSchemaProperty(key, node, path, requiredFields, existingValue, { rootSchema, session } = {}) {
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
    if (isSingleQuestionObject(node)) {
      return await askSingleQuestion(node, fullPath, { isRequired, existingValue, rootSchema, session });
    }
    const nextRequiredFields = node.required || [];
    return await collectInputsForSchema(node, `${fullPath}.`, nextRequiredFields, existingValue || {}, { rootSchema, session });
  }

  // Handle arrays
  if (node.type === 'array' && node.items) {
    if (isSingleQuestionArray(node)) {
      return await askSingleQuestion(node, fullPath, { isRequired, existingValue, rootSchema, session });
    }
    return await processArrayItems(node.items, fullPath, {
      rootSchema,
      session,
      isRequired,
      existingValue,
      arraySchema: {
        minItems: node.minItems,
        maxItems: node.maxItems,
        uniqueItems: node.uniqueItems,
        description: node.description,
        title: node.title,
        'x-prompt': node['x-prompt'],
        type: node.type,
        nullable: node.nullable,
      }
    });
  }

  // An array given by position (prefixItems): one question for each place.
  if (node.type === 'array' && Array.isArray(node.prefixItems)) {
    const tuple = [];
    for (let index = 0; index < node.prefixItems.length; index++) {
      const itemKey = `${key}[${index}]`;
      const existingItem = Array.isArray(existingValue) ? existingValue[index] : undefined;
      tuple.push(await processSchemaProperty(itemKey, node.prefixItems[index], path, [itemKey], existingItem, { rootSchema, session }));
    }
    return tuple;
  }

  // An array that says nothing about its items: they are asked as texts.
  if (node.type === 'array') {
    if (isSingleQuestionArray(node)) {
      return await askSingleQuestion(node, fullPath, { isRequired, existingValue, rootSchema, session });
    }
    return await processArrayItems({ type: 'string' }, fullPath, {
      rootSchema,
      session,
      isRequired,
      existingValue,
      arraySchema: {
        minItems: node.minItems,
        maxItems: node.maxItems,
        uniqueItems: node.uniqueItems,
        description: node.description,
        title: node.title,
        'x-prompt': node['x-prompt'],
        type: node.type,
        nullable: node.nullable,
      }
    });
  }

  // Handle oneOf in value
  if (node.oneOf) {
    return await processOneOf(node, fullPath, existingValue, { rootSchema, session, skippable: !isRequired });
  }

  // Handle anyOf in value
  if (node.anyOf) {
    return await processAnyOf(node, fullPath, existingValue, { rootSchema, session, skippable: !isRequired });
  }

  // Handle allOf in value
  if (node.allOf) {
    let combinedResult = {};
    for (const subSchema of node.allOf) {
      const collectedSubSchema = await collectInputsForSchema(subSchema, `${fullPath}.`, subSchema.required || [], existingValue || {}, { rootSchema, session });
      Object.assign(combinedResult, collectedSubSchema);
    }
    return combinedResult;
  }

  const q = buildLeafQuestion(key, node, path, requiredFields, existingValue, {
    rootSchema,
    defaultValue,
    hasDefault,
  });

  const answer = await session.ask(q);

  if (answer === OMIT_VALUE) {
    return allowsNull(node) ? null : OMIT_VALUE;
  }

  return answer;
}
