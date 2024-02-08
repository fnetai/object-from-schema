import fnetPrompt from '@fnet/prompt';
import fnetYaml from '@fnet/yaml';

/**
 * Generates a JSON object based on a provided JSON schema, including custom attributes like `subtype` for enhanced input types.
 * 
 * @param {Object} args - The arguments for the function.
 * @param {Object} args.schema - The JSON schema to base the user prompts on, with support for custom attributes.
 * @returns {Promise<Object>} The generated JSON object that conforms to the provided schema and utilizes enhanced input types where specified.
 */
export default async ({ schema }) => {
  schema = await loadSchema(schema);

  async function collectInputsForSchema(schema, path = '', requiredFields = []) {
    const obj = {};

    if (schema.properties) {
      for (const [key, value] of Object.entries(schema.properties)) {
        const fullPath = `${path}${key}`;
        const isRequired = requiredFields.includes(key);
        const defaultValue = value.default;
        const hasDefault = defaultValue !== undefined;
        const isOptionalNoDefault = !isRequired && !hasDefault;
        // Check for custom `subtype` attribute
        const inputType = value.subtype === 'password' ? 'password' : 'input';

        if (value.type === 'object') {
          const nextRequiredFields = value.required || [];
          obj[key] = await collectInputsForSchema(value, `${fullPath}.`, nextRequiredFields);
        } else {
          const answer = await fnetPrompt([
            {
              type: inputType, // Use custom subtype if specified
              name: key,
              message: `${value.description || `Enter the value for ${fullPath}:`}${isRequired ? ' (required)' : ''}${hasDefault ? ` [Default: ${defaultValue}]` : ''}${isOptionalNoDefault ? ' (optional, skip with Enter)' : ''}`,
              initial: hasDefault ? defaultValue : undefined,
              validate: (input) => isRequired && !input.trim() ? 'This field is required.' : true,
            }
          ]);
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

      const { selectedOption } = await fnetPrompt([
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

/**
 * Determines whether the schema source is a local file path, a URL, or a direct object.
 * If the source is a string, it attempts to load the content as YAML or JSON from the given file path or URL.
 * @param {string|Object} source - The schema source to be loaded.
 * @returns {Promise<Object>} The loaded and parsed schema object.
 */
async function loadSchema(source) {
  if (typeof source === 'object') {
    // Direct object schema, return as is.
    return source;
  } else if (typeof source === 'string') {
    // Use the @fnet/yaml library to load and parse the content from a URL or file path.
    try {
      const { parsed } = await fnetYaml({ file: source });
      return parsed;
    } catch (error) {
      console.error(`Error loading schema from ${source}:`, error);
      throw error;
    }
  } else {
    throw new Error('Unsupported schema format');
  }
}
