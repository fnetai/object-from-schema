import prompt from '@fnet/prompt';

/**
 * Generates a JSON object based on a provided JSON schema, including support for `oneOf` structures, using prompts to collect user input.
 * 
 * @param {Object} args - The arguments for the function.
 * @param {Object} args.schema - The JSON schema to base the user prompts on.
 * @returns {Promise<Object>} The generated JSON object that conforms to the provided schema.
 */
export default async ({ schema }) => {
  async function collectInputsForSchema(schema, path = '') {
    const obj = {};

    // Process properties
    if (schema.properties) {
      for (const [key, value] of Object.entries(schema.properties)) {
        const fullPath = `${path}${key}`;
        if (value.type === 'object') {
          obj[key] = await collectInputsForSchema(value, `${fullPath}.`);
        } else {
          const answer = await prompt([
            {
              type: 'input',
              name: key,
              message: value.description || `Enter the value for ${fullPath}:`,
              validate: (input) => input.trim() !== '' || 'This field is required',
            }
          ]);
          obj[key] = answer[key];
        }
      }
    }

    // Process oneOf
    if (schema.oneOf) {
      const choices = schema.oneOf.map((option, index) => {
        const propertiesHint = Object.keys(option.properties || {}).join(', ');
        return {
          name: `Option ${index + 1} (${propertiesHint})`,
          value: index,
          description: option.description || `Option ${index + 1} with properties: ${propertiesHint}`,
          schema: option,
        };
      });

      const { selectedOption } = await prompt([
        {
          type: 'select',
          name: 'selectedOption',
          message: 'Choose the option that best fits:',
          choices,
        }
      ]);

      const selectedSchema = choices.find(w => w.name === selectedOption).schema;
      Object.assign(obj, await collectInputsForSchema(selectedSchema, path));
    }
    
    return obj;
  }

  const result = await collectInputsForSchema(schema);

  return result;
};