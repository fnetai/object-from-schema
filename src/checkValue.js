import { handleValidationError } from './errorHandler';
import {
  validateString,
  validateNumber,
  validateFormat,
  validateEnum,
  validateConst,
  validateType
} from './validators';

/**
 * Whether one value (a text, a number, a yes or no) is what its schema allows.
 *
 * It is asked in two places, a property and an item of an array, so it is written once here.
 */

// The keywords that are read for one value. A `not` that holds none of them says something
// this node cannot check, and is left alone.
const VALUE_KEYWORDS = [
  'type', 'enum', 'const', 'format', 'minLength', 'maxLength', 'pattern',
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'not'
];

// The formats that validateFormat knows; any other format is let through there.
const KNOWN_FORMATS = ['email', 'uri', 'url', 'date', 'date-time', 'time', 'ipv4', 'ipv6'];

const canBeChecked = (schema) => schema !== null && typeof schema === 'object' && !Array.isArray(schema)
  && VALUE_KEYWORDS.some(keyword => schema[keyword] !== undefined)
  && (schema.format === undefined || KNOWN_FORMATS.includes(schema.format));

const notMessage = (not) => {
  if (Array.isArray(not.enum)) return `Value must not be one of: ${not.enum.join(', ')}.`;
  if (not.const !== undefined) return `Value must not be: ${not.const}.`;
  return `Value must not match: ${JSON.stringify(not)}.`;
};

/**
 * What a value breaks in a schema.
 *
 * @param {Object} node - The schema of the value.
 * @param {any} input - The value.
 * @returns {null|{message: string, constraint: string}} null when nothing is broken.
 */
export function violationOf(node, input) {
  const typeValidation = validateType(input, node.type);
  if (typeValidation !== true) {
    return { message: typeValidation, constraint: `type: ${Array.isArray(node.type) ? node.type.join(', ') : node.type}` };
  }

  // Format validation for strings
  if (node.format && typeof input === 'string') {
    const formatValidation = validateFormat(input, node.format);
    if (formatValidation !== true) {
      return { message: formatValidation, constraint: `format: ${node.format}` };
    }
  }

  // String-specific validations
  if (node.type === 'string' && typeof input === 'string') {
    const constraints = { minLength: node.minLength, maxLength: node.maxLength, pattern: node.pattern };
    const stringValidation = validateString(input, constraints);
    if (stringValidation !== true) {
      return { message: stringValidation, constraint: `string constraints: ${JSON.stringify(constraints)}` };
    }
  }

  // Number-specific validations
  if ((node.type === 'number' || node.type === 'integer') && typeof input === 'number') {
    const constraints = {
      minimum: node.minimum,
      maximum: node.maximum,
      exclusiveMinimum: node.exclusiveMinimum,
      exclusiveMaximum: node.exclusiveMaximum,
      multipleOf: node.multipleOf
    };
    const numberValidation = validateNumber(input, constraints);
    if (numberValidation !== true) {
      return { message: numberValidation, constraint: `numeric constraints: ${JSON.stringify(constraints)}` };
    }
  }

  // Enum validation
  if (node.enum) {
    const enumValidation = validateEnum(input, node.enum);
    if (enumValidation !== true) {
      return { message: enumValidation, constraint: `enum: [${node.enum.map(v => JSON.stringify(v)).join(', ')}]` };
    }
  }

  // Const validation
  if (node.const !== undefined) {
    const constValidation = validateConst(input, node.const);
    if (constValidation !== true) {
      return { message: constValidation, constraint: `const: ${JSON.stringify(node.const)}` };
    }
  }

  // not: the value must break the schema written there. That schema is about the same value,
  // so it is read with the type of this one (`not: { pattern: ... }` is about a text).
  if (canBeChecked(node.not) && violationOf({ type: node.type, ...node.not }, input) === null) {
    return { message: notMessage(node.not), constraint: `not: ${JSON.stringify(node.not)}` };
  }

  return null;
}

/**
 * The answer a prompt wants from its `validate`: true, or the message to show.
 *
 * @param {Object} node - The schema of the value.
 * @param {any} input - The value.
 * @param {string} path - Where the value is, for the message.
 * @returns {true|string}
 */
export default function checkValue(node, input, path) {
  const violation = violationOf(node, input);
  if (violation === null) return true;

  // The message already says what is asked for; the constraint is not written out again.
  return handleValidationError(violation.message, { path, value: input });
}
