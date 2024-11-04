import fnetPrompt from '@fnet/prompt';
import collectInputsForSchema from "./collectInputsForSchema";

/**
 * Process `oneOf` in the schema, allowing the user to select a specific option and collect inputs for the selected schema.
 * 
 * @param {Object} schema - The schema object containing `oneOf`.
 * @param {string} path - The current path in the schema (for nested objects).
 * @param {Object} refObject - The reference object for defaults (if available).
 * @returns {Promise<Object>} The collected input for the selected option.
 */
export default async function processOneOf(schema, path, refObject) {
  const choices = schema.oneOf.map((option, index) => {
    const propertiesHint = Object.keys(option.properties || {}).join(', ');  // Get property names for the option hint
    const description = option.description || propertiesHint || option.type || option.$ref || 'No description available';
    return {
      name: `Option ${index + 1} (${description})`,  // Use description or properties to describe the option
      value: index,
      description: option.description || `Properties: ${propertiesHint}`,
      schema: option,
    };
  });

  const { selectedOption } = await fnetPrompt([
    {
      type: 'select',
      name: 'selectedOption',
      message: 'Choose the option that best fits:',
      choices,
    }
  ]);

  // Find the selected choice and validate it using the name or value
  const selectedChoice = choices.find(choice => choice.value === selectedOption || choice.name === selectedOption);

  if (!selectedChoice) {
    throw new Error('Selected option does not match any available options.');
  }

  const selectedSchema = selectedChoice.schema;
  const nextRequiredFields = selectedSchema.required || [];
  return await collectInputsForSchema(selectedSchema, path, nextRequiredFields, refObject);
}

