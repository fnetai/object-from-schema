import fnetPrompt from '@fnet/prompt';

import processAnyOf from "./processAnyOf";
import processOneOf from './processOneOf';
import collectInputsForSchema from "./collectInputsForSchema";
import getPromptType from "./getPromptType";
import resolveRef from "./resolveRef";
import { validateArray } from './validators';
import { memberOfEnum } from './choiceValue';

/**
 * Process `items` for array types in a JSON schema.
 * Supports nested objects, `oneOf`, `anyOf`, `allOf`, and `$ref` within the `items` schema.
 * Handles array constraints like minItems, maxItems, and uniqueItems.
 *
 * @param {Object} itemsSchema - The schema defining the array items.
 * @param {string} path - The current path in the schema.
 * @param {Object} options - Additional options.
 * @param {Object} options.rootSchema - The root schema to resolve $refs.
 * @param {Object} options.arraySchema - The parent array schema with constraints.
 * @returns {Promise<Array>} The collected array items.
 */
export default async function processArrayItems(itemsSchema, path, { rootSchema, arraySchema = {} }) {
  const arrayItems = [];
  let addMore = true;
  let index = 0;

  // Extract array constraints
  const minItems = arraySchema.minItems;
  const maxItems = arraySchema.maxItems;
  const uniqueItems = arraySchema.uniqueItems;

  // Check for x-prompt attribute
  const xPrompt = arraySchema['x-prompt'];

  // Display array constraints to the user
  let constraintsMessage = '';
  if (minItems !== undefined) {
    constraintsMessage += `\nMinimum items: ${minItems}`;
  }
  if (maxItems !== undefined) {
    constraintsMessage += `\nMaximum items: ${maxItems}`;
  }
  if (uniqueItems) {
    constraintsMessage += '\nItems must be unique';
  }

  if (constraintsMessage) {
    console.log(`Array constraints for ${path}:${constraintsMessage}`);
  }

  // If x-prompt has type multiselect and items has enum, use that instead of individual prompts
  if (xPrompt && xPrompt.type === 'multiselect' && itemsSchema && (itemsSchema.enum || (itemsSchema.items && itemsSchema.items.enum))) {
    // Get enum values from either itemsSchema.enum or itemsSchema.items.enum
    const enumValues = itemsSchema.enum || (itemsSchema.items && itemsSchema.items.enum) || [];

    const choices = enumValues.map(value => ({
      name: value.toString(),
      value: value,
      message: value.toString()
    }));

    const promptConfig = {
      type: 'multiselect',
      name: path,
      message: xPrompt.message || `Select items for ${path}:`,
      choices: choices,
      ...(xPrompt.hint ? { hint: xPrompt.hint } : {}),
      ...(xPrompt.prefix ? { prefix: xPrompt.prefix } : {}),
      ...(xPrompt.footer ? { footer: xPrompt.footer } : {}),
    };

    const answer = await fnetPrompt([promptConfig]);
    return memberOfEnum(enumValues, answer[path] || []);
  }

  while (addMore) {
    const itemPath = `${path}[${index}]`;

    let processedItem = {};

    // Forward resolution for items under `oneOf`, `anyOf`, `allOf`, or `$ref`
    if (itemsSchema.$ref) {
      try {
        // Resolve the $ref using the enhanced resolver
        const refSchema = await resolveRef(itemsSchema.$ref, rootSchema);
        processedItem = await collectInputsForSchema(refSchema, itemPath, refSchema.required || [], {}, { rootSchema });
      } catch (error) {
        console.error(`Error resolving reference ${itemsSchema.$ref}: ${error.message}`);
        throw error;
      }
    } else if (itemsSchema.oneOf) {
      // If `oneOf` is used, allow the user to select one of the available options
      processedItem = await processOneOf(itemsSchema, itemPath, {}, { rootSchema, type_selection: true });
    } else if (itemsSchema.anyOf) {
      // If `anyOf` is used, allow the user to select multiple of the available options
      processedItem = await processAnyOf(itemsSchema, itemPath, {}, { rootSchema });
    } else if (itemsSchema.allOf) {
      // If `allOf` is used, process all sub-schemas and merge results
      for (const subSchema of itemsSchema.allOf) {
        const collectedSubSchema = await collectInputsForSchema(subSchema, itemPath, subSchema.required || [], {}, { rootSchema });
        Object.assign(processedItem, collectedSubSchema);
      }
    } else if (itemsSchema.type === 'object') {
      // Handle object types by collecting inputs for each property
      processedItem = await collectInputsForSchema(itemsSchema, itemPath, itemsSchema.required || [], {}, { rootSchema });
    } else {
      // Handle primitive types without `$ref`, `oneOf`, `anyOf`, `allOf`
      const promptType = getPromptType(itemsSchema.type, itemsSchema.subtype);

      // Add validation for the item based on its type
      const validateItem = (input) => {
        // For primitive types, we can add validation here
        // This would be similar to the validation in processSchemaProperty.js
        return true;
      };

      const answer = await fnetPrompt([
        {
          type: promptType,
          name: itemPath,
          message: `Enter the value for ${itemPath}:`,
          validate: validateItem
        }
      ]);
      processedItem = answer[itemPath];
    }

    // Check for uniqueness if required
    if (uniqueItems && arrayItems.some(item => JSON.stringify(item) === JSON.stringify(processedItem))) {
      console.log('Warning: This item is already in the array. Items must be unique.');
      // Ask if they want to try again
      const { tryAgain } = await fnetPrompt([
        {
          type: 'confirm',
          name: 'tryAgain',
          message: 'Do you want to enter a different value?',
          initial: true
        }
      ]);

      if (tryAgain) {
        continue; // Skip adding this item and try again
      }
    }

    // Add the processed item to the array
    arrayItems.push(processedItem);

    // Check if we've reached the maximum number of items
    if (maxItems !== undefined && arrayItems.length >= maxItems) {
      console.log(`Maximum number of items (${maxItems}) reached.`);
      break;
    }

    // If we haven't reached the minimum number of items, don't ask if they want to add more
    if (minItems !== undefined && arrayItems.length < minItems) {
      console.log(`You need to add at least ${minItems - arrayItems.length} more item(s).`);
      addMore = true;
    } else {
      // Ask user if they want to add more items to the array
      const { moreItems } = await fnetPrompt([
        {
          type: 'confirm',
          name: 'moreItems',
          message: 'Do you want to add another item to the array?',
          initial: false
        }
      ]);

      addMore = moreItems;
    }

    index++;
  }

  // Final validation of the array
  const arrayValidation = validateArray(arrayItems, {
    minItems,
    maxItems,
    uniqueItems
  });

  if (arrayValidation !== true) {
    console.log(`Warning: ${arrayValidation}`);
    // We could ask the user to fix the array here, but for now we'll just warn them
  }

  return arrayItems;
}