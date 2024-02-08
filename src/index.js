import prompt from '@fnet/prompt';

/**
 * Generates a JSON object based on a provided JSON schema, including support for `oneOf` structures, enforcing required properties, utilizing default values, and providing hints for skipping optional properties without defaults through prompts.
 * 
 * @param {Object} args - The arguments for the function.
 * @param {Object} args.schema - The JSON schema to base the user prompts on.
 * @returns {Promise<Object>} The generated JSON object that conforms to the provided schema.
 */
export default async ({ schema }) => {
  async function collectInputsForSchema(schema, path = '', requiredFields = []) {
    const obj = {};

    // Process properties
    if (schema.properties) {
      for (const [key, value] of Object.entries(schema.properties)) {
        const fullPath = `${path}${key}`;
        const isRequired = requiredFields.includes(key);
        const defaultValue = value.default;
        const hasDefault = defaultValue !== undefined;
        // Determine if the property is optional and has no default value
        const isOptionalNoDefault = !isRequired && !hasDefault;
        if (value.type === 'object') {
          const nextRequiredFields = value.required || [];
          obj[key] = await collectInputsForSchema(value, `${fullPath}.`, nextRequiredFields);
        } else {
          const answer = await prompt([
            {
              type: 'input',
              name: key,
              message: `${value.description || `Enter the value for ${fullPath}:`}${isRequired ? ' (required)' : ''}${hasDefault ? ` [Default: ${defaultValue}]` : ''}${isOptionalNoDefault ? ' (optional, skip with Enter)' : ''}`,
              initial: hasDefault ? defaultValue : undefined,
              validate: (input) => isRequired && !input.trim() ? 'This field is required.' : true,
            }
          ]);
          // Use the default value if the input is empty and a default is specified, or skip optional fields without a default by using an empty string
          obj[key] = answer[key] !== '' ? answer[key] : defaultValue;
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
      const nextRequiredFields = selectedSchema.required || [];
      Object.assign(obj, await collectInputsForSchema(selectedSchema, path, nextRequiredFields));
    }
    
    return obj;
  }

  const requiredFields = schema.required || [];
  const result = await collectInputsForSchema(schema, '', requiredFields);

  return result;
};