import Node from "../src";

import fnetYaml  from '@fnet/yaml';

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

export default async (args) => {
  const schemaSource = args.schema; // Could be a URL, a file path, or a direct object
  const schema = await loadSchema(schemaSource);
  // Assuming 'Node' is the function from @fnet/object-from-schema library
  return await Node({ schema });
};