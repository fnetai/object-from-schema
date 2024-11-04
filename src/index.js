import fnetPrompt from '@fnet/prompt';
import fnetYaml from '@fnet/yaml';
import { Document, isScalar, isPair } from 'yaml';

/**
 * Generates a YAML formatted object based on a provided JSON schema, including custom attributes like `subtype` for enhanced input types.
 * If a `ref` object is provided, it will use the values from the `ref` as defaults for the schema properties.
 * The result is returned as a YAML string with comments.
 * 
 * @param {Object} args - The arguments for the function.
 * @param {string|Object} args.schema - The JSON schema to base the user prompts on.
 * @param {string|Object} [args.ref] - Optional. A reference object or file path/URL to use for default values.
 * @param {string} [args.format="json"] - Optional. The format of the output. Can be "json", "yaml", or "all".
 * @returns {Promise<string>} The generated or revised YAML document as a string.
 */
export default async ({ schema, ref, format = "json" }) => {

  // Load the schema
  schema = await loadSchema(schema);

  // Load the ref (pre-existing object) if provided
  let refObject = {};
  if (ref) {
    refObject = await loadRef(ref);
  }

  // Ensure that schema is properly loaded
  if (!schema || typeof schema !== 'object') {
    throw new Error('Failed to load or parse the schema.');
  }

  const requiredFields = schema.required || [];
  const resultObject = await collectInputsForSchema(schema, '', requiredFields, refObject);

  // Convert the resulting object into a YAML document with comments
  const yamlDoc = constructYamlDocument(resultObject, schema);

  if (format === "json") return yamlDoc.toJSON();
  else if (format === "yaml") return yamlDoc.toString();
  else if (format === "all") return {
    json: yamlDoc.toJSON(),
    yaml: yamlDoc.toString()
  }
  else throw new Error('Invalid format provided');
};

/**
 * Recursively collects user inputs based on the provided schema.
 * Supports nested objects, arrays, default values, optional fields, oneOf, anyOf, allOf.
 * Uses `ref` values if provided for default inputs. If the value is `undefined`, it will return `null`.
 * 
 * @param {Object} schema - JSON Schema object to base the prompts on.
 * @param {string} path - Current path in the schema (for nested objects).
 * @param {Array<string>} requiredFields - List of required fields for the current schema.
 * @param {Object} refObject - The reference object to use for default values (if available).
 * @returns {Promise<Object>} The collected input as an object.
 */
async function collectInputsForSchema(schema, path = '', requiredFields = [], refObject = {}) {
  const obj = { ...refObject };  // Start with the refObject if available

  // Process schema properties
  if (schema.properties) {
    for (const [key, value] of Object.entries(schema.properties)) {
      obj[key] = await processSchemaProperty(key, value, path, requiredFields, obj[key], schema);
      if (obj[key] === undefined) {
        obj[key] = null;  // Convert undefined to null
      }
    }
  }

  // Process schema arrays (`items` support)
  if (schema.type === 'array' && schema.items) {
    obj[path.trim()] = await processArrayItems(schema.items, path);
  }

  // Process schema oneOf
  if (schema.oneOf) {
    const selectedOneOf = await processOneOf(schema, path, obj);
    if (selectedOneOf) {
      Object.assign(obj, selectedOneOf);
    }
  }

  // Process schema anyOf
  if (schema.anyOf) {
    const selectedAnyOf = await processAnyOf(schema, path, obj);
    if (selectedAnyOf) {
      Object.assign(obj, selectedAnyOf);
    }
  }

  // Process schema allOf
  if (schema.allOf) {
    for (const subSchema of schema.allOf) {
      const collectedSubSchema = await collectInputsForSchema(subSchema, path, subSchema.required || [], obj);
      Object.assign(obj, collectedSubSchema);
    }
  }

  return obj;
}

/**
 * Process `items` for array types in a JSON schema.
 * Supports nested objects, `oneOf`, `anyOf`, `allOf`, and `$ref` within the `items` schema.
 * 
 * @param {Object} itemsSchema - The schema defining the array items.
 * @param {string} path - The current path in the schema.
 * @param {Object} rootSchema - The root schema to resolve $refs.
 * @returns {Promise<Array>} The collected array items.
 */
async function processArrayItems(itemsSchema, path, rootSchema) {
  const arrayItems = [];
  let addMore = true;
  let index = 0;

  while (addMore) {
    const itemPath = `${path}[${index}]`;

    let processedItem = {};

    // Forward resolution for items under `oneOf`, `anyOf`, `allOf`, or `$ref`
    if (itemsSchema.$ref) {
      // Resolve the $ref from the root schema
      const refPath = itemsSchema.$ref.replace('#/$defs/', '');
      const refSchema = rootSchema.$defs[refPath];
      if (!refSchema) {
        throw new Error(`Reference ${itemsSchema.$ref} not found in $defs.`);
      }
      processedItem = await collectInputsForSchema(refSchema, itemPath, refSchema.required || [], {}, rootSchema);
    } else if (itemsSchema.oneOf) {
      // If `oneOf` is used, allow the user to select one of the available options
      processedItem = await processOneOf(itemsSchema, itemPath, {}, rootSchema);
    } else if (itemsSchema.anyOf) {
      // If `anyOf` is used, allow the user to select multiple of the available options
      processedItem = await processAnyOf(itemsSchema, itemPath, {}, rootSchema);
    } else if (itemsSchema.allOf) {
      // If `allOf` is used, process all sub-schemas and merge results
      for (const subSchema of itemsSchema.allOf) {
        const collectedSubSchema = await collectInputsForSchema(subSchema, itemPath, subSchema.required || [], {}, rootSchema);
        Object.assign(processedItem, collectedSubSchema);
      }
    } else {
      // Handle primitive types or nested objects without `$ref`, `oneOf`, `anyOf`, `allOf`
      const promptType = getPromptType(itemsSchema.type, itemsSchema.subtype);
      const answer = await fnetPrompt([
        {
          type: promptType,
          name: itemPath,
          message: `Enter the value for ${itemPath}:`,
        }
      ]);
      processedItem = answer[itemPath];
    }

    // Add the processed item to the array
    arrayItems.push(processedItem);

    // Ask user if they want to add more items to the array
    const { moreItems } = await fnetPrompt([
      {
        type: 'confirm',
        name: 'moreItems',
        message: 'Do you want to add another item to the array?',
        initial: false
      }
    ]);

    addMore = moreItems;
    index++;
  }

  return arrayItems;
}

/**
 * Constructs a YAML document from the provided object and schema.
 * Adds comments recursively based on the schema's `description` and `default` values.
 * 
 * @param {Object} obj - The object to convert to a YAML document.
 * @param {Object} schema - The schema to use for adding comments to the YAML.
 * @returns {Document} The constructed YAML document.
 */
function constructYamlDocument(obj, schema) {
  const yamlDoc = new Document(obj);

  // Recursive helper function to add comments
  function addComments(node, schemaNode) {
    if (!schemaNode || typeof schemaNode !== 'object') return;

    if (schemaNode.properties) {
      for (const [key, value] of Object.entries(schemaNode.properties)) {
        // Find the pair (key-value) node in the YAML document
        const pair = node.items.find((item) => isPair(item) && item.key.value === key);

        if (pair) {
          // Add description as a comment before the key
          if (value.description) {
            pair.key.commentBefore = value.description;
          }

          // Add default value as a comment to the value node
          if (value.default !== undefined && isScalar(pair.value)) {
            pair.value.comment = `Default: ${value.default}`;
          }

          // Recursively handle nested objects
          if (value.type === 'object' && pair.value) {
            addComments(pair.value, value);
          }
        }
      }
    }
  }

  // Start recursion
  addComments(yamlDoc.contents, schema);

  return yamlDoc;
}

/**
 * Function to determine the Enquirer prompt type based on JSON Schema's type and subtype.
 *
 * @param {string} type - JSON Schema property 'type'.
 * @param {string} [subtype] - Optional custom 'subtype' for more specific prompt.
 * @returns {string} The Enquirer prompt type.
 */
function getPromptType(type, subtype) {
  // If subtype is provided, prioritize it
  if (subtype) {
    switch (subtype) {
      case 'password':
        return 'password'; // Secure input
      case 'autocomplete':
        return 'autocomplete'; // Autocomplete for lists
      case 'multiselect':
        return 'multiselect'; // Allow multiple selections
      case 'select':
        return 'select'; // Single select from list
      // Add more subtypes as needed
      default:
        console.warn(`Unknown subtype: ${subtype}, falling back to default type.`);
        break;
    }
  }

  // Map JSON Schema 'type' to Enquirer prompt types
  switch (type) {
    case 'string':
      return 'input'; // Default string input
    case 'number':
    case 'integer':
      return 'numeral'; // Number input
    case 'boolean':
      return 'confirm'; // Yes/No confirmation
    case 'array':
      return 'multiselect'; // Multiple choice for arrays
    case 'object':
      return 'form'; // Object input, can be a form
    default:
      console.warn(`Unknown JSON Schema type: ${type}, falling back to 'input'.`);
      return 'input'; // Fallback to 'input' for unknown types
  }
}

/**
 * Loads a schema or reference object from a file path, URL, or directly from an object.
 * 
 * @param {string|Object} source - The source of the schema or ref object.
 * @returns {Promise<Object>} The loaded and parsed object.
 */
async function loadSchema(source) {
  if (typeof source === 'object') {
    return source;  // Direct object, return as is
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

/**
 * Loads a reference object from a file path, URL, or directly from an object.
 * This is similar to `loadSchema` but for the `ref` object.
 * 
 * @param {string|Object} source - The source of the reference object.
 * @returns {Promise<Object>} The loaded and parsed reference object.
 */
async function loadRef(source) {
  return await loadSchema(source);  // For simplicity, we use the same loading logic as for schemas
}

/**
 * Process a single schema property and collect the corresponding user input.
 * Uses values from `refObject` as defaults if available.
 * Handles `oneOf`, `anyOf`, `allOf`, and `$ref` if present in the value.
 * 
 * @param {string} key - Property key in the schema.
 * @param {Object} value - Schema property object.
 * @param {string} path - Current path in the schema (for nested objects).
 * @param {Array<string>} requiredFields - List of required fields for the current schema.
 * @param {any} existingValue - The value from the `refObject` to be used as default (if available).
 * @param {Object} rootSchema - The root schema to resolve $refs.
 * @returns {Promise<any>} The collected or defaulted user input for the property.
 */
async function processSchemaProperty(key, value, path, requiredFields, existingValue, rootSchema) {
  const fullPath = `${path}${key}`;
  const isRequired = requiredFields.includes(key);
  const defaultValue = value.default;
  const hasDefault = defaultValue !== undefined;

  // If the property has a $ref, resolve it from $defs in the root schema
  if (value.$ref) {
    const refPath = value.$ref.replace('#/$defs/', '');
    value = rootSchema.$defs[refPath];
    if (!value) {
      throw new Error(`Reference ${value.$ref} not found in $defs.`);
    }
  }

  // If existingValue is provided, use it as the initial value
  const initialValue = existingValue !== undefined ? existingValue : (hasDefault ? defaultValue : undefined);

  // Handle nested objects
  if (value.type === 'object') {
    const nextRequiredFields = value.required || [];
    return await collectInputsForSchema(value, `${fullPath}.`, nextRequiredFields, existingValue || {}, rootSchema);
  }

  // Handle arrays
  if (value.type === 'array' && value.items) {
    return await processArrayItems(value.items, fullPath, rootSchema);
  }

  // Handle oneOf in value
  if (value.oneOf) {
    return await processOneOf(value, fullPath, existingValue || {}, rootSchema);
  }

  // Handle anyOf in value
  if (value.anyOf) {
    return await processAnyOf(value, fullPath, existingValue || {}, rootSchema);
  }

  // Handle allOf in value
  if (value.allOf) {
    let combinedResult = {};
    for (const subSchema of value.allOf) {
      const collectedSubSchema = await collectInputsForSchema(subSchema, `${fullPath}.`, subSchema.required || [], existingValue || {}, rootSchema);
      Object.assign(combinedResult, collectedSubSchema);
    }
    return combinedResult;
  }

  const promptType = getPromptType(value.type, value.subtype);

  // Handle primitive types
  const answer = await fnetPrompt([
    {
      type: promptType,
      name: key,
      message: `${value.description || `Enter the value for ${fullPath}:`}${isRequired ? ' (required)' : ''}${initialValue !== undefined ? ` [Current: ${initialValue}]` : ''}`,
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
    }
  ]);

  return answer[key] !== '' ? answer[key] : initialValue;
}

/**
 * Process `oneOf` in the schema, allowing the user to select a specific option and collect inputs for the selected schema.
 * 
 * @param {Object} schema - The schema object containing `oneOf`.
 * @param {string} path - The current path in the schema (for nested objects).
 * @param {Object} refObject - The reference object for defaults (if available).
 * @returns {Promise<Object>} The collected input for the selected option.
 */
async function processOneOf(schema, path, refObject) {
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

/**
 * Process `anyOf` in the schema, allowing the user to select multiple options and collect inputs for the selected schemas.
 * 
 * @param {Object} schema - The schema object containing `anyOf`.
 * @param {string} path - The current path in the schema (for nested objects).
 * @param {Object} refObject - The reference object for defaults (if available).
 * @returns {Promise<Object>} The collected input for the selected options.
 */
async function processAnyOf(schema, path, refObject) {
  const choices = schema.anyOf.map((option, index) => {
    const propertiesHint = Object.keys(option.properties || {}).join(', ');  // Get property names for the option hint
    const description = option.description || propertiesHint || 'No description available';
    return {
      name: `Option ${index + 1} (${description})`,  // Use description or properties to describe the option
      value: index,
      description: option.description || `Properties: ${propertiesHint}`,
      schema: option,
    };
  });

  const { selectedOptions } = await fnetPrompt([
    {
      type: 'multiselect',
      name: 'selectedOptions',
      message: 'Choose the options that best fit:',
      choices,
    }
  ]);

  let collectedInputs = {};
  for (const selectedIndex of selectedOptions) {
    const selectedChoice = choices.find(choice => choice.value === selectedIndex || choice.name === selectedIndex);
    if (selectedChoice) {
      const selectedSchema = selectedChoice.schema;
      const nextRequiredFields = selectedSchema.required || [];
      const collectedInput = await collectInputsForSchema(selectedSchema, path, nextRequiredFields, refObject);
      Object.assign(collectedInputs, collectedInput);
    }
  }

  return collectedInputs;
}