import collectInputsForSchema from "./collectInputsForSchema";
import processSchemaProperty from './processSchemaProperty';
import resolveBranches from './resolveBranches';
import { OMIT_VALUE } from './ask';
import { allowsNull, existingForBranch, isPlainObject, isValueBranch } from './xPrompt';

/**
 * Process `oneOf` in the schema, allowing the user to select a specific option and collect inputs for the selected schema.
 *
 * @param {Object} node - The schema object containing `oneOf`.
 * @param {string} path - The current path in the schema (for nested objects).
 * @param {any} refValue - The reference value for defaults (if available).
 * @param {Object} options - Additional options.
 * @returns {Promise<any>} The collected input for the selected option.
 */
export default async function processOneOf(node, path, refValue, { rootSchema, session, type_selection, skippable = false, required } = {}) {
  // A branch that is a $ref is asked as the schema it points to
  const branches = await resolveBranches(node.oneOf, rootSchema);

  const choices = node.oneOf.map((option, index) => {
    const branch = branches[index];
    const propertiesHint = Object.keys(option.properties || {}).join(', ');
    const description = option.description || option.title || branch.description || branch.title
      || propertiesHint || option.type || option.$ref || 'No description available';
    return {
      name: `Option ${index + 1} (${description})`,
      value: index,
      description: option.description || `Properties: ${propertiesHint}`,
      node: branch,
    };
  });

  const label = path ? path.replace(/\.$/, '') : '';
  const selectedOption = await session.ask({
    path: `${label}[oneOf]`,
    title: node.title,
    description: node.description,
    message: node.description || node.title || (label ? `Choose the option for ${label}:` : 'Choose the option that best fits:'),
    kind: 'select',
    schema: node,
    type: 'select',
    required: !skippable,
    secret: false,
    skippable,
    choices,
  });

  if (selectedOption === OMIT_VALUE) {
    return OMIT_VALUE;
  }

  const selectedChoice = choices.find((choice) => choice.value === selectedOption || choice.name === selectedOption);

  if (!selectedChoice) {
    throw new Error('Selected option does not match any available options.');
  }

  const selectedNode = selectedChoice.node;
  const branchRequired = required !== undefined ? required : Boolean(type_selection || !skippable);
  const existing = existingForBranch(selectedNode, refValue);
  const branchObjectPath = label ? `${label}.` : '';

  // `null` has one value: choosing it is the answer
  if (selectedNode.type === 'null') {
    return null;
  }

  if (label && isValueBranch(selectedNode, { inList: type_selection })) {
    const reqFields = ((branchRequired && !allowsNull(selectedNode)) || selectedNode.type === 'array') ? [label] : [];
    return await processSchemaProperty(label, selectedNode, '', reqFields, existing, { rootSchema, session });
  }

  const objRef = isPlainObject(refValue) ? refValue : {};
  const nextRequiredFields = selectedNode.required || [];
  return await collectInputsForSchema(selectedNode, branchObjectPath, nextRequiredFields, objRef, { rootSchema, session });
}
