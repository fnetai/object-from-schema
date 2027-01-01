import processAnyOf from "./processAnyOf";
import processOneOf from './processOneOf';
import collectInputsForSchema from "./collectInputsForSchema";
import getPromptType from "./getPromptType";
import processSchemaProperty from './processSchemaProperty';
import resolveRef from "./resolveRef";
import { validateArray } from './validators';
import { memberOfEnum } from './choiceValue';
import checkValue from './checkValue';
import { OMIT_VALUE } from './ask';
import { allowsNull, isSecretPrompt } from './xPrompt';

function summarizeExisting(items, { secret = false } = {}) {
  const count = items.length;
  if (secret) {
    return `${count} item(s)`;
  }
  const allPrimitive = items.every((item) => item === null || typeof item !== 'object');
  if (!allPrimitive) {
    return `${count} item(s)`;
  }
  const preview = items.map((item) => String(item)).join(', ');
  if (preview.length <= 60) {
    return `${count} item(s): ${preview}`;
  }
  return `${count} item(s): ${preview.slice(0, 57)}...`;
}

/**
 * Process `items` for array types in a JSON schema.
 * Supports nested objects, `oneOf`, `anyOf`, `allOf`, and `$ref` within the `items` schema.
 * Handles array constraints like minItems, maxItems, and uniqueItems.
 * Preserves existing items from `ref` when present.
 *
 * @param {Object} itemsSchema - The schema defining the array items.
 * @param {string} path - The current path in the schema.
 * @param {Object} options - Additional options.
 * @param {Object} options.rootSchema - The root schema to resolve $refs.
 * @param {Object} options.session - Active per-call prompt session.
 * @param {Object} [options.arraySchema] - The parent array schema with constraints.
 * @param {Array} [options.existingValue] - Existing array value from `ref`.
 * @param {boolean} [options.isRequired] - Whether this array field is required.
 * @returns {Promise<Array|symbol|null>} The collected array items, `null`, or `OMIT_VALUE`.
 */
export default async function processArrayItems(
  itemsSchema,
  path,
  { rootSchema, session, arraySchema = {}, existingValue, isRequired = false } = {}
) {
  const label = path || 'the array';
  const arrayItems = Array.isArray(existingValue) ? [...existingValue] : [];

  // Extract array constraints
  const minItems = arraySchema.minItems;
  const maxItems = arraySchema.maxItems;
  const uniqueItems = arraySchema.uniqueItems;

  // Check for x-prompt attribute
  const xPrompt = arraySchema['x-prompt'];

  // Display array constraints to the user (suppressed during replay)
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

  // What the array is, before its first item
  const about = arraySchema.description || arraySchema.title;
  if (about) {
    session.log(path ? `${path}: ${about}` : about);
  }

  if (constraintsMessage) {
    session.log(`Array constraints for ${label}:${constraintsMessage}`);
  }

  // If x-prompt has type multiselect and items has enum, use that instead of individual prompts
  if (xPrompt && xPrompt.type === 'multiselect' && itemsSchema && (itemsSchema.enum || (itemsSchema.items && itemsSchema.items.enum))) {
    const enumValues = itemsSchema.enum || (itemsSchema.items && itemsSchema.items.enum) || [];
    const choices = enumValues.map((value) => ({
      name: value.toString(),
      value,
      message: value.toString(),
    }));

    const answer = await session.ask({
      path: label,
      title: arraySchema.title,
      description: arraySchema.description,
      message: xPrompt.message || `Select items for ${label}:`,
      kind: 'multiselect',
      schema: arraySchema,
      type: 'multiselect',
      required: isRequired,
      secret: false,
      skippable: !isRequired,
      choices,
      initial: arrayItems.length > 0 ? arrayItems : undefined,
      toValue: (raw) => memberOfEnum(enumValues, raw || []),
      xPrompt,
    });

    if (answer === OMIT_VALUE) {
      return arrayItems.length > 0
        ? arrayItems
        : (allowsNull(arraySchema) ? null : OMIT_VALUE);
    }
    return answer;
  }

  // An item written as a $ref to one value (a text, a number, a yes or no) is asked as that
  // value. A $ref to an object goes the way it always did, below.
  if (itemsSchema.$ref) {
    let target;
    try {
      target = await resolveRef(itemsSchema.$ref, rootSchema);
    } catch (error) {
      console.error(`Error resolving reference ${itemsSchema.$ref}: ${error.message}`);
      throw error;
    }

    if (['string', 'number', 'integer', 'boolean'].includes(target.type) && !target.properties) {
      itemsSchema = target;
    } else if (target.type === 'array') {
      itemsSchema = target;
    }
  }

  let addMore = true;
  let index = arrayItems.length;

  // Preserve existing items from `ref` instead of overwriting them on item 0.
  const itemsAreSecret = isSecretPrompt(itemsSchema);
  if (arrayItems.length > 0) {
    session.log(`${label} already has ${summarizeExisting(arrayItems, { secret: itemsAreSecret })}.`);
    if (maxItems !== undefined && arrayItems.length >= maxItems) {
      session.log(`Maximum number of items (${maxItems}) reached.`);
      addMore = false;
    } else if (minItems === undefined || arrayItems.length >= minItems) {
      const more = await session.ask({
        path: `${label}[add-more-after-existing]`,
        message: `Do you want to add another item to ${label}?`,
        kind: 'confirm',
        type: 'confirm',
        required: false,
        secret: false,
        skippable: false,
        initial: false,
      });
      addMore = Boolean(more && more !== OMIT_VALUE);
    }
  } else if (!isRequired && !(minItems > 0)) {
    const addFirst = await session.ask({
      path: `${label}[add-first]`,
      message: `Add an item to ${label}?`,
      kind: 'confirm',
      type: 'confirm',
      required: false,
      secret: false,
      skippable: true,
      initial: false,
    });
    if (!addFirst || addFirst === OMIT_VALUE) {
      if (Array.isArray(existingValue)) return [];
      return allowsNull(arraySchema) ? null : OMIT_VALUE;
    }
  }

  let retryCount = 0;
  while (addMore) {
    const itemPath = `${path}[${index}]`;
    const itemObjectPath = itemPath ? `${itemPath}.` : '';
    const scopeTag = retryCount > 0 ? `${itemPath}#${retryCount}` : '';

    let processedItem = {};
    let shouldRetry = false;

    await session.withScope(scopeTag, async () => {
      if (itemsSchema.$ref) {
        let refSchema;
        try {
          refSchema = await resolveRef(itemsSchema.$ref, rootSchema);
        } catch (error) {
          console.error(`Error resolving reference ${itemsSchema.$ref}: ${error.message}`);
          throw error;
        }
        processedItem = await collectInputsForSchema(refSchema, itemObjectPath, refSchema.required || [], {}, { rootSchema, session });
      } else if (itemsSchema.oneOf) {
        processedItem = await processOneOf(itemsSchema, itemPath, undefined, { rootSchema, session, type_selection: true, required: true });
      } else if (itemsSchema.anyOf) {
        processedItem = await processAnyOf(itemsSchema, itemPath, undefined, { rootSchema, session, required: true });
      } else if (itemsSchema.allOf) {
        for (const subSchema of itemsSchema.allOf) {
          const collectedSubSchema = await collectInputsForSchema(subSchema, itemObjectPath, subSchema.required || [], {}, { rootSchema, session });
          Object.assign(processedItem, collectedSubSchema);
        }
      } else if (itemsSchema.type === 'array') {
        // An item that is an array: asked as an array property is, and it is the item itself
        processedItem = await processSchemaProperty(itemPath, itemsSchema, '', [itemPath], undefined, { rootSchema, session });
      } else if (itemsSchema.type === 'object') {
        processedItem = await collectInputsForSchema(itemsSchema, itemObjectPath, itemsSchema.required || [], {}, { rootSchema, session });
      } else {
        const promptType = itemsSchema.enum ? 'select' : getPromptType(itemsSchema.type, itemsSchema.subtype);
        const isSecret = isSecretPrompt(itemsSchema, promptType);
        const toValue = (answer) => memberOfEnum(itemsSchema.enum, answer);
        const validateItem = (input) => checkValue(itemsSchema, toValue(input), itemPath, { rootSchema });

        const choices = itemsSchema.enum
          ? itemsSchema.enum.map((value) => ({
              name: value.toString(),
              value,
              message: value.toString(),
            }))
          : undefined;

        const answer = await session.ask({
          path: itemPath,
          title: itemsSchema.title,
          description: itemsSchema.description,
          message: `Enter the value for ${itemPath}:`,
          kind: promptType,
          schema: itemsSchema,
          type: promptType,
          required: true,
          secret: isSecret,
          skippable: false,
          choices,
          validate: validateItem,
          toValue,
        });
        processedItem = answer;
      }

      // Check for uniqueness if required
      if (uniqueItems && arrayItems.some((item) => JSON.stringify(item) === JSON.stringify(processedItem))) {
        session.log('Warning: This item is already in the array. Items must be unique.');
        const tryAgain = await session.ask({
          path: `${itemPath}[retry]`,
          message: `Do you want to enter a different value for ${label}?`,
          kind: 'confirm',
          type: 'confirm',
          required: false,
          secret: false,
          skippable: false,
          initial: true,
        });

        if (tryAgain && tryAgain !== OMIT_VALUE) {
          shouldRetry = true;
        }
      }
    });

    if (shouldRetry) {
      retryCount++;
      continue;
    }

    retryCount = 0;
    arrayItems.push(processedItem);

    if (maxItems !== undefined && arrayItems.length >= maxItems) {
      session.log(`Maximum number of items (${maxItems}) reached.`);
      break;
    }

    if (minItems !== undefined && arrayItems.length < minItems) {
      session.log(`You need to add at least ${minItems - arrayItems.length} more item(s).`);
      addMore = true;
    } else {
      const moreItems = await session.ask({
        path: `${itemPath}[add-more]`,
        message: `Do you want to add another item to ${label}?`,
        kind: 'confirm',
        type: 'confirm',
        required: false,
        secret: false,
        skippable: false,
        initial: false,
      });

      addMore = Boolean(moreItems && moreItems !== OMIT_VALUE);
    }

    index++;
  }

  const arrayValidation = validateArray(arrayItems, {
    minItems,
    maxItems,
    uniqueItems,
  });

  if (arrayValidation !== true) {
    session.log(`Warning: ${arrayValidation}`);
  }

  return arrayItems;
}
