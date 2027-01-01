import processAnyOf from "./processAnyOf";
import processOneOf from './processOneOf';
import collectInputsForSchema from "./collectInputsForSchema";
import getPromptType from "./getPromptType";
import processSchemaProperty from './processSchemaProperty';
import resolveRef from "./resolveRef";
import { OMIT_VALUE } from './ask';
import { allowsNull, isSecretPrompt } from './xPrompt';

/**
 * Process a single schema instance (e.g. a selected `oneOf` branch).
 */
export default async ({ path, node, rootSchema, session }) => {
  const label = path ? path.replace(/\.$/, '') : '';
  const objectPath = label ? `${label}.` : '';
  const isRequired = false;
  const defaultValue = node.default;
  const hasDefault = defaultValue !== undefined;
  const existingValue = undefined;

  // If the property has a $ref, resolve it as everywhere else (a path, an $anchor, a file, a URL)
  if (node.$ref) {
    node = await resolveRef(node.$ref, rootSchema);
  }

  const initialValue = existingValue !== undefined ? existingValue : (hasDefault ? defaultValue : undefined);

  if (node.type === 'object') {
    const nextRequiredFields = node.required || [];
    return await collectInputsForSchema(node, objectPath, nextRequiredFields, existingValue || {}, { rootSchema, session });
  }

  // A chosen array is asked as an array property is. It was chosen, so its first item is asked
  // at once, without "Add an item to ...?".
  if (node.type === 'array') {
    return await processSchemaProperty(label, node, '', [label], undefined, { rootSchema, session });
  }

  if (node.oneOf) {
    return await processOneOf(node, label, existingValue || {}, { rootSchema, session });
  }

  if (node.anyOf) {
    return await processAnyOf(node, label, existingValue || {}, { rootSchema, session });
  }

  if (node.allOf) {
    let combinedResult = {};
    for (const subSchema of node.allOf) {
      const collectedSubSchema = await collectInputsForSchema(subSchema, objectPath, subSchema.required || [], existingValue || {}, { rootSchema, session });
      Object.assign(combinedResult, collectedSubSchema);
    }
    return combinedResult;
  }

  const promptType = getPromptType(node.type, node.subtype);
  const isSecret = isSecretPrompt(node, promptType);

  const answer = await session.ask({
    path: label ? `${label}[value]` : '[value]',
    title: node.title,
    description: node.description,
    message: node.description || node.title || (label ? `Enter the value for ${label}:` : 'Enter the value:'),
    kind: promptType,
    schema: node,
    type: promptType,
    required: isRequired,
    secret: isSecret,
    skippable: !isRequired,
    initial: initialValue,
    validate: (input) => {
      if (isRequired && (input === null || input === undefined || input === '')) {
        return 'This field is required.';
      }
      if (typeof input === 'string' && isRequired && input.trim() === '') {
        return 'This field is required.';
      }
      return true;
    },
  });

  if (answer === OMIT_VALUE) {
    return allowsNull(node) ? null : undefined;
  }

  return answer;
};
