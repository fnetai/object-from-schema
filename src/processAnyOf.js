import collectInputsForSchema from "./collectInputsForSchema";
import processSchemaProperty from './processSchemaProperty';
import resolveBranches from './resolveBranches';
import { OMIT_VALUE } from './ask';
import { existingForBranch, isPlainObject, isValueBranch } from './xPrompt';

/**
 * Process `anyOf` in the schema, allowing the user to select multiple options and collect inputs for the selected schemas.
 *
 * @param {Object} schema - The schema object containing `anyOf`.
 * @param {string} path - The current path in the schema (for nested objects).
 * @param {any} refValue - The reference value for defaults (if available).
 * @param {Object} options - Additional options.
 * @returns {Promise<any>} The collected input for the selected options.
 */
export default async function processAnyOf(schema, path, refValue, { rootSchema, session, skippable = false, required } = {}) {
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

  const branchRequired = required !== undefined ? required : !skippable;
  const branchObjectPath = label ? `${label}.` : '';
  const objRef = isPlainObject(refValue) ? refValue : {};
  let collectedInputs = {};
  let chosenValue;
  for (const selectedIndex of selectedOptions) {
    const selectedChoice = choices.find((choice) => choice.value === selectedIndex || choice.name === selectedIndex);
    if (selectedChoice) {
      const selectedSchema = selectedChoice.schema;
      // `null` has one value: choosing it is the answer
      if (selectedSchema.type === 'null') {
        chosenValue = null;
        continue;
      }
      if (label && isValueBranch(selectedSchema)) {
        const existing = existingForBranch(selectedSchema, refValue);
        const reqFields = (branchRequired || selectedSchema.type === 'array') ? [label] : [];
        chosenValue = await processSchemaProperty(label, selectedSchema, '', reqFields, existing, { rootSchema, session });
        continue;
      }
      const nextRequiredFields = selectedSchema.required || [];
      const collectedInput = await collectInputsForSchema(selectedSchema, branchObjectPath, nextRequiredFields, objRef, { rootSchema, session });
      Object.assign(collectedInputs, collectedInput);
    }
  }

  return chosenValue !== undefined && Object.keys(collectedInputs).length === 0 ? chosenValue : collectedInputs;
}
