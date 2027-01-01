// Zero-dependency ANSI style resolver for x-prompt.styles.
// Converts Enquirer/ansi-colors style names and dot-chains (e.g. "bold.blue")
// into chainable ANSI wrapper functions so Enquirer's derived getters such as
// `this.styles.primary.dim` continue to work.

const CODES = {
  // Modifiers
  reset: [0, 0],
  bold: [1, 22],
  dim: [2, 22],
  italic: [3, 23],
  underline: [4, 24],
  inverse: [7, 27],
  hidden: [8, 28],
  strikethrough: [9, 29],

  // Foreground colors
  black: [30, 39],
  red: [31, 39],
  green: [32, 39],
  yellow: [33, 39],
  blue: [34, 39],
  magenta: [35, 39],
  cyan: [36, 39],
  white: [37, 39],
  gray: [90, 39],
  grey: [90, 39],
  blackBright: [90, 39],
  redBright: [91, 39],
  greenBright: [92, 39],
  yellowBright: [93, 39],
  blueBright: [94, 39],
  magentaBright: [95, 39],
  cyanBright: [96, 39],
  whiteBright: [97, 39],

  // Background colors
  bgBlack: [40, 49],
  bgRed: [41, 49],
  bgGreen: [42, 49],
  bgYellow: [43, 49],
  bgBlue: [44, 49],
  bgMagenta: [45, 49],
  bgCyan: [46, 49],
  bgWhite: [47, 49],
  bgBlackBright: [100, 49],
  bgRedBright: [101, 49],
  bgGreenBright: [102, 49],
  bgYellowBright: [103, 49],
  bgBlueBright: [104, 49],
  bgMagentaBright: [105, 49],
  bgCyanBright: [106, 49],
  bgWhiteBright: [107, 49],
};

function isColorEnabled() {
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== '') {
    return false;
  }
  return true;
}

function makeChainable(chain) {
  const fn = (input) => {
    const text = input == null ? '' : String(input);
    if (text === '' || chain.length === 0 || !isColorEnabled()) {
      return text;
    }
    let out = text;
    for (let i = chain.length - 1; i >= 0; i--) {
      const [open, close] = chain[i];
      out = `\x1b[${open}m${out}\x1b[${close}m`;
    }
    return out;
  };

  return new Proxy(fn, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && Object.hasOwn(CODES, prop)) {
        return makeChainable([...chain, CODES[prop]]);
      }
      if (prop === 'noop' || prop === 'none') {
        return makeChainable(chain);
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

function compileStyleString(spec, key, path) {
  const where = path ? ` at ${path}` : '';
  const trimmed = spec.trim();
  if (trimmed === '') {
    throw new Error(`Invalid x-prompt style "" for "${key}"${where}: style name cannot be empty.`);
  }
  const parts = trimmed.split('.');
  const chain = [];
  for (const part of parts) {
    if (!part) {
      throw new Error(`Invalid x-prompt style "${spec}" for "${key}"${where}: empty segment in style chain.`);
    }
    if (part === 'noop' || part === 'none') {
      continue;
    }
    if (!Object.hasOwn(CODES, part)) {
      throw new Error(`Invalid x-prompt style "${spec}" for "${key}"${where}: unknown style "${part}".`);
    }
    chain.push(CODES[part]);
  }
  return makeChainable(chain);
}

/**
 * Resolve an `x-prompt.styles` object into Enquirer-compatible chainable style functions.
 * Functions pass through untouched. `enabled` and `visible` accept booleans.
 * Throws a single clear Error on any invalid or unknown style.
 *
 * @param {Object} styles
 * @param {string} [path]
 * @returns {Object}
 */
export default function resolveStyles(styles, path = '') {
  if (styles === undefined) return undefined;
  const where = path ? ` at ${path}` : '';
  if (styles === null || typeof styles !== 'object' || Array.isArray(styles)) {
    throw new Error(`Invalid x-prompt styles${where}: expected an object mapping slot names to style names or functions.`);
  }

  const resolved = {};
  for (const [key, value] of Object.entries(styles)) {
    if (typeof value === 'function') {
      resolved[key] = value;
      continue;
    }
    if ((key === 'enabled' || key === 'visible') && typeof value === 'boolean') {
      resolved[key] = value;
      continue;
    }
    if (typeof value === 'string') {
      resolved[key] = compileStyleString(value, key, path);
      continue;
    }
    throw new Error(`Invalid x-prompt style for "${key}"${where}: expected a style name string or function.`);
  }
  return resolved;
}
