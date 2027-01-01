import processAnyOf from "./processAnyOf";
import processOneOf from './processOneOf';
import processSchemaProperty, { tryBuildBatchableQuestion } from "./processSchemaProperty";
import processArrayItems from "./processArrayItems";
import processConditional, { conditionalProperties, allOfConditionalState, conditionHolds, namesOf } from "./processConditional";
import processDependencies from "./processDependencies";
import processEntries, { hasEntries } from "./processEntries";
import { validateObject } from './validators';
import { valueOfChoice, memberOfEnum } from './choiceValue';
import { OMIT_VALUE } from './ask';
import checkValue from './checkValue';
import {
  allowsNull,
  formatUnshownHint,
  isObjectXPrompt,
  isSecretPrompt,
  isSingleQuestionArray,
  isSingleQuestionObject,
  normalizeChoices,
  parseResultFn,
  parseValidateFn,
} from './xPrompt';

function objectAbout(node, path) {
  const cleanPath = String(path || '').replace(/\.$/, '');
  const label = (typeof node?.title === 'string' && node.title.trim())
    || (typeof node?.description === 'string' && node.description.trim())
    || '';
  if (cleanPath && label) return `${cleanPath}: ${label}`;
  if (cleanPath) return cleanPath;
  if (label) return label;
  return undefined;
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
 * Ask a single x-prompt question for an array or object/map schema.
 */
export async function askSingleQuestion(node, fullPath, { isRequired, existingValue, rootSchema, session }) {
  const xp = isObjectXPrompt(node) ? node['x-prompt'] : {};
  const promptType = xp.type || 'input';
  const isSecret = isSecretPrompt(node, promptType);
  const initialValue = existingValue !== undefined ? existingValue : (node.default !== undefined ? node.default : undefined);
  const enumValues = node.items?.enum || node.items?.items?.enum;

  let choices = xp.choices ? normalizeChoices(xp.choices) : undefined;
  if (!choices && promptType === 'multiselect' && Array.isArray(enumValues)) {
    choices = enumValues.map((value) => ({
      name: value.toString(),
      value,
      message: value.toString(),
    }));
  }

  const baseMessage = xp.message || node.description || node.title || (
    promptType === 'multiselect'
      ? `Select items for ${fullPath}:`
      : `Enter the value for ${fullPath}:`
  );
  const toValue = (answer) => {
    let val = valueOfChoice(xp.choices, answer);
    if (Array.isArray(enumValues)) {
      val = memberOfEnum(enumValues, val);
    }
    return val;
  };

  const hasCustomValidate = xp.validate !== undefined;
  const hasResult = xp.result !== undefined;
  const keepExistingOnEmpty = hasResult
    && existingValue !== undefined
    && existingValue !== null
    && typeof existingValue === 'object';

  const hintText = keepExistingOnEmpty
    ? formatUnshownHint(existingValue, isSecret)
    : formatCurrentHint(initialValue, isSecret);
  const message = `${baseMessage}${isRequired ? ' (required)' : ''}${keepExistingOnEmpty && hintText ? ` [${hintText}]` : hintText}`;

  const defaultValidate = (input) => {
    const val = toValue(input);
    if (!isRequired && (val === null || val === undefined || val === '')) {
      return true;
    }
    if (isRequired && (val === null || val === undefined || val === '' || (Array.isArray(val) && val.length === 0))) {
      return 'This field is required.';
    }
    return checkValue(node, val, fullPath, { rootSchema });
  };

  const validate = hasCustomValidate
    ? parseValidateFn(xp.validate, defaultValidate)
    : defaultValidate;

  const answer = await session.ask({
    path: fullPath,
    title: node.title,
    description: node.description,
    message,
    kind: promptType,
    schema: node,
    type: promptType,
    required: isRequired,
    secret: isSecret,
    skippable: !isRequired,
    choices,
    initial: keepExistingOnEmpty ? undefined : initialValue,
    existingValue: keepExistingOnEmpty ? existingValue : undefined,
    keepExistingOnEmpty,
    validate,
    validateAfterResult: !hasCustomValidate && hasResult,
    result: parseResultFn(xp.result),
    toValue,
    xPrompt: xp,
  });

  if (answer === OMIT_VALUE) {
    return allowsNull(node) ? null : OMIT_VALUE;
  }

  return answer;
}

/**
 * Recursively collects user inputs based on the provided schema.
 * Supports nested objects, arrays, default values, optional fields, oneOf, anyOf, allOf.
 * Uses ref values if provided for default inputs. Empty optional values are omitted unless
 * the schema itself allows `null`.
 *
 * @param {Object} node - JSON Schema object to base the prompts on.
 * @param {string} path - Current path in the schema (for nested objects).
 * @param {Array<string>} requiredFields - List of required fields for the current schema.
 * @param {Object} refObject - The reference object to use for default values (if available).
 * @returns {Promise<Object>} The collected input as an object.
 */
export default async function collectInputsForSchema(node, path = '', requiredFields = [], refObject = {}, { rootSchema, session } = {}) {
  let obj = { ...refObject };  // Start with the refObject if available

  // The properties a root if / then / else decides about are asked when it is known which
  // of the two holds (see processConditional).
  const deferred = conditionalProperties(node);

  // Process schema properties
  if (node.properties) {
    // Check if we have conditional schemas that might affect which properties to prompt for
    let conditionalRequiredFields = [...requiredFields];

    // If we have allOf with if/then conditions, evaluate them first to determine required fields
    if (node.allOf) {
      for (const subSchema of node.allOf) {
        if (subSchema.if !== undefined && subSchema.then && subSchema.then.required) {
          const conditionMet = conditionHolds(subSchema.if, obj, { rootSchema });
          if (conditionMet) {
            conditionalRequiredFields = [...conditionalRequiredFields, ...subSchema.then.required];
          }
        }
      }
    }

    // Check for dependencies
    let dependentFields = [];
    if (node.dependentRequired) {
      for (const [property, fields] of Object.entries(node.dependentRequired)) {
        // If the property is false or undefined, skip the dependent fields
        if (!obj[property]) {
          dependentFields = [...dependentFields, ...fields];
        }
      }
    }

    const { deferred: allOfDeferred } = allOfConditionalState(node, conditionalRequiredFields);

    let prefetchedKeys = [];
    if (session?.isDoorActive?.()) {
      const dependencyTargets = new Set();
      if (node.dependentRequired) {
        for (const fields of Object.values(node.dependentRequired)) {
          if (Array.isArray(fields)) {
            for (const f of fields) dependencyTargets.add(f);
          }
        }
      }
      if (node.dependentSchemas) {
        for (const depSchema of Object.values(node.dependentSchemas)) {
          for (const f of namesOf(depSchema)) dependencyTargets.add(f);
        }
      }
      if (node.dependencies) {
        for (const dep of Object.values(node.dependencies)) {
          if (Array.isArray(dep)) {
            for (const f of dep) dependencyTargets.add(f);
          } else {
            for (const f of namesOf(dep)) dependencyTargets.add(f);
          }
        }
      }

      const batch = [];
      for (const [key, value] of Object.entries(node.properties)) {
        if (allOfDeferred.has(key)) continue;
        if (dependentFields.includes(key) && !requiredFields.includes(key)) continue;
        if (deferred.includes(key)) continue;
        if (dependencyTargets.has(key) && !requiredFields.includes(key)) continue;
        const item = await tryBuildBatchableQuestion(key, value, path, conditionalRequiredFields, obj[key], { rootSchema });
        if (item) batch.push(item);
      }
      if (batch.length > 0) {
        prefetchedKeys = await session.askBatch(batch, { about: objectAbout(node, path) });
      }
    }

    try {
      for (const [key, value] of Object.entries(node.properties)) {
        // Group 2: named only by allOf then/else (not read by any if, not required by the schema)
        if (allOfDeferred.has(key)) {
          continue;
        }

        // Skip properties that are dependent on other properties that are false or undefined
        if (dependentFields.includes(key) && !requiredFields.includes(key)) {
          continue;
        }

        // Left for the branch of if / then / else. Its place among the keys is kept.
        if (deferred.includes(key)) {
          if (!Object.hasOwn(obj, key)) obj[key] = undefined;
          continue;
        }

        const answer = await processSchemaProperty(key, value, path, conditionalRequiredFields, obj[key], { rootSchema, session });
        if (answer === OMIT_VALUE || answer === undefined) {
          if (allowsNull(value)) {
            obj[key] = null;
          } else {
            delete obj[key];
          }
        } else {
          obj[key] = answer;
        }
      }
    } finally {
      if (prefetchedKeys.length > 0) {
        session.clearPrefetched(prefetchedKeys);
      }
    }
  }

  // Process the entries of a map (additionalProperties as a schema, patternProperties)
  if (hasEntries(node)) {
    if (isSingleQuestionObject(node)) {
      const answered = await askSingleQuestion(node, path.replace(/\.$/, ''), {
        isRequired: false,
        existingValue: Object.keys(obj).length > 0 ? obj : undefined,
        rootSchema,
        session,
      });
      if (answered === OMIT_VALUE || answered === undefined) {
        obj = allowsNull(node) ? null : {};
      } else {
        obj = answered;
      }
    } else {
      await processEntries(node, path, obj, { rootSchema, session });
    }
  }

  // Process schema arrays (items support)
  if (node.type === 'array' && node.items) {
    const key = path.trim();
    const existingArray = Array.isArray(obj[key]) ? obj[key] : (Array.isArray(refObject) ? refObject : undefined);
    if (isSingleQuestionArray(node)) {
      const answered = await askSingleQuestion(node, key, {
        isRequired: Boolean(node.minItems > 0),
        existingValue: existingArray,
        rootSchema,
        session,
      });
      if (answered === OMIT_VALUE || answered === undefined) {
        if (allowsNull(node)) {
          obj[key] = null;
        } else {
          delete obj[key];
        }
      } else {
        obj[key] = answered;
      }
    } else {
      const items = await processArrayItems(node.items, path, {
        rootSchema,
        session,
        arraySchema: node,
        existingValue: existingArray,
        isRequired: Boolean(node.minItems > 0),
      });
      if (items === OMIT_VALUE || items === undefined) {
        if (allowsNull(node)) {
          obj[key] = null;
        } else {
          delete obj[key];
        }
      } else {
        obj[key] = items;
      }
    }
  }

  // Process schema oneOf
  if (node.oneOf) {
    const selectedOneOf = await processOneOf(node, path, obj, { rootSchema, session });
    if (selectedOneOf && selectedOneOf !== OMIT_VALUE) {
      Object.assign(obj, selectedOneOf);
    }
  }

  // Process schema anyOf
  if (node.anyOf) {
    const selectedAnyOf = await processAnyOf(node, path, obj, { rootSchema, session });
    if (selectedAnyOf && selectedAnyOf !== OMIT_VALUE) {
      Object.assign(obj, selectedAnyOf);
    }
  }

  // Process schema allOf
  if (node.allOf) {
    for (const subSchema of node.allOf) {
      // Special handling for if/then/else conditions
      if (subSchema.if !== undefined && (subSchema.then || subSchema.else)) {
        const conditionMet = conditionHolds(subSchema.if, obj, { rootSchema });

        if (conditionMet && subSchema.then) {
          // If condition is met, process the 'then' schema
          const thenSchema = { ...subSchema.then };
          const ownIf = new Set(namesOf(subSchema.if));
          const answered = (k) => obj[k] !== undefined && obj[k] !== null && obj[k] !== '';

          // If the 'then' schema only has 'required' but no properties, add the properties from the parent schema
          if (thenSchema.required && !thenSchema.properties && node.properties) {
            thenSchema.properties = {};
            for (const requiredProp of thenSchema.required) {
              if (node.properties[requiredProp] && !(ownIf.has(requiredProp) && answered(requiredProp))) {
                thenSchema.properties[requiredProp] = node.properties[requiredProp];
              }
            }
          }

          const thenResult = await collectInputsForSchema(thenSchema, path, thenSchema.required || [], obj, { rootSchema, session });
          if (thenResult && typeof thenResult === 'object' && !Array.isArray(thenResult)) {
            obj = thenResult;
          }
        } else if (!conditionMet && subSchema.else) {
          // If condition is not met, process the 'else' schema
          const elseSchema = { ...subSchema.else };
          const ownIf = new Set(namesOf(subSchema.if));
          const answered = (k) => obj[k] !== undefined && obj[k] !== null && obj[k] !== '';

          // If the 'else' schema only has 'required' but no properties, add the properties from the parent schema
          if (elseSchema.required && !elseSchema.properties && node.properties) {
            elseSchema.properties = {};
            for (const requiredProp of elseSchema.required) {
              if (node.properties[requiredProp] && !(ownIf.has(requiredProp) && answered(requiredProp))) {
                elseSchema.properties[requiredProp] = node.properties[requiredProp];
              }
            }
          }

          const elseResult = await collectInputsForSchema(elseSchema, path, elseSchema.required || [], obj, { rootSchema, session });
          if (elseResult && typeof elseResult === 'object' && !Array.isArray(elseResult)) {
            obj = elseResult;
          }
        }
      } else {
        // Regular allOf processing
        const collectedSubSchema = await collectInputsForSchema(subSchema, path, subSchema.required || [], obj, { rootSchema, session });
        if (collectedSubSchema && typeof collectedSubSchema === 'object' && !Array.isArray(collectedSubSchema)) {
          obj = collectedSubSchema;
        }
      }
    }
  }

  // Process conditional schemas (if/then/else)
  if (node.if !== undefined) {
    obj = await processConditional(node, path, obj, { rootSchema, session, deferred, requiredFields });
  }

  // Process dependencies (dependentRequired and dependentSchemas)
  if (node.dependentRequired || node.dependentSchemas || node.dependencies) {
    obj = await processDependencies(node, path, obj, { rootSchema, session });
  }

  // Validate object constraints (minProperties, maxProperties)
  if (node.type === 'object' && (node.minProperties !== undefined || node.maxProperties !== undefined)) {
    const validation = validateObject(obj, {
      minProperties: node.minProperties,
      maxProperties: node.maxProperties
    });

    if (validation !== true) {
      session.log(`Warning: ${validation}`);
    }
  }

  return obj;
}
