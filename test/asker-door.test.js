import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dir, '..');
const SRC_DIR = path.join(ROOT, 'src');
const DIST_DIR = path.join(ROOT, '.workspace', 'bun', 'dist');

function runWithWorkspaceDeps(script) {
  const r = spawnSync(
    process.execPath,
    [
      '-e',
      `import { AsyncLocalStorage } from 'node:async_hooks';
       const ASKER_KEY = Symbol.for('fnet.asker');
       const emit = (value) => console.log('\\n__JSON__:' + JSON.stringify(value));
       ${script}`,
    ],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        NODE_PATH: path.join(ROOT, '.workspace/bun/node_modules'),
      },
      encoding: 'utf8',
      timeout: 20_000,
    }
  );
  if (r.status !== 0) {
    throw new Error(`Script failed (rc=${r.status})\nstderr=${r.stderr}\nstdout=${r.stdout}`);
  }
  const idx = r.stdout.lastIndexOf('__JSON__:');
  if (idx === -1) {
    throw new Error(`Missing __JSON__ marker:\n${r.stdout}`);
  }
  return {
    data: JSON.parse(r.stdout.slice(idx + '__JSON__:'.length).trim().split(/\r?\n/)[0]),
    stdout: r.stdout.slice(0, idx),
    stderr: r.stderr,
  };
}

// Faithful host helper modeling the CLI door contract with omit: true.
const HOST_HELPER = `
function makeHostAsker(respond, { onCall, onValidateCall, onResultCall } = {}) {
  return {
    version: 1,
    async ask(questions, options = {}) {
      const list = Array.isArray(questions) ? questions : [questions];
      if (onCall) onCall(list, options);
      for (const q of list) {
        if (['password', 'invisible', 'basicauth'].includes(q.type)) {
          const err = new Error('This question asks for a secret (' + q.type + '); a tool cannot ask its client for one.');
          err.code = 'PROMPT_NOT_ASKED';
          throw err;
        }
      }
      const raw = await respond(list, options);
      const out = {};
      for (const q of list) {
        const name = q.name;
        const hasOwn = raw && Object.hasOwn(raw, name) && raw[name] !== undefined;
        if (!hasOwn) {
          if (q.initial !== undefined) {
            let val = q.initial;
            if ((q.type === 'select' || q.type === 'autocomplete') && typeof val === 'number' && Array.isArray(q.choices)) {
              const ch = q.choices[val];
              val = typeof ch === 'string' ? ch : (ch?.name ?? ch?.value ?? ch?.message);
            }
            if (typeof q.validate === 'function') {
              if (onValidateCall) onValidateCall(name, val);
              const v = q.validate.call({ name, options: q, answers: out }, val);
              if (v !== true && v !== undefined) throw new Error('Initial failed validate for ' + name + ': ' + v);
            }
            if (typeof q.result === 'function') {
              if (onResultCall) onResultCall(name, val);
              val = q.result.call({ name, options: q, answers: out }, val);
            }
            out[name] = val;
            continue;
          }
          if (options.omit === true && q.required === false) {
            // Absent from returned object; neither validate nor result runs.
            continue;
          }
          if (q.required) {
            throw new Error('Missing required field: ' + name);
          }
          continue;
        }
        let val = raw[name];
        if ((q.type === 'select' || q.type === 'autocomplete') && Array.isArray(q.choices)) {
          const ch = q.choices.find((c) => (typeof c === 'string' ? c === val : (c?.name === val || c?.value === val)));
          if (ch && typeof ch === 'object') val = ch.name;
        }
        if (typeof q.validate === 'function') {
          if (onValidateCall) onValidateCall(name, val);
          const v = q.validate.call({ name, options: q, answers: out }, val);
          if (v !== true && v !== undefined) throw new Error('Validate rejected ' + name + ': ' + v);
        }
        if (typeof q.result === 'function') {
          if (onResultCall) onResultCall(name, val);
          val = q.result.call({ name, options: q, answers: out }, val);
        }
        out[name] = val;
      }
      return out;
    },
  };
}
`;

describe('@fnet/object-from-schema host asker door (0.2.2)', () => {
  test('plain fields of one object are batched into one call keyed by property name with title, description, and numeric bounds', () => {
    const { data } = runWithWorkspaceDeps(`
      import ofs from './src/index.js';
      ${HOST_HELPER}
      const calls = [];
      const als = new AsyncLocalStorage();
      globalThis[ASKER_KEY] = als;
      const schema = {
        type: 'object',
        properties: {
          name: { type: 'string', title: 'Service Name', description: 'Your service name' },
          port: { type: 'integer', minimum: 1, maximum: 65535, description: 'Port number' },
          ratio: { type: 'number', minimum: 0, maximum: 1 },
          tls: { type: 'boolean', description: 'Enable TLS' },
          env: { type: 'string', enum: ['dev', 'prod'], description: 'Target env' },
        },
        required: ['name', 'port'],
      };
      const store = makeHostAsker(
        () => ({ name: 'api', port: 8080, ratio: 0.5, tls: true, env: 'prod' }),
        { onCall: (list, opts) => calls.push({ names: list.map((q) => q.name), omit: opts.omit, list }) }
      );
      const out = await als.run(store, () => ofs({ schema }));
      const portQ = calls[0].list.find((q) => q.name === 'port');
      const nameQ = calls[0].list.find((q) => q.name === 'name');
      emit({
        out,
        callCount: calls.length,
        names: calls[0].names,
        omit: calls[0].omit,
        nameMeta: { title: nameQ.title, description: nameQ.description },
        portMeta: { float: portQ.float, min: portQ.min, max: portQ.max },
      });
    `);
    expect(data).toEqual({
      out: { name: 'api', port: 8080, ratio: 0.5, tls: true, env: 'prod' },
      callCount: 1,
      names: ['name', 'port', 'ratio', 'tls', 'env'],
      omit: true,
      nameMeta: { title: 'Service Name', description: 'Your service name' },
      portMeta: { float: false, min: 1, max: 65535 },
    });
  });

  test('single plain field object still uses property key as wire name', () => {
    const { data } = runWithWorkspaceDeps(`
      import ofs from './src/index.js';
      ${HOST_HELPER}
      const calls = [];
      const als = new AsyncLocalStorage();
      globalThis[ASKER_KEY] = als;
      const schema = {
        type: 'object',
        properties: { host: { type: 'string', title: 'Host' } },
        required: ['host'],
      };
      const store = makeHostAsker(
        () => ({ host: 'localhost' }),
        { onCall: (list, opts) => calls.push({ names: list.map((q) => q.name), omit: opts.omit }) }
      );
      const out = await als.run(store, () => ofs({ schema }));
      emit({ out, calls });
    `);
    expect(data).toEqual({
      out: { host: 'localhost' },
      calls: [{ names: ['host'], omit: true }],
    });
  });

  test('nested object with plain siblings batches [name, env] then [host, port] in 2 rounds', () => {
    const { data } = runWithWorkspaceDeps(`
      import ofs from './src/index.js';
      ${HOST_HELPER}
      const rounds = [];
      const als = new AsyncLocalStorage();
      globalThis[ASKER_KEY] = als;
      const schema = {
        type: 'object',
        properties: {
          name: { type: 'string' },
          db: {
            type: 'object',
            properties: {
              host: { type: 'string' },
              port: { type: 'integer' },
            },
            required: ['host', 'port'],
          },
          env: { type: 'string', enum: ['dev', 'prod'] },
        },
        required: ['name', 'env'],
      };
      const store = makeHostAsker(
        (list) => {
          const r = {};
          for (const q of list) {
            if (q.name === 'name') r.name = 'web';
            if (q.name === 'env') r.env = 'prod';
            if (q.name === 'host') r.host = 'db.internal';
            if (q.name === 'port') r.port = 5432;
          }
          return r;
        },
        { onCall: (list) => rounds.push(list.map((q) => q.name)) }
      );
      const out = await als.run(store, () => ofs({ schema }));
      emit({ out, rounds });
    `);
    expect(data).toEqual({
      out: { name: 'web', db: { host: 'db.internal', port: 5432 }, env: 'prod' },
      rounds: [['name', 'env'], ['host', 'port']],
    });
  });

  test('excludes nested objects, arrays, maps, oneOf, anyOf, allOf, if/then deferred, dependencies, secrets, and dynamic x-prompt from parent batch', () => {
    const { data } = runWithWorkspaceDeps(`
      import ofs from './src/index.js';
      ${HOST_HELPER}
      const rounds = [];
      const als = new AsyncLocalStorage();
      globalThis[ASKER_KEY] = als;
      const schema = {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['a', 'b'] },
          plain: { type: 'string' },
          dynSkip: { type: 'string', 'x-prompt': { message: 'DynSkip', skip: true } },
          dynInit: { type: 'string', 'x-prompt': { message: 'DynInit', initial: () => 'x' } },
          dynChoices: { type: 'string', 'x-prompt': { type: 'select', message: 'DynCh', choices: () => ['c1'] } },
          dynValidate: { type: 'string', 'x-prompt': { message: 'DynVal', validate: function(v) { return this.answers ? true : 'no'; } } },
          dynResult: { type: 'string', 'x-prompt': { message: 'DynRes', result: (v, state) => v } },
          tags: { type: 'array', items: { type: 'string' } },
          labels: { type: 'object', additionalProperties: { type: 'string' } },
          choice: { oneOf: [{ type: 'string' }, { type: 'integer' }] },
          multi: { anyOf: [{ type: 'object', properties: { m1: { type: 'string' } } }] },
          sub: { type: 'object', properties: { s1: { type: 'string' } }, required: ['s1'] },
          trigger: { type: 'boolean' },
          depField: { type: 'string' },
          branchOnly: { type: 'string' },
        },
        required: ['kind', 'plain', 'trigger'],
        dependentRequired: { trigger: ['depField'] },
        if: { properties: { kind: { const: 'a' } }, required: ['kind'] },
        then: { properties: { branchOnly: { type: 'string' } }, required: ['branchOnly'] },
      };
      const store = makeHostAsker(
        (list) => {
          const r = {};
          for (const q of list) {
            if (q.name === 'kind') r.kind = 'a';
            else if (q.name === 'plain') r.plain = 'ok';
            else if (q.name === 'trigger') r.trigger = false;
            else if (q.message.includes('DynInit')) r[q.name] = 'di';
            else if (q.message.includes('DynCh')) r[q.name] = 'c1';
            else if (q.message.includes('DynVal')) r[q.name] = 'dv';
            else if (q.message.includes('DynRes')) r[q.name] = 'dr';
            else if (q.name === 'branchOnly' || q.message.includes('branchOnly')) r[q.name] = 'ba';
            else if (q.type === 'confirm') r[q.name] = false;
            else if (q.type === 'select') r[q.name] = q.choices[0].name;
            else if (q.type === 'multiselect') r[q.name] = [];
            else r[q.name] = 'v';
          }
          return r;
        },
        { onCall: (list) => rounds.push(list.map((q) => q.name)) }
      );
      const out = await als.run(store, () => ofs({ schema }));
      emit({ firstRound: rounds[0], rounds, hasBranchOnly: out.branchOnly === 'ba', hasDepField: Object.hasOwn(out, 'depField') });
    `);
    expect(data.firstRound).toEqual(['kind', 'plain', 'trigger']);
    expect(data.hasBranchOnly).toBe(true);
    expect(data.hasDepField).toBe(false);
    // branchOnly should be asked in its own later round (after round 0)
    expect(data.rounds.slice(1).some((r) => r.includes('branchOnly'))).toBe(true);
  });

  test('allOf conditional defers then/else fields and asks group-1 if-read field in round 1', () => {
    const { data } = runWithWorkspaceDeps(`
      import ofs from './src/index.js';
      ${HOST_HELPER}
      const rounds = [];
      const als = new AsyncLocalStorage();
      globalThis[ASKER_KEY] = als;
      const schema = {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['local', 'cloud'] },
          name: { type: 'string' },
          region: { type: 'string' },
        },
        required: ['mode', 'name'],
        allOf: [
          {
            if: { properties: { mode: { const: 'cloud' } }, required: ['mode'] },
            then: { required: ['region'] },
          },
        ],
      };
      const store = makeHostAsker(
        (list) => {
          const r = {};
          for (const q of list) {
            if (q.name === 'mode') r.mode = 'cloud';
            if (q.name === 'name') r.name = 'svc';
            if (q.name === 'region') r.region = 'eu-west-1';
          }
          return r;
        },
        { onCall: (list) => rounds.push(list.map((q) => q.name)) }
      );
      const out = await als.run(store, () => ofs({ schema }));
      emit({ out, rounds });
    `);
    expect(data).toEqual({
      out: { mode: 'cloud', name: 'svc', region: 'eu-west-1' },
      rounds: [['mode', 'name'], ['region']],
    });
  });

  test('omit: true leaves every optional type absent (never "", 0, false, first choice, or []) without calling validate/result, while keeping defaults and nullable null', () => {
    const { data } = runWithWorkspaceDeps(`
      import ofs from './src/index.js';
      ${HOST_HELPER}
      const validateCalls = [];
      const resultCalls = [];
      const als = new AsyncLocalStorage();
      globalThis[ASKER_KEY] = als;
      const schema = {
        type: 'object',
        properties: {
          optInput: { type: 'string', 'x-prompt': { type: 'input', message: 'optInput', validate: () => true, result: (v) => v + '!' } },
          optText: { type: 'string', 'x-prompt': { type: 'text', message: 'optText', validate: () => true, result: (v) => v + '!' } },
          optNum: { type: 'number', 'x-prompt': { type: 'numeral', message: 'optNum', validate: () => true, result: (v) => v + 1 } },
          optInt: { type: 'integer', 'x-prompt': { type: 'number', message: 'optInt', validate: () => true, result: (v) => v + 1 } },
          optConfirm: { type: 'boolean', 'x-prompt': { type: 'confirm', message: 'optConfirm', validate: () => true, result: (v) => !v } },
          optToggle: { type: 'boolean', 'x-prompt': { type: 'toggle', message: 'optToggle', validate: () => true, result: (v) => !v } },
          optSelect: { type: 'string', enum: ['first', 'second'], 'x-prompt': { type: 'select', message: 'optSelect', validate: () => true, result: (v) => v + '!' } },
          optAuto: { type: 'string', enum: ['alpha', 'beta'], 'x-prompt': { type: 'autocomplete', message: 'optAuto', validate: () => true, result: (v) => v + '!' } },
          optMulti: { type: 'array', items: { type: 'string', enum: ['x', 'y'] }, 'x-prompt': { type: 'multiselect', message: 'optMulti', validate: () => true, result: (v) => v } },
          optList: { type: 'array', items: { type: 'string' }, 'x-prompt': { type: 'list', message: 'optList', validate: () => true, result: (v) => v } },
          withDefault: { type: 'string', default: 'fallback' },
          nullableStr: { type: ['string', 'null'] },
          zeroNum: { type: 'integer' },
          falseBool: { type: 'boolean' },
          firstChoice: { type: 'string', enum: ['one', 'two'] },
        },
      };
      const store = makeHostAsker(
        (list) => {
          const r = {};
          for (const q of list) {
            if (q.name === 'zeroNum') r.zeroNum = 0;
            if (q.name === 'falseBool') r.falseBool = false;
            if (q.name === 'firstChoice') r.firstChoice = 'one';
          }
          return r;
        },
        {
          onValidateCall: (name) => validateCalls.push(name),
          onResultCall: (name) => resultCalls.push(name),
        }
      );
      const out = await als.run(store, () => ofs({ schema }));
      emit({
        out,
        validateCalls,
        resultCalls,
      });
    `);
    const omittedKeys = [
      'optInput',
      'optText',
      'optNum',
      'optInt',
      'optConfirm',
      'optToggle',
      'optSelect',
      'optAuto',
      'optMulti',
      'optList',
    ];
    for (const k of omittedKeys) {
      expect(Object.hasOwn(data.out, k), `expected ${k} to be absent`).toBe(false);
      expect(data.validateCalls).not.toContain(k);
      expect(data.resultCalls).not.toContain(k);
    }
    expect(data.out.withDefault).toBe('fallback');
    expect(data.out.nullableStr).toBeNull();
    expect(data.out.zeroNum).toBe(0);
    expect(data.out.falseBool).toBe(false);
    expect(data.out.firstChoice).toBe('one');
  });

  test('__back is treated as a literal answer behind the door (Back disabled)', () => {
    const { data } = runWithWorkspaceDeps(`
      import ofs from './src/index.js';
      ${HOST_HELPER}
      const rounds = [];
      const als = new AsyncLocalStorage();
      globalThis[ASKER_KEY] = als;
      const schema = {
        type: 'object',
        properties: {
          first: { type: 'string' },
          second: { type: 'string' },
        },
        required: ['first', 'second'],
      };
      const store = makeHostAsker(
        () => ({ first: 'hello', second: '__back' }),
        { onCall: (list) => rounds.push(list.map((q) => ({ name: q.name, footer: q.footer }))) }
      );
      const out = await als.run(store, () => ofs({ schema }));
      emit({ out, rounds });
    `);
    expect(data.out).toEqual({ first: 'hello', second: '__back' });
    expect(data.rounds).toHaveLength(1);
    expect(JSON.stringify(data.rounds)).not.toContain('Shift+Tab');
    expect(JSON.stringify(data.rounds)).not.toContain('Ctrl+O');
  });

  test('session.log messages (array constraints, duplicate retry, dependentRequired) are forwarded into options.about instead of console.log or q.message/description', () => {
    const { data, stdout } = runWithWorkspaceDeps(`
      import ofs from './src/index.js';
      ${HOST_HELPER}
      const seen = [];
      const als = new AsyncLocalStorage();
      globalThis[ASKER_KEY] = als;
      const schema = {
        type: 'object',
        properties: {
          tags: {
            type: 'array',
            description: 'Tags for service',
            minItems: 2,
            maxItems: 3,
            uniqueItems: true,
            items: { type: 'string' },
          },
          useCard: { type: 'boolean' },
          cardNo: { type: 'string', description: 'Card number' },
        },
        required: ['tags', 'useCard'],
        dependentRequired: { useCard: ['cardNo'] },
      };
      let tagTries = 0;
      const store = makeHostAsker(
        (list) => {
          const r = {};
          for (const q of list) {
            if (q.name === 'useCard') r.useCard = true;
            else if (q.message.includes('Card number')) r[q.name] = '4111';
            else if (q.type === 'confirm' && q.message.includes('different value')) r[q.name] = true;
            else if (q.type === 'confirm') r[q.name] = false;
            else {
              tagTries++;
              r[q.name] = tagTries === 1 ? 'a' : (tagTries === 2 ? 'a' : 'b');
            }
          }
          return r;
        },
        {
          onCall: (list, opts) => {
            for (const q of list) {
              seen.push({ name: q.name, message: q.message, description: q.description, about: opts?.about });
            }
          },
        }
      );
      const out = await als.run(store, () => ofs({ schema }));
      emit({ out, seen });
    `);
    expect(data.out).toEqual({ tags: ['a', 'b'], useCard: true, cardNo: '4111' });
    expect(stdout.trim()).toBe('');
    const firstTag = data.seen.find((q) => q.message.includes('tags[0]'));
    expect(firstTag.about).toContain('Minimum items: 2');
    expect(firstTag.about).toContain('Maximum items: 3');
    expect(firstTag.about).toContain('Items must be unique');
    expect(firstTag.message).not.toContain('Minimum items: 2');
    expect(firstTag.description).toBeUndefined();
    const retryQ = data.seen.find((q) => q.message.includes('different value'));
    expect(retryQ.about).toContain('must be unique');
    expect(retryQ.message).not.toContain('must be unique');
    const depQ = data.seen.find((q) => q.message.includes('Card number'));
    expect(depQ.about).toContain('Because "useCard" is present, "cardNo" is also required.');
    expect(depQ.message).not.toContain('Because "useCard" is present');
    expect(depQ.description).toBeUndefined();
  });

  test('options.about identifies each object form (root omitted when untitled, nested db: Database, untitled sub, list item e[0]: Entry)', () => {
    const { data } = runWithWorkspaceDeps(`
      import ofs from './src/index.js';
      ${HOST_HELPER}
      const rounds = [];
      const als = new AsyncLocalStorage();
      globalThis[ASKER_KEY] = als;
      const schema = {
        type: 'object',
        properties: {
          name: { type: 'string' },
          db: {
            type: 'object',
            title: 'Database',
            properties: {
              host: { type: 'string', title: 'Host' },
              port: { type: 'integer', title: 'Port' },
            },
            required: ['host', 'port'],
          },
          sub: {
            type: 'object',
            properties: {
              k: { type: 'string' },
            },
            required: ['k'],
          },
          e: {
            type: 'array',
            minItems: 1,
            maxItems: 1,
            items: {
              type: 'object',
              title: 'Entry',
              properties: { h: { type: 'string', title: 'Header' } },
              required: ['h'],
            },
          },
        },
        required: ['name', 'e'],
      };
      const store = makeHostAsker(
        (list) => {
          const r = {};
          for (const q of list) r[q.name] = q.name === 'port' ? 5432 : 'v';
          return r;
        },
        { onCall: (list, opts) => rounds.push({ names: list.map((q) => q.name), about: opts?.about }) }
      );
      const out = await als.run(store, () => ofs({ schema }));

      const titledRounds = [];
      const titledRoot = {
        type: 'object',
        title: 'App Config',
        properties: { a: { type: 'string' } },
        required: ['a'],
      };
      const store2 = makeHostAsker(
        () => ({ a: 'x' }),
        { onCall: (list, opts) => titledRounds.push({ names: list.map((q) => q.name), about: opts?.about }) }
      );
      await als.run(store2, () => ofs({ schema: titledRoot }));

      emit({ out, rounds, titledRounds });
    `);
    expect(data.rounds).toEqual([
      { names: ['name'], about: undefined },
      { names: ['host', 'port'], about: 'db: Database' },
      { names: ['k'], about: 'sub' },
      { names: ['h'], about: 'Array constraints for e:\nMinimum items: 1\nMaximum items: 1\ne[0]: Entry' },
    ]);
    expect(data.titledRounds).toEqual([
      { names: ['a'], about: 'App Config' },
    ]);
  });

  test('description is omitted when message already uses it, and kept when title or x-prompt.message differs', () => {
    const { data } = runWithWorkspaceDeps(`
      import ofs from './src/index.js';
      ${HOST_HELPER}
      const fields = [];
      const als = new AsyncLocalStorage();
      globalThis[ASKER_KEY] = als;
      const schema = {
        type: 'object',
        properties: {
          descOnly: { type: 'string', description: 'Only a description' },
          titleAndDesc: { type: 'string', title: 'Short Title', description: 'Longer description' },
          customMsg: { type: 'string', description: 'Schema desc', 'x-prompt': { type: 'input', message: 'Prompt msg' } },
          optDescOnly: { type: 'string', description: 'Optional desc' },
        },
        required: ['descOnly', 'titleAndDesc', 'customMsg'],
      };
      const store = makeHostAsker(
        () => ({ descOnly: 'a', titleAndDesc: 'b', customMsg: 'c' }),
        {
          onCall: (list) => {
            for (const q of list) {
              fields.push({ name: q.name, title: q.title, message: q.message, description: q.description });
            }
          },
        }
      );
      await als.run(store, () => ofs({ schema }));
      emit(fields);
    `);
    const byName = Object.fromEntries(data.map((f) => [f.name, f]));
    expect(byName.descOnly.description).toBeUndefined();
    expect(byName.optDescOnly.description).toBeUndefined();
    expect(byName.titleAndDesc.title).toBe('Short Title');
    expect(byName.titleAndDesc.description).toBe('Longer description');
    expect(byName.customMsg.description).toBe('Schema desc');
  });

  test('trailing session.log notes left after the last question are flushed to console.warn (never console.log)', () => {
    const { data, stdout, stderr } = runWithWorkspaceDeps(`
      import ofs from './src/index.js';
      ${HOST_HELPER}
      const als = new AsyncLocalStorage();
      globalThis[ASKER_KEY] = als;
      const schema = {
        type: 'object',
        minProperties: 2,
        properties: {
          only: { type: 'string' },
        },
        required: ['only'],
      };
      const store = makeHostAsker(() => ({ only: 'x' }));
      const out = await als.run(store, () => ofs({ schema }));
      emit({ out });
    `);
    expect(data.out).toEqual({ only: 'x' });
    expect(stdout.trim()).toBe('');
    expect(stderr).toContain('Warning:');
    expect(stderr).toMatch(/minProperties|at least 2/i);
  });

  test('password field refuses with PROMPT_NOT_ASKED and leaks neither secret ref value nor secret name', () => {
    const { data, stdout, stderr } = runWithWorkspaceDeps(`
      import ofs from './src/index.js';
      ${HOST_HELPER}
      const seen = [];
      const als = new AsyncLocalStorage();
      globalThis[ASKER_KEY] = als;
      const schema = {
        type: 'object',
        properties: {
          user: { type: 'string' },
          apiKey: { type: 'string', subtype: 'password', description: 'API token' },
        },
        required: ['user', 'apiKey'],
      };
      const store = makeHostAsker(
        () => ({ user: 'alice' }),
        { onCall: (list) => seen.push(list) }
      );
      let errInfo = null;
      try {
        await als.run(store, () => ofs({ schema, ref: { user: 'alice', apiKey: 's3cr3t-val-999' } }));
      } catch (err) {
        errInfo = { code: err?.code, message: err?.message };
      }
      emit({ errInfo, seen });
    `);
    expect(data.errInfo?.code).toBe('PROMPT_NOT_ASKED');
    const all = JSON.stringify({ data, stdout, stderr });
    expect(all).not.toContain('s3cr3t-val-999');
    expect(all).not.toContain('apiKey');
  });

  test('two concurrent AsyncLocalStorage runs stay isolated', () => {
    const { data } = runWithWorkspaceDeps(`
      import ofs from './src/index.js';
      ${HOST_HELPER}
      const als = new AsyncLocalStorage();
      globalThis[ASKER_KEY] = als;
      const schema = {
        type: 'object',
        properties: {
          who: { type: 'string' },
          db: { type: 'object', properties: { host: { type: 'string' } }, required: ['host'] },
        },
        required: ['who'],
      };
      const runOne = (label, delayMs) => als.run(
        makeHostAsker(async (list) => {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          const r = {};
          for (const q of list) r[q.name] = label + ':' + q.name;
          return r;
        }),
        () => ofs({ schema })
      );
      const [a, b] = await Promise.all([runOne('alpha', 40), runOne('beta', 5)]);
      emit({ a, b });
    `);
    expect(data).toEqual({
      a: { who: 'alpha:who', db: { host: 'alpha:host' } },
      b: { who: 'beta:who', db: { host: 'beta:host' } },
    });
  });

  test('500 seeded random schemas produce identical objects via terminal semantics vs host asker door', () => {
    const { data } = runWithWorkspaceDeps(`
      import collect from './src/collectInputsForSchema.js';
      import { BackSignal, createSession } from './src/ask.js';
      import { cloneRef } from './src/xPrompt.js';
      ${HOST_HELPER}

      function rng(s) {
        return () => {
          s |= 0;
          s = (s + 0x6D2B79F5) | 0;
          let t = Math.imul(s ^ (s >>> 15), 1 | s);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
      }

      const hash = (s) => {
        let h = 2166136261;
        for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
        return h >>> 0;
      };

      function genLeaf(r, inArray = false) {
        const pick = (r() * (inArray ? 6 : 7)) | 0;
        if (pick === 0) return { type: 'string' };
        if (pick === 1) return { type: 'integer' };
        if (pick === 2) return { type: 'number' };
        if (pick === 3) return { type: 'boolean' };
        if (pick === 4) return { type: 'string', enum: ['u', 'v', 'w'] };
        if (pick === 5) return { type: ['string', 'null'] };
        return { const: 'fixed' };
      }

      function genObj(r, d) {
        const props = {};
        const req = [];
        const n = 1 + ((r() * 4) | 0);
        for (let i = 0; i < n; i++) {
          const k = 'p' + i;
          const roll = r();
          if (d <= 0 || roll < 0.6) props[k] = genLeaf(r);
          else if (roll < 0.78) props[k] = genObj(r, d - 1);
          else if (roll < 0.90) props[k] = { type: 'array', items: genLeaf(r, true), ...(r() < 0.35 ? { minItems: 1 } : {}), maxItems: 2, ...(r() < 0.3 ? { uniqueItems: true } : {}) };
          else if (roll < 0.95) props[k] = { oneOf: [genObj(r, d - 1), { type: 'string' }] };
          else props[k] = { anyOf: [genObj(r, d - 1), { type: 'integer' }] };
          if (r() < 0.45 && props[k].const === undefined) req.push(k);
        }
        const o = { type: 'object', properties: props, ...(req.length ? { required: req } : {}) };
        if (r() < 0.3) {
          const b = Object.keys(props).find((k) => props[k].type === 'boolean');
          if (b) {
            o.if = { properties: { [b]: { const: true } }, required: [b] };
            o.then = { properties: { zt: { type: 'string' } }, required: ['zt'] };
            o.else = { properties: { ze: { type: 'integer' } } };
          }
        }
        if (r() < 0.25) {
          const b = Object.keys(props).find((k) => props[k].type === 'boolean');
          const other = Object.keys(props).find((k) => k !== b && !req.includes(k) && props[k].const === undefined);
          if (b && other) o.dependentRequired = { [b]: [other] };
        }
        if (r() < 0.2) {
          const e = Object.keys(props).find((k) => Array.isArray(props[k].enum));
          if (e) {
            o.allOf = [{ if: { properties: { [e]: { const: 'u' } }, required: [e] }, then: { properties: { extra: { type: 'string' } }, required: ['extra'] } }];
          }
        }
        return o;
      }

      function sampleRef(s, r) {
        if (r() < 0.35) return undefined;
        if (s.const !== undefined || s.oneOf || s.anyOf) return undefined;
        if (Array.isArray(s.enum)) return s.enum[(r() * s.enum.length) | 0];
        if (Array.isArray(s.type)) return r() < 0.5 ? 'ref-' + ((r() * 5) | 0) : null;
        if (s.type === 'string') return 'ref-' + ((r() * 5) | 0);
        if (s.type === 'integer') return (r() * 5) | 0;
        if (s.type === 'number') return ((r() * 50) | 0) / 10;
        if (s.type === 'boolean') return r() < 0.5;
        if (s.type === 'array') return [];
        if (s.type === 'object') {
          const o = {};
          for (const [k, v] of Object.entries(s.properties || {})) {
            const x = sampleRef(v, r);
            if (x !== undefined) o[k] = x;
          }
          return o;
        }
        return undefined;
      }

      function logicalPathOf(msg) {
        const lastLine = String(msg || '').split('\\n').pop().trim();
        let m;
        if ((m = lastLine.match(/^Enter the value for ([^:]+):/))) return m[1];
        if ((m = lastLine.match(/^Choose the option for ([^:]+):/))) return m[1] + '[oneOf]';
        if ((m = lastLine.match(/^Choose the options for ([^:]+):/))) return m[1] + '[anyOf]';
        if ((m = lastLine.match(/^Add an item to (.+)\\?$/))) return m[1] + '[add-first]';
        if ((m = lastLine.match(/^Do you want to add another item to (.+)\\?$/))) return m[1] + '[add-more]';
        if ((m = lastLine.match(/^Do you want to enter a different value for (.+)\\?$/))) return m[1] + '[retry]';
        return lastLine;
      }

      function logicalAnswer(seed, q) {
        const keyPath = q.path ?? logicalPathOf(q.message);
        const h = hash(seed + '|' + keyPath + '|' + q.type);
        if (keyPath.endsWith('[retry]')) {
          return { value: false };
        }
        if (!q.required && q.initial === undefined && q.type !== 'confirm' && (h % 3) === 0) {
          return { skip: true };
        }
        if (q.type === 'confirm' || q.type === 'toggle') {
          if (!q.required && q.initial === undefined && (h % 5) === 0) return { skip: true };
          return { value: (h & 1) === 1 };
        }
        if (q.type === 'select' || q.type === 'autocomplete') {
          return { value: q.choices[h % q.choices.length].name };
        }
        if (q.type === 'multiselect') {
          return { value: (h & 1) ? [q.choices[0].name] : [] };
        }
        if (q.type === 'numeral' || q.type === 'number') {
          return { value: q.float === false ? (h % 10) : ((h % 100) / 10) };
        }
        return { value: 'v' + (h % 97) };
      }

      async function runTerminal(schema, ref, seed) {
        const session = createSession({
          asker: async (q) => {
            const a = logicalAnswer(seed, { ...q, path: q.path, float: q.schema?.type === 'integer' ? false : undefined });
            if (a.skip) return { action: 'skip' };
            const val = typeof q.toValue === 'function' ? q.toValue(a.value) : a.value;
            return { action: 'answer', value: val };
          },
        });
        session.beginWalk();
        return await collect(schema, '', schema.required || [], cloneRef(ref), { rootSchema: schema, session });
      }

      async function runDoor(schema, ref, seed) {
        const als = new AsyncLocalStorage();
        globalThis[ASKER_KEY] = als;
        const store = makeHostAsker((list) => {
          const out = {};
          for (const q of list) {
            const logical = logicalAnswer(seed, { ...q });
            if (!logical.skip) out[q.name] = logical.value;
          }
          return out;
        });
        return await als.run(store, async () => {
          const session = createSession();
          session.beginWalk();
          return await collect(schema, '', schema.required || [], cloneRef(ref), { rootSchema: schema, session });
        });
      }

      const r = rng(20270101);
      const mismatches = [];
      const origLog = console.log;
      const origWarn = console.warn;
      console.log = () => {};
      console.warn = () => {};
      try {
        for (let i = 0; i < 500; i++) {
          const schema = genObj(r, 2);
          const ref = sampleRef(schema, r) || {};
          const seed = 's' + i;
          const tOut = await runTerminal(schema, ref, seed);
          const dOut = await runDoor(schema, ref, seed);
          if (JSON.stringify(tOut) !== JSON.stringify(dOut)) {
            mismatches.push({ i, tOut, dOut });
            if (mismatches.length >= 5) break;
          }
        }
      } finally {
        console.log = origLog;
        console.warn = origWarn;
      }
      emit({ count: 500, mismatches });
    `);
    expect(data.mismatches).toEqual([]);
  });

  test('src and built dist never import async_hooks', () => {
    const importRe = /(?:from\s+['"](?:node:)?async_hooks['"]|require\s*\(\s*['"](?:node:)?async_hooks['"]\s*\))/;
    for (const file of fs.readdirSync(SRC_DIR)) {
      if (!file.endsWith('.js')) continue;
      const text = fs.readFileSync(path.join(SRC_DIR, file), 'utf8');
      expect(text, file).not.toMatch(importRe);
    }
    const distFile = path.join(DIST_DIR, 'default', 'esm', 'index.js');
    expect(fs.existsSync(distFile)).toBe(true);
    expect(fs.readFileSync(distFile, 'utf8')).not.toMatch(importRe);
  });
});
