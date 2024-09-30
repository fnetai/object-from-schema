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
  // Load the schema using loadSchema function
  schema = await loadSchema(schema);
  
  // Ensure that schema is properly loaded
  if (!schema || typeof schema !== 'object') {
    throw new Error('Failed to load or parse the schema.');
  }

  const requiredFields = schema.required || [];
  const result = await collectInputsForSchema(schema, '', requiredFields);
  
  return result;
};

/**
 * Recursively collects user inputs based on the provided schema.
 * Supports nested objects, default values, optional fields, and oneOf.
 * 
 * @param {Object} schema - JSON Schema object to base the prompts on.
 * @param {string} path - Current path in the schema (for nested objects).
 * @param {Array<string>} requiredFields - List of required fields for the current schema.
 * @returns {Promise<Object>} The collected input as an object.
 */
async function collectInputsForSchema(schema, path = '', requiredFields = []) {
  const obj = {};

  // Process schema properties
  if (schema.properties) {
    for (const [key, value] of Object.entries(schema.properties)) {
      obj[key] = await processSchemaProperty(key, value, path, requiredFields);
    }
  }

  // Process schema oneOf
  if (schema.oneOf) {
    const selectedOneOf = await processOneOf(schema, path);
    if (selectedOneOf) {
      Object.assign(obj, selectedOneOf);
    }
  }

  return obj;
}

/**
 * Process a single schema property and collect the corresponding user input.
 * Supports `subtype`, default values, and required field validation.
 * 
 * @param {string} key - Property key in the schema.
 * @param {Object} value - Schema property object.
 * @param {string} path - Current path in the schema (for nested objects).
 * @param {Array<string>} requiredFields - List of required fields for the current schema.
 * @returns {Promise<any>} The collected user input for the property.
 */
async function processSchemaProperty(key, value, path, requiredFields) {
  const fullPath = `${path}${key}`;
  const isRequired = requiredFields.includes(key);
  const defaultValue = value.default;
  const hasDefault = defaultValue !== undefined;
  const isOptionalNoDefault = !isRequired && !hasDefault;
  const inputType = value.subtype === 'password' ? 'password' : 'input';

  // Handle nested objects
  if (value.type === 'object') {
    const nextRequiredFields = value.required || [];
    return await collectInputsForSchema(value, `${fullPath}.`, nextRequiredFields);
  }

  // Handle primitive types
  const answer = await fnetPrompt([
    {
      type: inputType,
      name: key,
      message: `${value.description || `Enter the value for ${fullPath}:`}${isRequired ? ' (required)' : ''}${hasDefault ? ` [Default: ${defaultValue}]` : ''}${isOptionalNoDefault ? ' (optional, skip with Enter)' : ''}`,
      initial: hasDefault ? defaultValue : undefined,
      validate: (input) => (isRequired && !input.trim()) ? 'This field is required.' : true,
    }
  ]);

  return answer[key] !== '' ? answer[key] : defaultValue;
}

/**
 * Process `oneOf` in the schema, allowing the user to select a specific option and collect inputs for the selected schema.
 * 
 * @param {Object} schema - The schema object containing `oneOf`.
 * @param {string} path - The current path in the schema (for nested objects).
 * @returns {Promise<Object>} The collected input for the selected option.
 */
async function processOneOf(schema, path) {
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

  // Find the selected choice and validate it
  const selectedChoice = choices.find(w => w.name === selectedOption || w.value === selectedOption);

  if (!selectedChoice) {
    throw new Error('Selected option does not match any available options.');
  }

  if (!selectedChoice.schema) {
    throw new Error('Selected option does not have a valid schema.');
  }

  const selectedSchema = selectedChoice.schema;
  const nextRequiredFields = selectedSchema.required || [];
  return await collectInputsForSchema(selectedSchema, path, nextRequiredFields);
}

/**
 * Determines whether the schema source is a local file path, a URL, or a direct object.
 * If the source is a string, it attempts to load the content as YAML or JSON from the given file path or URL.
 * 
 * @param {string|Object} source - The schema source to be loaded.
 * @returns {Promise<Object>} The loaded and parsed schema object.
 */
async function loadSchema(source) {
  if (typeof source === 'object') {
    return source;  // Direct object schema, return as is
  }

  if (typeof source === 'string') {
    try {
      const { parsed } = await fnetYaml({ file: source });
      return parsed;
    } catch (error) {
      console.error(`Error loading schema from ${source}:`, error);
      throw error;
    }
  }

  throw new Error('Unsupported schema format');
}