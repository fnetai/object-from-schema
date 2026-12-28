import fnetPrompt from '@fnet/prompt';

import processAnyOf from "./processAnyOf";
import processOneOf from './processOneOf';
import processSchemaProperty from "./processSchemaProperty";
import processArrayItems from "./processArrayItems";
import processConditional, { conditionalProperties, allOfConditionalState, conditionHolds, namesOf } from "./processConditional";
import processDependencies from "./processDependencies";
import processEntries, { hasEntries } from "./processEntries";
import { validateObject } from './validators';
import { valueOfChoice } from './choiceValue';

/**
 * Recursively collects user inputs based on the provided schema.
 * Supports nested objects, arrays, default values, optional fields, oneOf, anyOf, allOf.
 * Uses ref values if provided for default inputs. If the value is undefined, it will return null.
 *
 * @param {Object} node - JSON Schema object to base the prompts on.
 * @param {string} path - Current path in the schema (for nested objects).
 * @param {Array<string>} requiredFields - List of required fields for the current schema.
 * @param {Object} refObject - The reference object to use for default values (if available).
 * @returns {Promise<Object>} The collected input as an object.
 */
export default async function collectInputsForSchema(node, path = '', requiredFields = [], refObject = {}, { rootSchema } = {}) {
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

      obj[key] = await processSchemaProperty(key, value, path, conditionalRequiredFields, obj[key], { rootSchema });
      if (obj[key] === undefined) {
        obj[key] = null;  // Convert undefined to null
      }
    }
  }

  // Process the entries of a map (additionalProperties as a schema, patternProperties)
  if (hasEntries(node)) {
    await processEntries(node, path, obj, { rootSchema });
  }

  // Process schema arrays (items support)
  if (node.type === 'array' && node.items) {
    // Check if the array has an x-prompt attribute with type multiselect
    if (node['x-prompt'] && node['x-prompt'].type === 'multiselect' && node['x-prompt'].choices) {
      // Use multiselect prompt
      // A fixed name: at the root the path is empty, and a prompt without a name keeps no
      // answer; deeper, the path has dots, and a name with a dot is kept as a path.
      const promptName = 'items';
      const promptConfig = {
        type: 'multiselect',
        name: promptName,
        message: node['x-prompt'].message || `Select items for ${path}:`,
        choices: node['x-prompt'].choices,
        ...(node['x-prompt'].hint ? { hint: node['x-prompt'].hint } : {}),
        ...(node['x-prompt'].prefix ? { prefix: node['x-prompt'].prefix } : {}),
        ...(node['x-prompt'].footer ? { footer: node['x-prompt'].footer } : {}),
      };

      const answer = await fnetPrompt([promptConfig]);
      obj[path.trim()] = valueOfChoice(node['x-prompt'].choices, answer[promptName] || []);
    } else {
      // Use standard array processing
      obj[path.trim()] = await processArrayItems(node.items, path, { rootSchema, arraySchema: node });
    }
  }

  // Process schema oneOf
  if (node.oneOf) {
    const selectedOneOf = await processOneOf(node, path, obj, { rootSchema });
    if (selectedOneOf) {
      Object.assign(obj, selectedOneOf);
    }
  }

  // Process schema anyOf
  if (node.anyOf) {
    const selectedAnyOf = await processAnyOf(node, path, obj, { rootSchema });
    if (selectedAnyOf) {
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

          const thenResult = await collectInputsForSchema(thenSchema, path, thenSchema.required || [], obj, { rootSchema });
          Object.assign(obj, thenResult);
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

          const elseResult = await collectInputsForSchema(elseSchema, path, elseSchema.required || [], obj, { rootSchema });
          Object.assign(obj, elseResult);
        }
      } else {
        // Regular allOf processing
        const collectedSubSchema = await collectInputsForSchema(subSchema, path, subSchema.required || [], obj, { rootSchema });
        Object.assign(obj, collectedSubSchema);
      }
    }
  }

  // Process conditional schemas (if/then/else)
  if (node.if !== undefined) {
    obj = await processConditional(node, path, obj, { rootSchema, deferred, requiredFields });
  }

  // Process dependencies (dependentRequired and dependentSchemas)
  if (node.dependentRequired || node.dependentSchemas || node.dependencies) {
    obj = await processDependencies(node, path, obj, { rootSchema });
  }

  // Validate object constraints (minProperties, maxProperties)
  if (node.type === 'object' && (node.minProperties !== undefined || node.maxProperties !== undefined)) {
    const validation = validateObject(obj, {
      minProperties: node.minProperties,
      maxProperties: node.maxProperties
    });

    if (validation !== true) {
      console.log(`Warning: ${validation}`);
      // We could ask the user to fix the object here, but for now we'll just warn them
    }
  }

  return obj;
}