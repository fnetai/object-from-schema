import collectInputsForSchema from "./collectInputsForSchema";
import processSchemaProperty from './processSchemaProperty';
import resolveBranches from './resolveBranches';
import { OMIT_VALUE } from './ask';

/**
 * Process `anyOf` in the schema, allowing the user to select multiple options and collect inputs for the selected schemas.
 *
 * @param {Object} schema - The schema object containing `anyOf`.
 * @param {string} path - The current path in the schema (for nested objects).
 * @param {Object} refObject - The reference object for defaults (if available).
 * @param {Object} options - Additional options.
 * @returns {Promise<Object>} The collected input for the selected options.
 */
export default async function processAnyOf(schema, path, refObject, { rootSchema, session, skippable = false } = {}) {
  // A branch that is a $ref is asked as the schema it points to
  const branches = await resolveBranches(schema.anyOf, rootSchema);

  const choices = schema.anyOf.map((option, index) => {
    const branch = branches[index];
    const propertiesHint = Object.keys(option.properties || {}).join(', ');
    const description = option.description || option.title || branch.description || branch.title
      || propertiesHint || option.$ref || 'No description available';
    return {
      name: `Option ${index + 1} (${description})`,
      value: index,
      description: option.description || `Properties: ${propertiesHint}`,
      schema: branch,
    };
  });

  const label = path ? path.replace(/\.$/, '') : '';
  const selectedOptions = await session.ask({
    path: `${label}[anyOf]`,
    title: schema.title,
    description: schema.description,
    message: schema.description || schema.title || (label ? `Choose the options for ${label}:` : 'Choose the options that best fit:'),
    kind: 'multiselect',
    schema,
    type: 'multiselect',
    required: false,
    secret: false,
    skippable,
    choices,
  });

  if (selectedOptions === OMIT_VALUE) {
    return OMIT_VALUE;
  }

  if (!selectedOptions) {
    return {};
  }

  const branchObjectPath = label ? `${label}.` : '';
  let collectedInputs = {};
  let chosenArray;
  for (const selectedIndex of selectedOptions) {
    const selectedChoice = choices.find((choice) => choice.value === selectedIndex || choice.name === selectedIndex);
    if (selectedChoice) {
      const selectedSchema = selectedChoice.schema;
      if (label && selectedSchema.type === 'array') {
        // The array is the value itself; there is nothing to merge it into
        const existing = Array.isArray(refObject) ? refObject : undefined;
        chosenArray = await processSchemaProperty(label, selectedSchema, '', [label], existing, { rootSchema, session });
        continue;
      }
      const nextRequiredFields = selectedSchema.required || [];
      const collectedInput = await collectInputsForSchema(selectedSchema, branchObjectPath, nextRequiredFields, refObject, { rootSchema, session });
      Object.assign(collectedInputs, collectedInput);
    }
  }

  return chosenArray !== undefined && Object.keys(collectedInputs).length === 0 ? chosenArray : collectedInputs;
}
