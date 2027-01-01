import fnetPrompt from '@fnet/prompt';
import resolveStyles from './styles';
import { cloneRef, normalizeChoices, parseResultFn } from './xPrompt';

export const OMIT_VALUE = Symbol('OMIT_VALUE');

const ASKER_KEY = Symbol.for('fnet.asker');

/**
 * Return the active host asker from `globalThis[Symbol.for('fnet.asker')]` if present,
 * or `null` when running outside a host asker context.
 * Does not import `node:async_hooks` so browser builds stay free of Node built-ins.
 */
export function getHostAsker() {
  const store = globalThis[ASKER_KEY]?.getStore?.();
  return store && typeof store.ask === 'function' ? store : null;
}

export class BackSignal extends Error {
  constructor() {
    super('Back');
    this.name = 'BackSignal';
  }
}

const PROMPT_NAME = 'value';

// Default Enquirer ctrl bindings copied so adding Ctrl+O does not drop Ctrl+C/D/U/etc.
const DEFAULT_CTRL_ACTIONS = {
  a: 'first',
  b: 'backward',
  c: 'cancel',
  d: 'deleteForward',
  e: 'last',
  f: 'forward',
  g: 'reset',
  i: 'tab',
  k: 'cutForward',
  l: 'reset',
  n: 'newItem',
  m: 'cancel',
  j: 'submit',
  p: 'search',
  r: 'remove',
  s: 'save',
  u: 'undo',
  w: 'cutLeft',
  x: 'toggleCursor',
  v: 'paste',
};

const MULTI_FIELD_TYPES = new Set(['form', 'snippet', 'basicauth']);
const WORD_BACK_TYPES = new Set(['input', 'text', 'list']);
const WORD_SKIP_TYPES = new Set(['input', 'text', 'list', 'password', 'invisible']);

const RESERVED_XPROMPT_KEYS = new Set([
  'message',
  'type',
  'choices',
  'validate',
  'result',
  'initial',
  'styles',
  'footer',
  'name',
  'actions',
  'prev',
  'ofsSkip',
]);

function isWordCommand(value, word) {
  if (value === word) return true;
  if (Array.isArray(value) && value.length === 1 && value[0] === word) return true;
  return false;
}

function resolveInitial(type, choices, initial) {
  if (initial === undefined) return undefined;
  if (type === 'list' && Array.isArray(initial)) {
    return initial.join(', ');
  }
  if ((type === 'select' || type === 'autocomplete') && Array.isArray(choices)) {
    const idx = choices.findIndex((c) => {
      if (c && typeof c === 'object') {
        return c.value === initial || c.name === initial;
      }
      return c === initial;
    });
    if (idx !== -1) return idx;
    if (typeof initial === 'number' && initial >= 0 && initial < choices.length) {
      return initial;
    }
    return undefined;
  }
  if (type === 'multiselect' && Array.isArray(choices) && Array.isArray(initial)) {
    const names = [];
    for (const item of initial) {
      const choice = choices.find((c) => {
        if (c && typeof c === 'object') {
          return c.value === item || c.name === item;
        }
        return c === item;
      });
      if (choice !== undefined) {
        names.push(choice && typeof choice === 'object' ? choice.name : choice);
      }
    }
    return names.length > 0 ? names : undefined;
  }
  return initial;
}

function buildFooter(baseFooter, { isTTY, canGoBack, canSkip }) {
  const parts = [];
  if (baseFooter) parts.push(String(baseFooter));
  if (isTTY) {
    const keys = [];
    if (canGoBack) keys.push('Shift+Tab: back');
    if (canSkip) keys.push('Ctrl+O: skip');
    if (keys.length > 0) parts.push(keys.join(' · '));
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/**
 * Default terminal asker backed by `@fnet/prompt`.
 * Handles keys (Shift+Tab back, Ctrl+O skip in TTY only), word commands
 * (`__back` never on secrets, `__skip` before validate/result/coercion),
 * style resolution, empty optional number handling, and single execution of `result`.
 */
export async function terminalAsker(q) {
  const isTTY = Boolean(process.stdin?.isTTY && process.stdout?.isTTY);
  const xPrompt = q.xPrompt && typeof q.xPrompt === 'object' ? q.xPrompt : null;
  const type = q.type || xPrompt?.type || 'input';
  const isNumber = type === 'numeral' || type === 'number';
  const isList = type === 'list';
  const isSecret = Boolean(q.secret || type === 'password' || type === 'invisible');

  const acceptsBackWord = !isSecret && Boolean(q.canGoBack) && WORD_BACK_TYPES.has(type);
  const acceptsSkipWord = Boolean(q.canSkip) && WORD_SKIP_TYPES.has(type);

  const rawChoices = q.choices ?? (xPrompt?.choices ? normalizeChoices(xPrompt.choices) : undefined);
  const choices = rawChoices ? normalizeChoices(rawChoices) : undefined;

  const canKeepExisting = Boolean(q.keepExistingOnEmpty && q.existingValue !== undefined);
  const initialSource = q.stashedRaw !== undefined
    ? q.stashedRaw
    : (q.initial !== undefined ? q.initial : xPrompt?.initial);
  const initial = (canKeepExisting && q.stashedRaw === undefined)
    ? undefined
    : resolveInitial(type, choices, initialSource);

  const promptConfig = {
    type,
    name: PROMPT_NAME,
    message: q.message,
    required: Boolean(q.required),
  };

  if (initial !== undefined) {
    promptConfig.initial = initial;
  }
  if (choices !== undefined) {
    promptConfig.choices = choices;
  }

  // Copy non-reserved x-prompt properties (hint, prefix, enabled, disabled, separator, etc.)
  if (xPrompt) {
    for (const [k, v] of Object.entries(xPrompt)) {
      if (!RESERVED_XPROMPT_KEYS.has(k)) {
        promptConfig[k] = v;
      }
    }
    if (xPrompt.styles !== undefined) {
      promptConfig.styles = resolveStyles(xPrompt.styles, q.path);
    }
  }

  const footer = buildFooter(xPrompt?.footer ?? q.footer, {
    isTTY,
    canGoBack: Boolean(q.canGoBack),
    canSkip: Boolean(q.canSkip),
  });
  if (footer !== undefined) {
    promptConfig.footer = footer;
  }

  const nothingTyped = (question) =>
    !!question &&
    typeof question.isValue === 'function' &&
    !question.isValue(question.input) &&
    !question.isValue(question.initial);

  const resultFn = typeof q.result === 'function' ? q.result : parseResultFn(xPrompt?.result);
  let emptyOptionalNumber = false;
  let keptExisting = false;
  let capturedRaw;
  let lastResultRaw = Symbol('unset');
  let lastResultVal;
  const runResultOnce = (ctx, value) => {
    if (lastResultRaw === value) return lastResultVal;
    const out = resultFn.call(ctx, value);
    lastResultRaw = value;
    lastResultVal = out;
    return out;
  };

  const baseValidate = q.validate;
  promptConfig.validate = function validateWrapper(value, state) {
    if (acceptsBackWord && isWordCommand(value, '__back')) return true;
    if (acceptsSkipWord && isWordCommand(value, '__skip')) return true;
    if (canKeepExisting && value === '') return true;
    if (isNumber && nothingTyped(this)) {
      return q.required ? 'This field is required.' : true;
    }
    if (typeof baseValidate === 'function') {
      let candidate = value;
      if (q.validateAfterResult && typeof resultFn === 'function') {
        try {
          candidate = runResultOnce(this, value);
        } catch (err) {
          return err?.message || 'Invalid value.';
        }
      }
      return baseValidate.call(this, candidate, state);
    }
    return true;
  };

  promptConfig.result = function resultWrapper(value) {
    if (acceptsBackWord && isWordCommand(value, '__back')) return '__back';
    if (acceptsSkipWord && isWordCommand(value, '__skip')) return '__skip';
    if (canKeepExisting && value === '') {
      keptExisting = true;
      return '';
    }
    if (isNumber && nothingTyped(this)) {
      emptyOptionalNumber = true;
      return '';
    }
    if (typeof resultFn === 'function') {
      capturedRaw = value;
      return runResultOnce(this, value);
    }
    return value;
  };

  let actionTaken = null;
  if (isTTY) {
    const neutralizeCancel = (ctx, mark) => {
      const neutral = (s) => (ctx.styles?.muted ? ctx.styles.muted(s) : s);
      ctx.prefix = () => neutral(mark);
      if (ctx.styles) {
        ctx.styles.cancelled = neutral;
      }
    };

    promptConfig.prev = async function handlePrev() {
      if (MULTI_FIELD_TYPES.has(type) && this.index > 0) {
        const proto = Object.getPrototypeOf(this);
        if (typeof proto?.prev === 'function') {
          return proto.prev.call(this);
        }
      }
      if (q.canGoBack) {
        actionTaken = 'back';
        neutralizeCancel(this, '↩');
        return this.cancel();
      }
      return this.alert();
    };

    promptConfig.actions = {
      ctrl: {
        ...DEFAULT_CTRL_ACTIONS,
        o: 'ofsSkip',
      },
    };

    promptConfig.ofsSkip = async function handleSkip() {
      if (q.canSkip) {
        actionTaken = 'skip';
        neutralizeCancel(this, '↷');
        return this.cancel();
      }
      return this.alert();
    };
  }

  let raw;
  try {
    const res = await fnetPrompt([promptConfig]);
    raw = res[PROMPT_NAME];
  } catch (err) {
    if (actionTaken === 'back') return { action: 'back' };
    if (actionTaken === 'skip') return { action: 'skip' };
    throw err;
  }

  if (actionTaken === 'back') return { action: 'back' };
  if (actionTaken === 'skip') return { action: 'skip' };
  if (acceptsBackWord && isWordCommand(raw, '__back')) return { action: 'back' };
  if (acceptsSkipWord && isWordCommand(raw, '__skip')) return { action: 'skip' };

  if (keptExisting) {
    return { action: 'answer', value: cloneRef(q.existingValue), raw: undefined, keepExisting: true };
  }

  if (emptyOptionalNumber || (isNumber && raw === '' && !q.required)) {
    return { action: 'skip' };
  }

  if (isList && Array.isArray(raw) && raw.length === 0 && !q.required && q.initial === undefined && !resultFn) {
    return { action: 'skip' };
  }

  if (raw === '' && !q.required && !resultFn) {
    if (q.initial !== undefined) {
      const val = typeof q.toValue === 'function' ? q.toValue(q.initial) : q.initial;
      return { action: 'answer', value: val };
    }
    return { action: 'skip' };
  }

  if (raw === undefined && !q.required) {
    return { action: 'skip' };
  }

  const finalValue = typeof q.toValue === 'function' ? q.toValue(raw) : raw;
  return {
    action: 'answer',
    value: finalValue,
    ...(typeof resultFn === 'function' ? { raw: capturedRaw } : {}),
  };
}

function buildDoorPromptConfig(q, { wireName }) {
  const xPrompt = q.xPrompt && typeof q.xPrompt === 'object' ? q.xPrompt : null;
  const type = q.type || xPrompt?.type || 'input';
  const isNumber = type === 'numeral' || type === 'number';
  const isList = type === 'list';
  const isSecret = Boolean(q.secret || type === 'password' || type === 'invisible');

  const rawChoices = q.choices ?? (xPrompt?.choices ? normalizeChoices(xPrompt.choices) : undefined);
  const choices = rawChoices ? normalizeChoices(rawChoices) : undefined;

  const canKeepExisting = Boolean(q.keepExistingOnEmpty && q.existingValue !== undefined);
  const initialSource = q.initial !== undefined ? q.initial : xPrompt?.initial;
  const initial = (isSecret || canKeepExisting)
    ? undefined
    : resolveInitial(type, choices, initialSource);

  const message = typeof q.message === 'string' ? q.message : '';

  const promptConfig = {
    type,
    name: wireName,
    message,
    required: Boolean(q.required),
  };

  if (typeof q.title === 'string' && q.title.trim() !== '') {
    promptConfig.title = q.title;
  }

  const hasTitle = Boolean(promptConfig.title);
  const descText = typeof q.description === 'string' ? q.description.trim() : '';
  if (descText !== '' && message !== q.description && (hasTitle || q.baseMessage !== q.description)) {
    promptConfig.description = q.description;
  }

  if (initial !== undefined) {
    promptConfig.initial = initial;
  }
  if (choices !== undefined) {
    promptConfig.choices = choices;
  }
  if (isNumber && q.schema && typeof q.schema === 'object') {
    if (q.schema.type === 'integer' && xPrompt?.float === undefined) {
      promptConfig.float = false;
    }
    if (typeof q.schema.minimum === 'number' && Number.isFinite(q.schema.minimum) && xPrompt?.min === undefined) {
      promptConfig.min = q.schema.minimum;
    }
    if (typeof q.schema.maximum === 'number' && Number.isFinite(q.schema.maximum) && xPrompt?.max === undefined) {
      promptConfig.max = q.schema.maximum;
    }
  }

  // Copy non-reserved x-prompt properties (excluding styles/footer hints for terminal).
  if (xPrompt) {
    for (const [k, v] of Object.entries(xPrompt)) {
      if (!RESERVED_XPROMPT_KEYS.has(k)) {
        promptConfig[k] = v;
      }
    }
  }

  const baseFooter = xPrompt?.footer ?? q.footer;
  if (baseFooter !== undefined && String(baseFooter) !== '') {
    promptConfig.footer = String(baseFooter);
  }

  const resultFn = typeof q.result === 'function' ? q.result : parseResultFn(xPrompt?.result);
  const state = {
    isList,
    isNumber,
    canKeepExisting,
    resultFn,
    keptExisting: false,
    capturedRaw: undefined,
  };

  let lastResultRaw = Symbol('unset');
  let lastResultVal;
  const runResultOnce = (ctx, value) => {
    if (lastResultRaw === value) return lastResultVal;
    const out = resultFn.call(ctx, value);
    lastResultRaw = value;
    lastResultVal = out;
    return out;
  };

  const baseValidate = q.validate;
  promptConfig.validate = function validateWrapper(value, promptState) {
    if (canKeepExisting && value === '') return true;
    if (typeof baseValidate === 'function') {
      let candidate = value;
      if (q.validateAfterResult && typeof resultFn === 'function') {
        try {
          candidate = runResultOnce(this, value);
        } catch (err) {
          return err?.message || 'Invalid value.';
        }
      }
      return baseValidate.call(this, candidate, promptState);
    }
    return true;
  };

  promptConfig.result = function resultWrapper(value) {
    if (canKeepExisting && value === '') {
      state.keptExisting = true;
      return '';
    }
    if (typeof resultFn === 'function') {
      state.capturedRaw = value;
      return runResultOnce(this, value);
    }
    return value;
  };

  return { promptConfig, state };
}

function interpretDoorAnswer(q, answers, wireName, state) {
  if (!answers || typeof answers !== 'object' || !Object.hasOwn(answers, wireName) || answers[wireName] === undefined) {
    return { action: 'skip' };
  }
  const raw = answers[wireName];
  if (state.keptExisting) {
    return { action: 'answer', value: cloneRef(q.existingValue), raw: undefined, keepExisting: true };
  }
  if (state.isNumber && raw === '' && !q.required) {
    return { action: 'skip' };
  }
  if (state.isList && Array.isArray(raw) && raw.length === 0 && !q.required && q.initial === undefined && !state.resultFn) {
    return { action: 'skip' };
  }
  if (raw === '' && !q.required && !state.resultFn) {
    if (q.initial !== undefined) {
      const val = typeof q.toValue === 'function' ? q.toValue(q.initial) : q.initial;
      return { action: 'answer', value: val };
    }
    return { action: 'skip' };
  }
  const finalValue = typeof q.toValue === 'function' ? q.toValue(raw) : raw;
  return {
    action: 'answer',
    value: finalValue,
    ...(typeof state.resultFn === 'function' ? { raw: state.capturedRaw } : {}),
  };
}

/**
 * Create a per-call prompt session with record/replay, multi-back stash, and
 * replay-aware logging. No state is shared across calls.
 * When `globalThis[Symbol.for('fnet.asker')]` holds an active store (and no explicit
 * `asker` override was passed), questions are routed through that store with
 * `{ omit: true }`, Back is disabled, and `log()` notes are forwarded onto questions.
 */
export function createSession({ asker } = {}) {
  const hostAsker = asker ? null : getHostAsker();
  const activeAsker = asker || terminalAsker;
  const record = [];
  const stashed = new Map();
  const stashedRaw = new Map();
  const scopeStack = [];
  const pendingNotes = [];
  const prefetched = new Map();
  let cursor = 0;

  const isReplaying = () => cursor < record.length;
  const scopedKey = (p) => (scopeStack.length > 0 ? `${scopeStack.join('|')}|${p}` : p);
  const drainNotes = () => pendingNotes.splice(0, pendingNotes.length);
  const formatAbout = (notes, contextAbout) => {
    const parts = [...notes];
    if (typeof contextAbout === 'string' && contextAbout.trim() !== '') {
      parts.push(contextAbout);
    }
    return parts.length > 0 ? parts.join('\n') : undefined;
  };

  return {
    beginWalk() {
      cursor = 0;
      scopeStack.length = 0;
      pendingNotes.length = 0;
      prefetched.clear();
    },

    isReplaying,

    isDoorActive() {
      return Boolean(hostAsker);
    },

    clearPrefetched(keys) {
      if (!Array.isArray(keys)) return;
      for (const key of keys) prefetched.delete(key);
    },

    async withScope(tag, fn) {
      if (!tag) return await fn();
      scopeStack.push(String(tag));
      try {
        return await fn();
      } finally {
        scopeStack.pop();
      }
    },

    log(...args) {
      if (hostAsker) {
        const line = args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' ');
        if (line !== '') pendingNotes.push(line);
        return;
      }
      if (!isReplaying()) {
        console.log(...args);
      }
    },

    flushNotes() {
      if (!hostAsker || pendingNotes.length === 0) return;
      for (const line of drainNotes()) {
        console.warn(line);
      }
    },

    async askBatch(items, { about } = {}) {
      if (!hostAsker || !Array.isArray(items) || items.length === 0) return [];
      const notes = drainNotes();
      const aboutText = formatAbout(notes, about);
      const built = items.map(({ key, q }) => {
        const qPath = String(q.path ?? '');
        const recordPath = scopedKey(qPath);
        const kind = String(q.kind ?? q.type ?? 'input');
        const stashKey = `${recordPath}\0${kind}`;
        const { promptConfig, state } = buildDoorPromptConfig(q, {
          wireName: key,
        });
        return { key, q, stashKey, promptConfig, state };
      });
      const callOpts = { omit: true, ...(aboutText ? { about: aboutText } : {}) };
      const answers = await hostAsker.ask(built.map((item) => item.promptConfig), callOpts);
      const keys = [];
      for (const item of built) {
        const res = interpretDoorAnswer(item.q, answers, item.key, item.state);
        prefetched.set(item.stashKey, res);
        keys.push(item.stashKey);
      }
      return keys;
    },

    async ask(q) {
      const path = String(q.path ?? '');
      const recordPath = scopedKey(path);
      const kind = String(q.kind ?? q.type ?? 'input');
      const stashKey = `${recordPath}\0${kind}`;

      if (hostAsker) {
        const isSecret = Boolean(q.secret);
        let res;
        if (prefetched.has(stashKey)) {
          res = prefetched.get(stashKey);
          prefetched.delete(stashKey);
        } else {
          const notes = drainNotes();
          const aboutText = formatAbout(notes, q.about);
          const wireName = q.wireName || PROMPT_NAME;
          const { promptConfig, state } = buildDoorPromptConfig(q, {
            wireName,
          });
          const callOpts = { omit: true, ...(aboutText ? { about: aboutText } : {}) };
          const answers = await hostAsker.ask([promptConfig], callOpts);
          res = interpretDoorAnswer(q, answers, wireName, state);
        }
        if (res?.action === 'skip') {
          record.push({ path: recordPath, kind, value: OMIT_VALUE, raw: undefined, secret: isSecret });
          cursor++;
          return OMIT_VALUE;
        }
        const value = res?.value;
        const raw = res?.raw;
        record.push({ path: recordPath, kind, value, raw, secret: isSecret });
        cursor++;
        return value;
      }

      while (true) {
        if (cursor < record.length) {
          const entry = record[cursor];
          if (entry.path === recordPath && entry.kind === kind) {
            cursor++;
            return entry.value;
          }
          // Schema branch diverged: drop remaining recorded answers and ask live.
          record.length = cursor;
        }

        const canGoBack = cursor > 0;
        const canSkip = Boolean(q.skippable);
        const isSecret = Boolean(q.secret);

        let initial = q.initial;
        if (!isSecret && stashed.has(stashKey)) {
          const saved = stashed.get(stashKey);
          initial = saved === OMIT_VALUE ? undefined : saved;
        }
        const savedRaw = !isSecret && stashedRaw.has(stashKey)
          ? stashedRaw.get(stashKey)
          : undefined;

        const res = await activeAsker({
          ...q,
          path,
          kind,
          initial,
          stashedRaw: savedRaw,
          canGoBack,
          canSkip,
        });

        if (res?.action === 'back') {
          if (!canGoBack) {
            continue;
          }
          const popped = record.pop();
          if (popped && !popped.secret) {
            const popKey = `${popped.path}\0${popped.kind}`;
            if (popped.value !== OMIT_VALUE && popped.value !== undefined) {
              stashed.set(popKey, popped.value);
            }
            if (popped.raw !== undefined) {
              stashedRaw.set(popKey, popped.raw);
            } else {
              stashedRaw.delete(popKey);
            }
          }
          throw new BackSignal();
        }

        if (res?.action === 'skip') {
          record.push({ path: recordPath, kind, value: OMIT_VALUE, raw: undefined, secret: isSecret });
          stashed.delete(stashKey);
          stashedRaw.delete(stashKey);
          cursor++;
          return OMIT_VALUE;
        }

        const value = res?.value;
        const raw = res?.raw;
        record.push({ path: recordPath, kind, value, raw, secret: isSecret });
        stashed.delete(stashKey);
        stashedRaw.delete(stashKey);
        cursor++;
        return value;
      }
    },
  };
}
