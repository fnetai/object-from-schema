import collectInputsForSchema from "./collectInputsForSchema";
import processTypeInstance from './processTypeInstance';
import resolveBranches from './resolveBranches';

/**
 * Process `oneOf` in the schema, allowing the user to select a specific option and collect inputs for the selected schema.
 *
 * @param {Object} node - The schema object containing `oneOf`.
 * @param {string} path - The current path in the schema (for nested objects).
 * @param {Object} refObject - The reference object for defaults (if available).
 * @param {Object} options - Additional options.
 * @returns {Promise<Object>} The collected input for the selected option.
 */
export default async function processOneOf(node, path, refObject, { rootSchema, session, type_selection } = {}) {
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
    required: true,
    secret: false,
    skippable: false,
    choices,
  });

  const selectedChoice = choices.find((choice) => choice.value === selectedOption || choice.name === selectedOption);

  if (!selectedChoice) {
    throw new Error('Selected option does not match any available options.');
  }

  const selectedNode = selectedChoice.node;
  const branchObjectPath = label ? `${label}.` : '';
  if (type_selection) {
    return await processTypeInstance({ path: label, node: selectedNode, rootSchema, session });
  }
  else if (['string', 'number', 'integer', 'boolean'].includes(selectedNode.type) && !selectedNode.properties) {
    return await processTypeInstance({ path: label, node: selectedNode, rootSchema, session });
  }
  else {
    const nextRequiredFields = selectedNode.required || [];
    return await collectInputsForSchema(selectedNode, branchObjectPath, nextRequiredFields, refObject, { rootSchema, session });
  }
}
