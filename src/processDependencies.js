import collectInputsForSchema from "./collectInputsForSchema";
import processSchemaProperty from "./processSchemaProperty";
import { OMIT_VALUE } from './ask';
import { allowsNull } from './xPrompt';

/**
 * Process dependencies in a JSON schema.
 * Handles both dependentRequired and dependentSchemas.
 *
 * @param {Object} schema - The schema containing dependencies.
 * @param {string} path - The current path in the schema.
 * @param {Object} data - The current data object to evaluate against the dependencies.
 * @param {Object} options - Additional options.
 * @param {Object} options.rootSchema - The root schema to resolve $refs.
 * @param {Object} options.session - Active per-call prompt session.
 * @returns {Promise<Object>} The collected data with dependencies resolved.
 */
export default async function processDependencies(schema, path, data, { rootSchema, session } = {}) {
  let result = { ...data };

  // Process dependentRequired
  if (schema.dependentRequired) {
    result = await processDependentRequired(schema.dependentRequired, path, result, { rootSchema, session, schema });
  }

  // Process dependentSchemas
  if (schema.dependentSchemas) {
    result = await processDependentSchemas(schema.dependentSchemas, path, result, { rootSchema, session });
  }

  // Legacy "dependencies" keyword (for backward compatibility)
  if (schema.dependencies) {
    result = await processLegacyDependencies(schema.dependencies, path, result, { rootSchema, session, schema });
  }

  return result;
}

/**
 * Process dependentRequired in a JSON schema.
 */
async function processDependentRequired(dependentRequired, path, data, { rootSchema, session, schema }) {
  let result = { ...data };

  for (const [property, requiredFields] of Object.entries(dependentRequired)) {
    // If the property exists in the data and is truthy, make sure the required fields are also present
    if (data[property] !== undefined && data[property]) {
      for (const field of requiredFields) {
        if (result[field] === undefined) {
          session.log(`Because "${property}" is present, "${field}" is also required.`);

          const value = await askDependent(field, property, schema, path, result, { rootSchema, session });
          if (value !== OMIT_VALUE && value !== undefined) {
            result[field] = value;
          }
        }
      }
    }
  }

  return result;
}

/**
 * Ask for a field that became required because another property is there.
 */
async function askDependent(field, property, schema, path, data, { rootSchema, session }) {
  const fieldSchema = schema?.properties?.[field] || rootSchema?.properties?.[field];

  if (fieldSchema) {
    const value = await processSchemaProperty(field, fieldSchema, path, [field], data[field], { rootSchema, session });
    if (value === OMIT_VALUE || value === undefined) {
      return allowsNull(fieldSchema) ? null : OMIT_VALUE;
    }
    return value;
  }

  return await session.ask({
    path: `${path}${field}`,
    message: `Enter value for ${field} (required):`,
    kind: 'input',
    type: 'input',
    required: true,
    secret: false,
    skippable: false,
    validate: (input) => {
      if (input === null || input === undefined || input === '') {
        return `${field} is required because ${property} is present.`;
      }
      return true;
    },
  });
}

/**
 * Process dependentSchemas in a JSON schema.
 */
async function processDependentSchemas(dependentSchemas, path, data, { rootSchema, session }) {
  let result = { ...data };

  for (const [property, schema] of Object.entries(dependentSchemas)) {
    if (data[property] !== undefined && data[property]) {
      session.log(`Because "${property}" is present, additional properties are required.`);

      const dependentData = await collectInputsForSchema(
        schema,
        path,
        schema.required || [],
        result,
        { rootSchema, session }
      );

      if (dependentData && typeof dependentData === 'object' && !Array.isArray(dependentData)) {
        result = dependentData;
      }
    }
  }

  return result;
}

/**
 * Process legacy dependencies in a JSON schema.
 */
async function processLegacyDependencies(dependencies, path, data, { rootSchema, session, schema }) {
  let result = { ...data };

  for (const [property, dependency] of Object.entries(dependencies)) {
    if (data[property] !== undefined && data[property]) {
      if (Array.isArray(dependency)) {
        for (const field of dependency) {
          if (result[field] === undefined) {
            session.log(`Because "${property}" is present, "${field}" is also required.`);

            const value = await askDependent(field, property, schema, path, result, { rootSchema, session });
            if (value !== OMIT_VALUE && value !== undefined) {
              result[field] = value;
            }
          }
        }
      } else if (typeof dependency === 'object') {
        session.log(`Because "${property}" is present, additional properties are required.`);

        const dependentData = await collectInputsForSchema(
          dependency,
          path,
          dependency.required || [],
          result,
          { rootSchema, session }
        );

        if (dependentData && typeof dependentData === 'object' && !Array.isArray(dependentData)) {
          result = dependentData;
        }
      }
    }
  }

  return result;
}
