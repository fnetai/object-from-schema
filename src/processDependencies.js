import fnetPrompt from '@fnet/prompt';
import collectInputsForSchema from "./collectInputsForSchema";
import processSchemaProperty from "./processSchemaProperty";

/**
 * Process dependencies in a JSON schema.
 * Handles both dependentRequired and dependentSchemas.
 *
 * @param {Object} schema - The schema containing dependencies.
 * @param {string} path - The current path in the schema.
 * @param {Object} data - The current data object to evaluate against the dependencies.
 * @param {Object} options - Additional options.
 * @param {Object} options.rootSchema - The root schema to resolve $refs.
 * @returns {Promise<Object>} The collected data with dependencies resolved.
 */
export default async function processDependencies(schema, path, data, { rootSchema }) {
  let result = { ...data };

  // Process dependentRequired
  if (schema.dependentRequired) {
    result = await processDependentRequired(schema.dependentRequired, path, result, { rootSchema, schema });
  }

  // Process dependentSchemas
  if (schema.dependentSchemas) {
    result = await processDependentSchemas(schema.dependentSchemas, path, result, { rootSchema });
  }

  // Legacy "dependencies" keyword (for backward compatibility)
  if (schema.dependencies) {
    result = await processLegacyDependencies(schema.dependencies, path, result, { rootSchema, schema });
  }

  return result;
}

/**
 * Process dependentRequired in a JSON schema.
 *
 * @param {Object} dependentRequired - The dependentRequired object.
 * @param {string} path - The current path in the schema.
 * @param {Object} data - The current data object.
 * @param {Object} options - Additional options.
 * @returns {Promise<Object>} The collected data with required dependencies.
 */
async function processDependentRequired(dependentRequired, path, data, { rootSchema, schema }) {
  let result = { ...data };

  for (const [property, requiredFields] of Object.entries(dependentRequired)) {
    // If the property exists in the data and is truthy, make sure the required fields are also present
    if (data[property] !== undefined && data[property]) {
      for (const field of requiredFields) {
        if (result[field] === undefined) {
          // Prompt for the required field
          console.log(`Because "${property}" is present, "${field}" is also required.`);

          result[field] = await askDependent(field, property, schema, path, result, { rootSchema });
        }
      }
    }
  }

  return result;
}

/**
 * Ask for a field that became required because another property is there.
 *
 * The field is a property of the same object, so it is asked the way a property is: with its
 * description, its type and its checks. A field the schema says nothing about is a text.
 *
 * @param {string} field - The name of the field.
 * @param {string} property - The property it depends on.
 * @param {Object} schema - The schema of the object that holds both.
 * @param {string} path - The current path in the schema.
 * @param {Object} data - The object collected so far.
 * @param {Object} options - Additional options.
 * @param {Object} options.rootSchema - The root schema to resolve $refs.
 * @returns {Promise<any>} The answer.
 */
async function askDependent(field, property, schema, path, data, { rootSchema }) {
  const fieldSchema = schema?.properties?.[field] || rootSchema?.properties?.[field];

  if (fieldSchema) {
    const value = await processSchemaProperty(field, fieldSchema, path, [field], data[field], { rootSchema });
    return value === undefined ? null : value;
  }

  const answer = await fnetPrompt([
    {
      type: 'input',
      name: 'value',  // not the field: a dot in a name is read as a path
      message: `Enter value for ${field} (required):`,
      validate: (input) => {
        if (input === null || input === undefined || input === '') {
          return `${field} is required because ${property} is present.`;
        }
        return true;
      }
    }
  ]);

  return answer.value;
}

/**
 * Process dependentSchemas in a JSON schema.
 *
 * @param {Object} dependentSchemas - The dependentSchemas object.
 * @param {string} path - The current path in the schema.
 * @param {Object} data - The current data object.
 * @param {Object} options - Additional options.
 * @param {Object} options.rootSchema - The root schema to resolve $refs.
 * @returns {Promise<Object>} The collected data with schema dependencies.
 */
async function processDependentSchemas(dependentSchemas, path, data, { rootSchema }) {
  let result = { ...data };

  for (const [property, schema] of Object.entries(dependentSchemas)) {
    // If the property exists in the data and is truthy, apply the dependent schema
    if (data[property] !== undefined && data[property]) {
      console.log(`Because "${property}" is present, additional properties are required.`);

      // Process the dependent schema
      const dependentData = await collectInputsForSchema(
        schema,
        path,
        schema.required || [],
        result,
        { rootSchema }
      );

      // Merge the results
      result = { ...result, ...dependentData };
    }
  }

  return result;
}

/**
 * Process legacy dependencies in a JSON schema.
 *
 * @param {Object} dependencies - The dependencies object.
 * @param {string} path - The current path in the schema.
 * @param {Object} data - The current data object.
 * @param {Object} options - Additional options.
 * @param {Object} options.rootSchema - The root schema to resolve $refs.
 * @returns {Promise<Object>} The collected data with dependencies resolved.
 */
async function processLegacyDependencies(dependencies, path, data, { rootSchema, schema }) {
  let result = { ...data };

  for (const [property, dependency] of Object.entries(dependencies)) {
    // If the property exists in the data and is truthy
    if (data[property] !== undefined && data[property]) {
      // If the dependency is an array, treat it like dependentRequired
      if (Array.isArray(dependency)) {
        for (const field of dependency) {
          if (result[field] === undefined) {
            console.log(`Because "${property}" is present, "${field}" is also required.`);

            result[field] = await askDependent(field, property, schema, path, result, { rootSchema });
          }
        }
      }
      // If the dependency is an object, treat it like a dependentSchema
      else if (typeof dependency === 'object') {
        console.log(`Because "${property}" is present, additional properties are required.`);

        const dependentData = await collectInputsForSchema(
          dependency,
          path,
          dependency.required || [],
          result,
          { rootSchema }
        );

        result = { ...result, ...dependentData };
      }
    }
  }

  return result;
}
