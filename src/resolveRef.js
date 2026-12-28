import path from 'path';
import { resolveLocalRef } from '@fnet/schema';
import fnetYaml from '@fnet/yaml';
import { handleRefError, handleCircularError } from './errorHandler';
import schemaCache from './schemaCache';

/**
 * Find a schema carrying `$anchor: name` anywhere inside `root` (fallback for non-standard
 * locations such as `components:` that `@fnet/schema`'s `collectAnchors` does not traverse).
 *
 * @param {any} schema - Where to look.
 * @param {string} name - The anchor name, without leading `#`.
 * @param {Set} [seen] - Cycle guard.
 * @returns {Object|undefined} The matching schema, or undefined.
 */
export function findAnchor(schema, name, seen = new Set()) {
  if (schema === null || typeof schema !== 'object' || seen.has(schema)) return undefined;
  seen.add(schema);
  if (!Array.isArray(schema) && schema.$anchor === name) return schema;
  for (const value of Object.values(schema)) {
    const found = findAnchor(value, name, seen);
    if (found) return found;
  }
  return undefined;
}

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

  // Check if we've already resolved this reference in the cache.
  // Local refs are scoped to rootSchema; file refs are keyed by absolute resolved path.
  const isLocal = ref.startsWith('#');
  const isRemote = ref.startsWith('http://') || ref.startsWith('https://');
  const filePath = (!isLocal && !isRemote) ? path.resolve(cwd, ref) : null;
  const cacheKey = isLocal ? ref : (isRemote ? ref : filePath);
  const cachedRef = schemaCache.getRef(cacheKey, isLocal ? rootSchema : undefined);
  if (cachedRef) {
    return cachedRef;
  }

  // Local reference (e.g., "#/$defs/person" or "#address")
  if (isLocal) {
    try {
      const resolved = resolveLocalRef(rootSchema, ref);
      if (resolved.ok) {
        schemaCache.setRef(ref, resolved.target, rootSchema);
        return resolved.target;
      }
      if (ref.length > 1 && !ref.startsWith('#/')) {
        const anchored = findAnchor(rootSchema, ref.slice(1));
        if (anchored) {
          schemaCache.setRef(ref, anchored, rootSchema);
          return anchored;
        }
      }
      throw new Error(resolved.reason);
    } catch (error) {
      throw new Error(handleRefError(error, ref));
    }
  }

  // Remote reference (e.g., "http://example.com/schema.json")
  if (isRemote) {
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

      schemaCache.setRef(cacheKey, schema);
      return schema;
    } catch (error) {
      throw new Error(handleRefError(error, ref));
    }
  }

  // File reference (e.g., "./schema.json" or "../schemas/person.yaml")
  try {
    const { parsed } = await fnetYaml({ file: filePath });

    // Process any $refs in the loaded schema
    if (parsed.$ref) {
      const resolvedSchema = await resolveRef(parsed.$ref, parsed, {
        cwd: path.dirname(filePath),
        refChain: newRefChain
      });
      schemaCache.setRef(cacheKey, resolvedSchema);
      return resolvedSchema;
    }

    schemaCache.setRef(cacheKey, parsed);
    return parsed;
  } catch (error) {
    throw new Error(handleRefError(error, ref));
  }
}
