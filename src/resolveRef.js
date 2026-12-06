import path from 'path';
import fnetYaml from '@fnet/yaml';
import { handleRefError, handleCircularError } from './errorHandler';
import schemaCache from './schemaCache';

/**
 * Resolves a JSON Schema $ref.
 * Supports local references, remote references, and file references.
 * Handles circular references gracefully.
 *
 * @param {string} ref - The $ref to resolve.
 * @param {Object} rootSchema - The root schema to resolve local references.
 * @param {Object} options - Additional options.
 * @param {string} [options.cwd] - The current working directory for resolving file references.
 * @param {Object} [options.cache] - A cache of already resolved references.
 * @param {Array<string>} [options.refChain] - The chain of references being resolved (for circular detection).
 * @returns {Promise<Object>} The resolved schema.
 */
export default async function resolveRef(ref, rootSchema, { cwd = process.cwd(), refChain = [] } = {}) {
  // Check for circular references
  if (refChain.includes(ref)) {
    throw new Error(handleCircularError(ref, refChain));
  }

  // Add this ref to the chain
  const newRefChain = [...refChain, ref];

  // Check if we've already resolved this reference in the cache
  const cachedRef = schemaCache.getRef(ref);
  if (cachedRef) {
    return cachedRef;
  }

  // Local reference (e.g., "#/$defs/person")
  if (ref.startsWith('#')) {
    try {
      // A name and not a path ("#address"): the schema that has it as its $anchor
      if (ref.length > 1 && !ref.startsWith('#/')) {
        const anchored = findAnchor(rootSchema, ref.substring(1));
        if (!anchored) {
          throw new Error(`Reference ${ref} not found in schema.`);
        }

        schemaCache.setRef(ref, anchored);
        return anchored;
      }

      const parts = ref.substring(1).split('/').filter(Boolean);
      let schema = rootSchema;

      for (const part of parts) {
        if (!schema[part]) {
          throw new Error(`Reference ${ref} not found in schema.`);
        }
        schema = schema[part];
      }

      schemaCache.setRef(ref, schema);
      return schema;
    } catch (error) {
      throw new Error(handleRefError(error, ref));
    }
  }

  // Remote reference (e.g., "http://example.com/schema.json")
  if (ref.startsWith('http://') || ref.startsWith('https://')) {
    try {
      const response = await fetch(ref);
      if (!response.ok) {
        throw new Error(`Failed to fetch ${ref}: ${response.statusText}`);
      }

      const contentType = response.headers.get('content-type');
      let schema;

      if (contentType && contentType.includes('application/json')) {
        schema = await response.json();
      } else {
        // Try to parse as YAML
        const text = await response.text();
        try {
          const { parsed } = await fnetYaml({ content: text });
          schema = parsed;
        } catch (error) {
          throw new Error(`Failed to parse ${ref} as JSON or YAML: ${error.message}`);
        }
      }

      // Process any $refs in the loaded schema
      if (schema.$ref) {
        schema = await resolveRef(schema.$ref, schema, { cwd, refChain: newRefChain });
      }

      schemaCache.setRef(ref, schema);
      return schema;
    } catch (error) {
      throw new Error(handleRefError(error, ref));
    }
  }

  // File reference (e.g., "./schema.json" or "../schemas/person.yaml")
  try {
    const filePath = path.resolve(cwd, ref);
    const { parsed } = await fnetYaml({ file: filePath });

    // Process any $refs in the loaded schema
    if (parsed.$ref) {
      const resolvedSchema = await resolveRef(parsed.$ref, parsed, {
        cwd: path.dirname(filePath),
        refChain: newRefChain
      });
      schemaCache.setRef(ref, resolvedSchema);
      return resolvedSchema;
    }

    schemaCache.setRef(ref, parsed);
    return parsed;
  } catch (error) {
    throw new Error(handleRefError(error, ref));
  }
}

/**
 * The schema inside a schema that carries a name as its `$anchor`.
 *
 * @param {any} schema - Where to look.
 * @param {string} name - The anchor, without the `#`.
 * @param {Set} [seen] - What was looked at, so that a schema that holds itself ends.
 * @returns {Object|undefined} The schema, or undefined when no schema has that anchor.
 */
function findAnchor(schema, name, seen = new Set()) {
  if (schema === null || typeof schema !== 'object' || seen.has(schema)) return undefined;
  seen.add(schema);

  if (!Array.isArray(schema) && schema.$anchor === name) return schema;

  for (const value of Object.values(schema)) {
    const found = findAnchor(value, name, seen);
    if (found) return found;
  }

  return undefined;
}
