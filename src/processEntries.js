import processSchemaProperty from './processSchemaProperty';
import { violationOf } from './checkValue';
import { OMIT_VALUE } from './ask';
import { allowsNull } from './xPrompt';

/**
 * The entries of a map: an object whose names the schema does not list, such as `env`.
 *
 * The schema gives what a value is (`additionalProperties` as a schema, or `patternProperties`
 * by the shape of the name) and the one who answers gives the names. So each entry is two
 * questions, the name and then the value, and a yes or no before each entry.
 */

const isSchema = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Whether a schema describes entries to ask for.
 * `additionalProperties: true` (or left out) allows any entry and describes none, so it asks
 * nothing, as before.
 *
 * @param {Object} node - The schema of the object.
 * @returns {boolean}
 */
export function hasEntries(node) {
  return isSchema(node.additionalProperties)
    || (isSchema(node.patternProperties) && Object.keys(node.patternProperties).length > 0);
}

// The schema of the value of an entry, by its name: the first pattern that fits, then
// additionalProperties. `false` there means the name is not allowed; nothing means any value,
// which is asked as a text.
function schemaOfEntry(node, name) {
  for (const [pattern, schema] of Object.entries(node.patternProperties || {})) {
    try {
      if (new RegExp(pattern).test(name)) return schema;
    } catch (error) {
      console.warn(`Invalid regex pattern: ${pattern}`);
    }
  }

  if (node.additionalProperties === false) return undefined;
  return isSchema(node.additionalProperties) && Object.keys(node.additionalProperties).length > 0
    ? node.additionalProperties
    : { type: 'string' };
}

/**
 * Ask for the entries of a map and put them into the object.
 *
 * @param {Object} node - The schema of the object.
 * @param {string} path - The current path in the schema.
 * @param {Object} obj - The object collected so far; entries are added to it.
 * @param {Object} options - Additional options.
 * @param {Object} options.rootSchema - The root schema to resolve $refs.
 * @param {Object} options.session - Active per-call prompt session.
 * @returns {Promise<Object>} The same object.
 */
export default async function processEntries(node, path, obj, { rootSchema, session } = {}) {
  const where = path.replace(/\.$/, '') || 'the object';
  const { minProperties, maxProperties } = node;
  const count = () => Object.keys(obj).length;

  const checkName = (input) => {
    const name = typeof input === 'string' ? input.trim() : '';
    if (name === '') return 'A name is required.';
    if (Object.hasOwn(obj, name) || Object.hasOwn(node.properties || {}, name)) return `${where} already has ${name}.`;

    if (isSchema(node.propertyNames)) {
      const violation = violationOf({ type: 'string', ...node.propertyNames }, name, '', { rootSchema });
      if (violation !== null) return violation.message;
    }

    if (schemaOfEntry(node, name) === undefined) {
      return `The name must match one of: ${Object.keys(node.patternProperties || {}).join(', ')}`;
    }

    return true;
  };

  let first = true;
  let step = 0;
  while (maxProperties === undefined || count() < maxProperties) {
    // Below the least number of entries there is nothing to choose: the next one is asked.
    if (minProperties === undefined || count() >= minProperties) {
      const more = await session.ask({
        path: `${where}[entry-more-${step}]`,
        message: `Do you want to add ${first ? 'an' : 'another'} entry to ${where}?`,
        kind: 'confirm',
        type: 'confirm',
        required: false,
        secret: false,
        skippable: false,
        initial: false,
      });
      if (!more || more === OMIT_VALUE) break;
    }
    first = false;

    const rawName = await session.ask({
      path: `${where}[entry-name-${step}]`,
      message: `Name of the entry in ${where}:`,
      kind: 'input',
      type: 'input',
      required: true,
      secret: false,
      skippable: false,
      validate: checkName,
    });
    const name = String(rawName).trim();
    const entrySchema = schemaOfEntry(node, name);

    const value = await processSchemaProperty(name, entrySchema, path, [name], undefined, { rootSchema, session });
    if (value === OMIT_VALUE || value === undefined) {
      if (allowsNull(entrySchema)) {
        obj[name] = null;
      } else {
        delete obj[name];
      }
    } else {
      obj[name] = value;
    }
    step++;
  }

  return obj;
}
