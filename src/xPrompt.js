// Shared x-prompt and schema-nullability helpers used across prompt sites.

export function allowsNull(node) {
  if (!node || typeof node !== 'object') return false;
  if (node.const === null) return true;
  if (Array.isArray(node.enum) && node.enum.includes(null)) return true;
  if (node.type === 'null') return true;
  if (Array.isArray(node.type) && node.type.includes('null')) return true;
  if (node.nullable === true) return true;
  return false;
}

export function normalizeChoices(choices) {
  if (!Array.isArray(choices)) return undefined;
  if (choices.length > 0 && typeof choices[0] === 'string') {
    return choices.map((choice) => ({
      name: choice,
      value: choice,
      message: choice,
    }));
  }
  return choices;
}

export function parseValidateFn(raw, fallback) {
  if (typeof raw === 'function') return raw;
  if (typeof raw === 'string') {
    try {
      // eslint-disable-next-line no-new-func
      const fn = new Function('return ' + raw)();
      if (typeof fn === 'function') return fn;
    } catch {
      console.warn(`Failed to parse validate function: ${raw}`);
    }
  }
  return fallback;
}

export function parseResultFn(raw) {
  if (typeof raw === 'function') return raw;
  if (typeof raw === 'string') {
    try {
      // eslint-disable-next-line no-new-func
      const fn = new Function('return ' + raw)();
      if (typeof fn === 'function') return fn;
    } catch {
      console.warn(`Failed to parse result function: ${raw}`);
    }
  }
  return undefined;
}

export function isObjectXPrompt(node) {
  const xp = node?.['x-prompt'];
  return xp !== null && typeof xp === 'object' && !Array.isArray(xp);
}

/**
 * Whether an array schema should be asked as a single question.
 * - `x-prompt.type === 'list'`
 * - `x-prompt.type === 'multiselect'` with `choices`, `items.enum`, or `items.items.enum`
 * - `x-prompt` with both `type` and `result` (including `input`)
 */
export function isSingleQuestionArray(node) {
  if (!isObjectXPrompt(node)) return false;
  const xp = node['x-prompt'];
  if (xp.type === 'list') return true;
  if (xp.type === 'multiselect') {
    if (Array.isArray(xp.choices)) return true;
    if (Array.isArray(node.items?.enum)) return true;
    if (Array.isArray(node.items?.items?.enum)) return true;
  }
  if (xp.type && xp.result) return true;
  return false;
}

/**
 * Whether an object/map schema should be asked as a single question.
 * Any `x-prompt` with both `type` and `result` (including `input`) is one question;
 * no special case for `additionalProperties`.
 */
export function isSingleQuestionObject(node) {
  if (!isObjectXPrompt(node)) return false;
  const xp = node['x-prompt'];
  return Boolean(xp.type && xp.result);
}

export function isSecretPrompt(node, promptType) {
  if (promptType === 'password' || promptType === 'invisible') return true;
  if (node?.subtype === 'password' || node?.subtype === 'invisible') return true;
  const xp = node?.['x-prompt'];
  if (xp && typeof xp === 'object' && (xp.type === 'password' || xp.type === 'invisible')) return true;
  return false;
}

export function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Return `refValue` only when its runtime kind matches the chosen branch schema.
 * Prevents arrays or scalars in `ref` from being spread into object branches as
 * numeric keys (`0`, `1`, ...), and prevents objects from being passed as scalar
 * or array defaults.
 */
export function existingForBranch(branch, refValue) {
  if (refValue === undefined || !branch || typeof branch !== 'object') return undefined;
  if (branch.const !== undefined) return undefined;
  if (Array.isArray(branch.enum)) {
    return branch.enum.includes(refValue) ? refValue : undefined;
  }
  switch (branch.type) {
    case 'array':
      return Array.isArray(refValue) ? refValue : undefined;
    case 'object':
      return isPlainObject(refValue) ? refValue : undefined;
    case 'string':
      return typeof refValue === 'string' ? refValue : undefined;
    case 'integer':
      return typeof refValue === 'number' && Number.isInteger(refValue) ? refValue : undefined;
    case 'number':
      return typeof refValue === 'number' ? refValue : undefined;
    case 'boolean':
      return typeof refValue === 'boolean' ? refValue : undefined;
    default:
      if (branch.properties || branch.additionalProperties || branch.patternProperties) {
        return isPlainObject(refValue) ? refValue : undefined;
      }
      // A choice inside the choice looks for itself which of its branches the value fits
      if (branch.oneOf || branch.anyOf) return refValue;
      return Array.isArray(branch.type) && typeof refValue !== 'object' ? refValue : undefined;
  }
}

const SCALAR_TYPES = ['string', 'number', 'integer', 'boolean'];

/**
 * Whether the answer of a chosen `oneOf` / `anyOf` branch is the value itself, so that the branch
 * is asked as a property is, and not walked as an object whose answers are merged.
 *
 * @param {Object} node - The chosen branch.
 * @param {Object} options
 * @param {boolean} options.inList - The choice is an item of an array. An item has to be a value,
 *   so a branch that says nothing of an object is asked too. Elsewhere such a branch
 *   (`{ required: [a] }`) is a condition on the object around it, and asks nothing.
 * @returns {boolean}
 */
export function isValueBranch(node, { inList = false } = {}) {
  if (!node || typeof node !== 'object') return false;
  if (node.$ref || node.const !== undefined || node.enum !== undefined || node.type === 'array') return true;
  const ofObject = node.type === 'object' || node.properties || node.additionalProperties
    || node.patternProperties || node.allOf;
  if (ofObject) return false;
  const types = Array.isArray(node.type) ? node.type : [node.type];
  if (types.some((type) => SCALAR_TYPES.includes(type))) return true;
  if (node.oneOf || node.anyOf) return true;
  return inList && !node.required && node.if === undefined;
}

/**
 * Recursively clone plain objects and arrays while leaving non-plain values
 * (functions, symbols, class instances, etc.) untouched so `ref` never throws
 * `DataCloneError`.
 */
export function cloneRef(value, seen = new WeakMap()) {
  if (Array.isArray(value)) {
    if (seen.has(value)) return seen.get(value);
    const copy = [];
    seen.set(value, copy);
    for (const item of value) {
      copy.push(cloneRef(item, seen));
    }
    return copy;
  }
  if (isPlainObject(value)) {
    if (seen.has(value)) return seen.get(value);
    const copy = Object.getPrototypeOf(value) === null ? Object.create(null) : {};
    seen.set(value, copy);
    for (const [k, v] of Object.entries(value)) {
      copy[k] = cloneRef(v, seen);
    }
    return copy;
  }
  return value;
}

/**
 * Safe summary for an existing array/object value that a single-line prompt
 * cannot pre-fill. Shows item count for arrays and key names (never values)
 * for objects; hides everything for secrets.
 */
export function formatUnshownHint(existingValue, isSecret) {
  if (isSecret || existingValue === undefined || existingValue === null || typeof existingValue !== 'object') {
    return '';
  }
  if (Array.isArray(existingValue)) {
    if (existingValue.length === 1) return 'Enter keeps: 1 item';
    return `Enter keeps: ${existingValue.length} items`;
  }
  const keys = Object.keys(existingValue);
  if (keys.length === 0) return 'Enter keeps: empty object';
  if (keys.length <= 5) return `Enter keeps: ${keys.join(', ')}`;
  return `Enter keeps: ${keys.slice(0, 5).join(', ')} (+${keys.length - 5} more)`;
}
