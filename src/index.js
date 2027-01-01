import fnetYaml from '@fnet/yaml';

import collectInputsForSchema from "./collectInputsForSchema";
import constructYamlDocument from './constructYamlDocument';
import { BackSignal, OMIT_VALUE, createSession } from './ask';
import { cloneRef } from './xPrompt';

/**
 * @typedef {Object} Input
 * @property {string|Object} schema - The JSON schema to base the user prompts on. Can be a file path, URL, or direct object.
 * @property {string|Object} [ref] - Optional. A reference object or file path/URL to use for default values.
 * @property {('json'|'yaml'|'all')} [format="json"] - Optional. The format of the output. Can be "json", "yaml", or "all".
 */

/**
 * @typedef {Object} AllFormats
 * @property {Object} json - The generated object in JSON format.
 * @property {string} yaml - The generated YAML document as a string with comments.
 */

/**
 * @typedef {Object|string|AllFormats} Output - The output can be a JSON object, YAML string, or an object with both formats.
 */

/**
 * Generates an object based on a provided JSON schema, with interactive prompts for user input.
 * Supports custom attributes like `subtype` and `x-prompt` for enhanced input types and customized prompts.
 * If a `ref` object is provided, it will use the values from the `ref` as defaults for the schema properties.
 *
 * Features:
 * - Full JSON Schema validation (string, number, array, object constraints)
 * - Support for complex schemas (oneOf, anyOf, allOf, if/then/else, dependencies)
 * - Custom prompt types via x-prompt attribute
 * - Reference resolution (local, remote, file)
 * - Interactive navigation between prompts (back and skip)
 *
 * @param {Input} args - The options for generating the object.
 * @returns {Promise<Output>} The generated object in the requested format(s).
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
  const session = createSession();
  let resultObject;

  while (true) {
    session.beginWalk();
    const walkRef = cloneRef(refObject);
    try {
      resultObject = await collectInputsForSchema(schema, '', requiredFields, walkRef, { rootSchema: schema, session });
      break;
    } catch (err) {
      if (err instanceof BackSignal) {
        continue;
      }
      throw err;
    }
  }
  session.flushNotes?.();

  // A schema whose root is an array: the walk keeps the items under an empty key.
  if (schema.type === 'array' && resultObject && typeof resultObject === 'object' && !Array.isArray(resultObject)) {
    const keys = Object.keys(resultObject);
    if (keys.length === 1 && Object.hasOwn(resultObject, '')) {
      resultObject = resultObject[''];
    } else if (keys.length === 0) {
      resultObject = [];
    }
  }
  if (resultObject === OMIT_VALUE) {
    resultObject = schema.type === 'array' ? [] : {};
  }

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
