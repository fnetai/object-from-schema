import { describe, test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runScriptedCase } from './pty-runner.js';
import resolveStyles from '../src/styles.js';

const ROOT = path.resolve(import.meta.dir, '..');
const RUN_ONE = path.join(import.meta.dir, 'run-one.mjs');
const SHIFT_TAB = '\x1b[Z';
const CTRL_O = '\x0f';
const CTRL_U = '\x15';

function runWithWorkspaceDeps(script) {
  const r = spawnSync(process.execPath, ['-e', script], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_PATH: path.join(ROOT, '.workspace/bun/node_modules'),
    },
    encoding: 'utf8',
    timeout: 10_000,
  });
  expect(r.status, `${r.stderr}\n${r.stdout}`).toBe(0);
  return r.stdout;
}

describe('0.2.0 inner door, invariants a-i, navigation, single-question x-prompt, and styles', () => {
  test('invariant (a): record stores post-result value and replay never re-runs asker, result, or validate', () => {
    runWithWorkspaceDeps(`
      import { createSession, BackSignal } from './src/ask.js';
      import collectInputsForSchema from './src/collectInputsForSchema.js';

      let a2 = 0, r2 = 0, v2 = 0;
      const schema = {
        type: 'object',
        properties: {
          first: {
            type: 'string',
            'x-prompt': {
              type: 'input',
              message: 'First:',
              result: (v) => { r2++; return String(v).toUpperCase(); },
              validate: () => { v2++; return true; },
            },
          },
          second: { type: 'string' },
          third: { type: 'string' },
        },
      };
      const session = createSession({
        asker: async (q) => {
          a2++;
          if (q.path === 'first') {
            if (q.validate('hi') !== true) throw new Error('validate failed');
            return { action: 'answer', value: q.result('hi') };
          }
          if (q.path === 'second' && a2 === 2) return { action: 'answer', value: 'two' };
          if (q.path === 'third' && a2 === 3) return { action: 'back' };
          if (q.path === 'second' && a2 === 4) {
            if (q.initial !== 'two') throw new Error('expected stashed initial two, got ' + q.initial);
            return { action: 'answer', value: 'TWO' };
          }
          if (q.path === 'third' && a2 === 5) return { action: 'answer', value: 'three' };
          throw new Error('Unexpected ' + q.path + ' at ' + a2);
        },
      });
      let out;
      while (true) {
        session.beginWalk();
        try {
          out = await collectInputsForSchema(schema, '', [], {}, { rootSchema: schema, session });
          break;
        } catch (e) {
          if (!(e instanceof BackSignal)) throw e;
        }
      }
      if (JSON.stringify(out) !== JSON.stringify({ first: 'HI', second: 'TWO', third: 'three' })) {
        throw new Error('unexpected out: ' + JSON.stringify(out));
      }
      if (r2 !== 1 || v2 !== 1) throw new Error('expected r2=1 v2=1, got ' + r2 + ',' + v2);
    `);
  });

  test('invariant (b): back restarts from fresh structuredClone of ref without leaking mutations', () => {
    runWithWorkspaceDeps(`
      import { createSession, BackSignal } from './src/ask.js';
      import collectInputsForSchema from './src/collectInputsForSchema.js';

      const ref = { tags: ['orig'], nested: { a: 1 } };
      const seenTags = [];
      const schema = {
        type: 'object',
        properties: { a: { type: 'string' }, b: { type: 'string' } },
      };
      let step = 0;
      const session = createSession({
        asker: async (q) => {
          step++;
          if (q.path === 'a' && step === 1) return { action: 'answer', value: 'first' };
          if (q.path === 'b' && step === 2) return { action: 'back' };
          if (q.path === 'a' && step === 3) return { action: 'answer', value: 'second' };
          if (q.path === 'b' && step === 4) return { action: 'answer', value: 'done' };
          return { action: 'answer', value: '' };
        },
      });
      while (true) {
        session.beginWalk();
        const walkRef = structuredClone(ref);
        seenTags.push(walkRef.tags);
        walkRef.tags.push('mutated');
        try {
          await collectInputsForSchema(schema, '', [], walkRef, { rootSchema: schema, session });
          break;
        } catch (e) {
          if (!(e instanceof BackSignal)) throw e;
        }
      }
      if (JSON.stringify(ref.tags) !== JSON.stringify(['orig'])) throw new Error('ref mutated');
      if (seenTags.length !== 2 || JSON.stringify(seenTags[0]) !== JSON.stringify(['orig', 'mutated']) || JSON.stringify(seenTags[1]) !== JSON.stringify(['orig', 'mutated'])) {
        throw new Error('walkRef leaked: ' + JSON.stringify(seenTags));
      }
    `);
  });

  test('invariant (c): changing a branching answer truncates mismatched tail and asks new branch live', () => {
    runWithWorkspaceDeps(`
      import { createSession, BackSignal } from './src/ask.js';
      import collectInputsForSchema from './src/collectInputsForSchema.js';

      const schema = {
        type: 'object',
        properties: { mode: { type: 'string', enum: ['local', 'cloud'] } },
        required: ['mode'],
        allOf: [{
          if: { properties: { mode: { const: 'cloud' } } },
          then: {
            properties: {
              region: { type: 'string', description: 'Cloud region' },
              bucket: { type: 'string', description: 'Bucket name' },
            },
            required: ['region', 'bucket'],
          },
          else: {
            properties: { dir: { type: 'string', description: 'Local directory' } },
            required: ['dir'],
          },
        }],
      };
      const asked = [];
      let step = 0;
      const session = createSession({
        asker: async (q) => {
          step++;
          asked.push(q.path);
          if (step === 1) return { action: 'answer', value: 'cloud' };
          if (step === 2) return { action: 'answer', value: 'eu-west' };
          if (step === 3) return { action: 'back' };
          if (step === 4) return { action: 'back' };
          if (step === 5) return { action: 'answer', value: 'local' };
          if (step === 6) return { action: 'answer', value: '/tmp/data' };
          throw new Error('Unexpected step ' + step + ' at ' + q.path);
        },
      });
      let result;
      while (true) {
        session.beginWalk();
        try {
          result = await collectInputsForSchema(schema, '', schema.required, {}, { rootSchema: schema, session });
          break;
        } catch (e) {
          if (!(e instanceof BackSignal)) throw e;
        }
      }
      if (JSON.stringify(result) !== JSON.stringify({ mode: 'local', dir: '/tmp/data' })) {
        throw new Error('unexpected result: ' + JSON.stringify(result));
      }
      if (JSON.stringify(asked) !== JSON.stringify(['mode', 'region', 'bucket', 'region', 'mode', 'dir'])) {
        throw new Error('unexpected asked: ' + JSON.stringify(asked));
      }
    `);
  });

  test('invariant (d): multi-back stashes popped answers except secrets', () => {
    runWithWorkspaceDeps(`
      import { createSession, BackSignal } from './src/ask.js';
      import collectInputsForSchema from './src/collectInputsForSchema.js';

      const schema = {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Name' },
          token: { type: 'string', description: 'API Token', 'x-prompt': { type: 'password', message: 'API Token:' } },
          port: { type: 'integer', description: 'Port' },
        },
        required: ['name', 'token', 'port'],
      };
      const initialsSeen = [];
      let step = 0;
      const session = createSession({
        asker: async (q) => {
          step++;
          initialsSeen.push({ step, path: q.path, initial: q.initial });
          if (step === 1) return { action: 'answer', value: 'svc' };
          if (step === 2) return { action: 'answer', value: 'super-secret' };
          if (step === 3) return { action: 'back' };
          if (step === 4) return { action: 'back' };
          if (step === 5) return { action: 'answer', value: 'svc2' };
          if (step === 6) return { action: 'answer', value: 'super-secret-2' };
          if (step === 7) return { action: 'answer', value: 8080 };
          throw new Error('Unexpected ' + step);
        },
      });
      let result;
      while (true) {
        session.beginWalk();
        try {
          result = await collectInputsForSchema(schema, '', schema.required, {}, { rootSchema: schema, session });
          break;
        } catch (e) {
          if (!(e instanceof BackSignal)) throw e;
        }
      }
      if (initialsSeen.find((e) => e.step === 5).initial !== 'svc') throw new Error('name not stashed');
      if (initialsSeen.find((e) => e.step === 6).initial !== undefined) throw new Error('secret was stashed');
      if (JSON.stringify(result) !== JSON.stringify({ name: 'svc2', token: 'super-secret-2', port: 8080 })) {
        throw new Error('unexpected result: ' + JSON.stringify(result));
      }
    `);
  });

  test('invariant (e): concurrent per-call sessions do not share state', () => {
    runWithWorkspaceDeps(`
      import { createSession } from './src/ask.js';
      import collectInputsForSchema from './src/collectInputsForSchema.js';

      const schema = {
        type: 'object',
        properties: { a: { type: 'string' }, b: { type: 'string' } },
      };
      const makeAsker = (tag) => async (q) => {
        await new Promise((r) => setTimeout(r, tag === 'one' ? 15 : 5));
        return { action: 'answer', value: tag + '-' + q.path };
      };
      const [r1, r2] = await Promise.all([
        collectInputsForSchema(schema, '', [], {}, { rootSchema: schema, session: createSession({ asker: makeAsker('one') }) }),
        collectInputsForSchema(schema, '', [], {}, { rootSchema: schema, session: createSession({ asker: makeAsker('two') }) }),
      ]);
      if (JSON.stringify(r1) !== JSON.stringify({ a: 'one-a', b: 'one-b' })) throw new Error('r1 wrong: ' + JSON.stringify(r1));
      if (JSON.stringify(r2) !== JSON.stringify({ a: 'two-a', b: 'two-b' })) throw new Error('r2 wrong: ' + JSON.stringify(r2));
    `);
  });

  test('#7: exact newline-delimited fservice env result function runs once and returns map', () => {
    runWithWorkspaceDeps(`
      import { createSession } from './src/ask.js';
      import collectInputsForSchema from './src/collectInputsForSchema.js';

      let envCalls = 0;
      const fserviceEnv = {
        type: 'object',
        properties: {
          env: {
            type: 'object',
            additionalProperties: { type: 'string' },
            'x-prompt': {
              type: 'input',
              message: 'Enter environment variables (KEY=VALUE format, one per line):',
              result: (r) => {
                envCalls++;
                if (!r) return {};
                return r.split('\\n').filter((n) => n.includes('=')).reduce((n, o) => {
                  const [a, ...c] = o.split('=');
                  n[a.trim()] = c.join('=').trim();
                  return n;
                }, {});
              },
            },
          },
        },
      };
      const session = createSession({
        asker: async (q) => ({ action: 'answer', value: q.result('PORT=8080\\nHOST=127.0.0.1') }),
      });
      const out = await collectInputsForSchema(fserviceEnv, '', [], {}, { rootSchema: fserviceEnv, session });
      if (JSON.stringify(out) !== JSON.stringify({ env: { PORT: '8080', HOST: '127.0.0.1' } })) {
        throw new Error('unexpected out: ' + JSON.stringify(out));
      }
      if (envCalls !== 1) throw new Error('expected envCalls=1, got ' + envCalls);
    `);
  });

  test('invariant (f): optional array preserves ref items; empty optional array asks Add an item first and omits on no', () => {
    const schema = {
      type: 'object',
      properties: {
        tags: { type: 'array', items: { type: 'string' }, description: 'Tags' },
        notes: { type: 'array', items: { type: 'string' }, description: 'Notes' },
        name: { type: 'string', description: 'Name' },
      },
    };

    const kept = runScriptedCase({
      schema,
      ref: { tags: ['existing-a', 'existing-b'], name: 'svc' },
      steps: [
        { wait: 'Do you want to add another item to tags?', send: 'n' },
        { wait: 'Add an item to notes?', send: 'n' },
        { wait: 'Name', send: '\r' },
      ],
    });
    expect(kept.status).toBe(0);
    expect(kept.result).toEqual({ tags: ['existing-a', 'existing-b'], name: 'svc' });
    expect(kept.transcript.join('\n')).toContain('tags already has 2 item(s): existing-a, existing-b');

    const appended = runScriptedCase({
      schema,
      ref: { tags: ['existing-a'] },
      steps: [
        { wait: 'Do you want to add another item to tags?', send: 'y' },
        { wait: 'Enter the value for tags[1]:', send: 'added-b\r' },
        { wait: 'Do you want to add another item to tags?', send: 'n' },
        { wait: 'Add an item to notes?', send: 'n' },
        { wait: 'Name', send: 'ok\r' },
      ],
    });
    expect(appended.status).toBe(0);
    expect(appended.result).toEqual({ tags: ['existing-a', 'added-b'], name: 'ok' });
  });

  test('invariant (f): optional root array declined returns []', () => {
    const schema = {
      type: 'array',
      items: { type: 'string' },
    };
    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Add an item to the array?', send: 'n' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual([]);
  });

  test('invariant (g): __back ignored on secrets, __skip skips optional before validate/result and rejects on required', () => {
    const schema = {
      type: 'object',
      properties: {
        first: { type: 'string', description: 'First' },
        secret: { type: 'string', description: 'Secret', 'x-prompt': { type: 'password', message: 'Secret:' } },
        optNum: { type: 'integer', minimum: 100, description: 'OptNum' },
        optRef: { type: 'string', format: 'email', description: 'OptRef' },
        req: { type: 'string', minLength: 3, description: 'Req' },
      },
      required: ['first', 'secret', 'req'],
    };

    const run = runScriptedCase({
      schema,
      ref: { optRef: 'old@example.com' },
      steps: [
        { wait: 'First (required)', send: 'one\r' },
        // Typing __back into password MUST be treated as the literal password, NOT back!
        { wait: 'Secret:', send: '__back\r' },
        // Skip optional number via Ctrl+O, skip optional ref field via __skip (bypassing email validate)
        { wait: 'OptNum', send: CTRL_O },
        { wait: 'OptRef', send: `${CTRL_U}__skip\r` },
        // Required field: __skip is NOT accepted as skip (stored/checked normally, minLength 3 passes)
        { wait: 'Req (required)', send: '__skip\r' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ first: 'one', secret: '__back', req: '__skip' });
  });

  test('invariant (h): pipe / non-TTY works line-by-line and does not print key footer', () => {
    const schema = {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Service name' },
        port: { type: 'integer', description: 'Port' },
        note: { type: 'string', description: 'Optional note' },
      },
      required: ['name'],
    };
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-pipe-'));
    const payloadPath = path.join(tmpDir, 'payload.json');
    fs.writeFileSync(payloadPath, JSON.stringify({ schema, format: 'json' }), 'utf8');
    try {
      const r = spawnSync(process.execPath, [RUN_ONE, payloadPath], {
        input: 'web\n8080\n__skip\n',
        encoding: 'utf8',
        timeout: 10_000,
      });
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).not.toContain('Shift+Tab');
      expect(r.stdout).not.toContain('Ctrl+O');
      const m = r.stdout.match(/__OFS_RESULT__([\s\S]*?)__OFS_END__/);
      expect(m).not.toBeNull();
      expect(JSON.parse(m[1])).toEqual({ name: 'web', port: 8080 });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('invariant (i) & #4: Shift+Tab back, multi-back, Ctrl+O skip clears ref, nullable schema keeps null', () => {
    const schema = {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Name' },
        env: { type: 'string', enum: ['dev', 'prod'], description: 'Env' },
        optClear: { type: 'string', description: 'OptClear' },
        optNullable: { type: ['string', 'null'], description: 'OptNullable' },
        ok: { type: 'boolean', description: 'Confirm' },
      },
      required: ['name', 'env'],
    };

    const run = runScriptedCase({
      schema,
      ref: { optClear: 'remove-me', optNullable: 'was-set' },
      steps: [
        { wait: 'Name (required)', send: 'alpha\r' },
        { wait: 'Env (required)', send: '\x1b[B\r' }, // select prod
        // At OptClear: Shift+Tab back to Env, Shift+Tab back to Name, re-enter beta
        { wait: 'OptClear', send: SHIFT_TAB },
        { wait: 'Env (required)', send: SHIFT_TAB },
        { wait: 'Name (required)', send: `${CTRL_U}beta\r` },
        // Env was stashed as 'prod'; Enter keeps 'prod'
        { wait: 'Env (required)', send: '\r' },
        // Ctrl+O clears optClear (omitted) and clears optNullable (null because schema allows null)
        { wait: 'OptClear', send: CTRL_O },
        { wait: 'OptNullable', send: CTRL_O },
        { wait: 'Confirm', send: 'y' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({
      name: 'beta',
      env: 'prod',
      optNullable: null,
      ok: true,
    });
  });

  test('#4: optional ref cleared inside allOf/if branch is deleted from result', () => {
    const schema = {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['a', 'b'] },
      },
      required: ['mode'],
      allOf: [
        {
          if: { properties: { mode: { const: 'a' } } },
          then: {
            properties: {
              extra: { type: 'string', description: 'Extra' },
            },
          },
        },
      ],
    };
    const run = runScriptedCase({
      schema,
      ref: { mode: 'a', extra: 'stale' },
      steps: [
        { wait: 'Enter the value for mode:', send: '\r' },
        { wait: 'Extra', send: CTRL_O },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ mode: 'a' });
  });

  test('#7: real fservice manifest schema asks args and env in one question each and omits empty optional fields', () => {
    const fserviceSchema = {
      type: 'object',
      required: ['name', 'binary'],
      properties: {
        name: { type: 'string', description: 'Service name', 'x-prompt': { type: 'input', message: 'Enter service name:' } },
        binary: {
          type: 'string',
          description: 'Binary name in the bin directory',
          'x-prompt': { type: 'select', message: 'Select binary:', choices: ['agent-board', 'worker'] },
        },
        description: { type: 'string', description: 'Service description', 'x-prompt': { type: 'input', message: 'Enter service description:' } },
        args: {
          type: 'array',
          items: { type: 'string' },
          description: 'Command line arguments',
          'x-prompt': {
            type: 'input',
            message: 'Enter command line arguments (space-separated):',
            result: '(r) => r ? r.split(" ") : []',
          },
        },
        env: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'Environment variables',
          'x-prompt': {
            type: 'input',
            message: 'Enter environment variables (KEY=VALUE format, one per line):',
            result: '(r) => { if (!r) return {}; return r.split(",").filter((n) => n.includes("=")).reduce((n, o) => { const [a, ...c] = o.split("="); n[a.trim()] = c.join("=").trim(); return n; }, {}); }',
          },
        },
        workingDir: { type: 'string', description: 'Working directory', 'x-prompt': { type: 'input', message: 'Enter working directory (optional):' } },
        user: { type: 'string', description: 'User to run the service as', 'x-prompt': { type: 'input', message: 'Enter user to run the service as (optional):' } },
        autoStart: { type: 'boolean', default: false, 'x-prompt': { type: 'confirm', message: 'Start service on boot?', initial: false } },
      },
    };

    const run = runScriptedCase({
      schema: fserviceSchema,
      steps: [
        { wait: 'Enter service name:', send: 'demo\r' },
        { wait: 'Select binary:', send: '\r' },
        { wait: 'Enter service description:', send: 'Demo svc\r' },
        { wait: 'Enter command line arguments (space-separated):', send: '--port 8080\r' },
        { wait: 'Enter environment variables', send: 'PORT=8080,HOST=127.0.0.1\r' },
        { wait: 'Enter working directory (optional):', send: '\r' },
        { wait: 'Enter user to run the service as (optional):', send: '\r' },
        { wait: 'Start service on boot?', send: '\r' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({
      name: 'demo',
      binary: 'agent-board',
      description: 'Demo svc',
      args: ['--port', '8080'],
      env: { PORT: '8080', HOST: '127.0.0.1' },
      autoStart: false,
    });
    expect(Object.hasOwn(run.result, 'workingDir')).toBe(false);
    expect(Object.hasOwn(run.result, 'user')).toBe(false);
  });

  test('#7: array/object with x-prompt type input WITHOUT result still walks item-by-item / entry-by-entry', () => {
    const schema = {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          'x-prompt': { type: 'input', message: 'Ignored without result' },
        },
        labels: {
          type: 'object',
          additionalProperties: { type: 'string' },
          'x-prompt': { type: 'input', message: 'Ignored without result' },
        },
      },
      required: ['items'],
    };

    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for items[0]:', send: 'first\r' },
        { wait: 'Do you want to add another item to items?', send: 'n' },
        { wait: 'Do you want to add an entry to labels?', send: 'y' },
        { wait: 'Name of the entry in labels:', send: 'env\r' },
        { wait: 'Enter the value for labels.env:', send: 'prod\r' },
        { wait: 'Do you want to add another entry to labels?', send: 'n' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ items: ['first'], labels: { env: 'prod' } });
  });

  test('#13: style resolver supports valid ANSI chains, derived getters, functions, booleans, and rejects unknown styles clearly', () => {
    const prevNoColor = process.env.NO_COLOR;
    delete process.env.NO_COLOR;
    try {
      const customFn = (s) => `[${s}]`;
      const styles = resolveStyles({
        primary: 'cyan',
        header: 'bold.blue',
        badge: 'bgRed.white',
        hint: 'dim',
        custom: customFn,
        enabled: true,
        visible: false,
      }, 'profile.name');

      expect(styles.primary('hi')).toBe('\x1b[36mhi\x1b[39m');
      expect(styles.primary.dim('hi')).toBe('\x1b[36m\x1b[2mhi\x1b[22m\x1b[39m');
      expect(styles.header('title')).toBe('\x1b[1m\x1b[34mtitle\x1b[39m\x1b[22m');
      expect(styles.badge('!')).toBe('\x1b[41m\x1b[37m!\x1b[39m\x1b[49m');
      expect(styles.custom('ok')).toBe('[ok]');
      expect(styles.enabled).toBe(true);
      expect(styles.visible).toBe(false);
    } finally {
      if (prevNoColor === undefined) delete process.env.NO_COLOR;
      else process.env.NO_COLOR = prevNoColor;
    }

    expect(() => resolveStyles({ primary: 'notacolor' }, 'user.name'))
      .toThrow('Invalid x-prompt style "notacolor" for "primary" at user.name: unknown style "notacolor".');
    expect(() => resolveStyles({ primary: 123 }, 'user.name'))
      .toThrow('Invalid x-prompt style for "primary" at user.name: expected a style name string or function.');
    expect(() => resolveStyles('cyan', 'user.name'))
      .toThrow('Invalid x-prompt styles at user.name');
  });

  test('#13: unknown x-prompt.styles string fails with a clear single Error (not Enquirer TypeError)', () => {
    const schema = {
      type: 'object',
      properties: {
        bad: {
          type: 'string',
          'x-prompt': {
            type: 'input',
            message: 'Bad:',
            styles: { primary: 'notacolor' },
          },
        },
      },
    };
    const run = runScriptedCase({
      schema,
      allowError: true,
      steps: [],
    });
    expect(run.status).not.toBe(0);
    expect(run.transcript.join('\n')).toContain('Invalid x-prompt style "notacolor" for "primary" at bad: unknown style "notacolor".');
  });

  test('single-question result preserves ref on Enter (real fservice manifest), hides env values, and Ctrl+O clears', () => {
    const fserviceSchema = {
      type: 'object',
      required: ['name', 'binary'],
      properties: {
        name: { type: 'string', description: 'Service name', 'x-prompt': { type: 'input', message: 'Enter service name:' } },
        binary: { type: 'string', description: 'Binary', 'x-prompt': { type: 'select', message: 'Select binary:', choices: ['agent-board', 'worker'] } },
        description: { type: 'string', description: 'Service description', 'x-prompt': { type: 'input', message: 'Enter service description:' } },
        args: {
          type: 'array',
          items: { type: 'string' },
          description: 'Command line arguments',
          'x-prompt': {
            type: 'input',
            message: 'Enter command line arguments (space-separated):',
            result: '(r) => { throw new Error("result must not run on empty Enter"); }',
          },
        },
        env: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'Environment variables',
          'x-prompt': {
            type: 'input',
            message: 'Enter environment variables (KEY=VALUE format, one per line):',
            result: '(r) => { throw new Error("result must not run on empty Enter"); }',
          },
        },
        workingDir: { type: 'string', description: 'Working directory', 'x-prompt': { type: 'input', message: 'Enter working directory (optional):' } },
        autoStart: { type: 'boolean', default: false, 'x-prompt': { type: 'confirm', message: 'Start service on boot?', initial: false } },
        restartOnFailure: { type: 'boolean', default: true, 'x-prompt': { type: 'confirm', message: 'Restart service on failure?', initial: true } },
        system: { type: 'boolean', default: true, 'x-prompt': { type: 'confirm', message: 'Register as system service?', initial: true } },
        user: { type: 'string', description: 'User', 'x-prompt': { type: 'input', message: 'Enter user to run the service as (optional):' } },
        instances: { type: 'integer', default: 1, minimum: 1, 'x-prompt': { type: 'number', message: 'Enter number of instances to run:', initial: 1 } },
      },
    };
    const manifest = {
      name: 'board',
      binary: 'worker',
      description: 'Agent board',
      args: ['--port', '7337'],
      env: { API_TOKEN: 'super-secret-value', MODE: 'prod' },
      workingDir: '/srv/board',
      autoStart: false,
      restartOnFailure: true,
      system: true,
      user: 'svc',
      instances: 2,
    };

    const kept = runScriptedCase({
      schema: fserviceSchema,
      ref: manifest,
      steps: [
        { wait: 'Enter service name:', send: '\r' },
        { wait: 'Select binary:', send: '\r' },
        { wait: 'Enter service description:', send: '\r' },
        { wait: 'Enter command line arguments', send: '\r' },
        { wait: 'Enter environment variables', send: '\r' },
        { wait: 'Enter working directory (optional):', send: '\r' },
        { wait: 'Start service on boot?', send: '\r' },
        { wait: 'Restart service on failure?', send: '\r' },
        { wait: 'Register as system service?', send: '\r' },
        { wait: 'Enter user to run the service as (optional):', send: '\r' },
        { wait: 'Enter number of instances to run:', send: '\r' },
      ],
    });
    expect(kept.status).toBe(0);
    expect(kept.result).toEqual(manifest);
    const transcript = kept.transcript.join('\n');
    expect(transcript).toContain('[Enter keeps: 2 items]');
    expect(transcript).toContain('[Enter keeps: API_TOKEN, MODE]');
    expect(transcript).not.toContain('super-secret-value');

    const cleared = runScriptedCase({
      schema: {
        type: 'object',
        properties: {
          args: fserviceSchema.properties.args,
          env: fserviceSchema.properties.env,
        },
      },
      ref: { args: ['--port', '1'], env: { A: 'b' } },
      steps: [
        { wait: 'Enter command line arguments', send: CTRL_O },
        { wait: 'Enter environment variables', send: CTRL_O },
      ],
    });
    expect(cleared.status).toBe(0);
    expect(cleared.result).toEqual({});
  });

  test('Shift+Tab back restores raw typed string before result (and never for secrets)', () => {
    const schema = {
      type: 'object',
      properties: {
        args: {
          type: 'array',
          items: { type: 'string' },
          'x-prompt': {
            type: 'input',
            message: 'Args:',
            result: '(r) => r ? r.split(" ") : []',
          },
        },
        name: { type: 'string', description: 'Name' },
      },
    };
    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Args:', send: 'x y\r' },
        { wait: 'Name', send: SHIFT_TAB },
        // Raw "x y" is pre-filled, so pressing Enter keeps ["x", "y"]!
        { wait: 'Args:', send: '\r' },
        { wait: 'Name', send: 'ok\r' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ args: ['x', 'y'], name: 'ok' });

    // Confirm record holds post-result value while stashedRaw holds raw value (and never for secrets).
    runWithWorkspaceDeps(`
      import { createSession, BackSignal } from './src/ask.js';
      let calls = 0;
      const seen = [];
      const s = createSession({
        asker: async (q) => {
          calls++;
          seen.push({ calls, path: q.path, initial: q.initial, stashedRaw: q.stashedRaw });
          if (calls === 1) return { action: 'answer', value: ['x', 'y'], raw: 'x y' };
          if (calls === 2) return { action: 'back' };
          if (calls === 3) return { action: 'answer', value: ['x', 'y'], raw: 'x y' };
          if (calls === 4) return { action: 'answer', value: 'sec-out', raw: 'sec-in' };
          if (calls === 5) return { action: 'back' };
          return { action: 'answer', value: 'done' };
        },
      });
      await s.ask({ path: 'args', kind: 'input', secret: false });
      try { await s.ask({ path: 'next', kind: 'input', secret: false }); } catch (e) { if (!(e instanceof BackSignal)) throw e; }
      s.beginWalk();
      await s.ask({ path: 'args', kind: 'input', secret: false });
      await s.ask({ path: 'tok', kind: 'password', secret: true });
      try { await s.ask({ path: 'after', kind: 'input', secret: false }); } catch (e) { if (!(e instanceof BackSignal)) throw e; }
      s.beginWalk();
      if (await s.ask({ path: 'args', kind: 'input', secret: false }) === undefined) throw new Error('lost args');
      await s.ask({ path: 'tok', kind: 'password', secret: true });
      const third = seen.find((e) => e.calls === 3);
      if (third.stashedRaw !== 'x y') throw new Error('expected raw x y, got ' + third.stashedRaw);
      if (JSON.stringify(third.initial) !== JSON.stringify(['x', 'y'])) throw new Error('expected post-result initial');
      const secAgain = seen.find((e) => e.calls === 6);
      if (secAgain.stashedRaw !== undefined || secAgain.initial !== undefined) throw new Error('secret leaked in stash');
    `);
  });

  test('back inside $ref object array prints no false ref error, no red cross, and uses dotted path list[0].a', () => {
    const schema = {
      type: 'object',
      $defs: {
        p: {
          type: 'object',
          properties: {
            a: { type: 'string' },
            b: { type: 'string' },
          },
        },
      },
      properties: {
        list: {
          type: 'array',
          minItems: 1,
          items: { $ref: '#/$defs/p' },
        },
      },
    };
    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for list[0].a:', send: 'hi\r' },
        { wait: 'Enter the value for list[0].b:', send: SHIFT_TAB },
        { wait: 'Enter the value for list[0].a:', send: `${CTRL_U}bye\r` },
        { wait: 'Enter the value for list[0].b:', send: 'ok\r' },
        { wait: 'Do you want to add another item to list?', send: 'n' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ list: [{ a: 'bye', b: 'ok' }] });
    const transcript = run.transcript.join('\n');
    expect(transcript).not.toContain('Error resolving reference');
    expect(transcript).not.toContain('✖');
    expect(transcript).toContain('↩');
  });

  test('non-cloneable value in ref (function) does not throw DataCloneError', () => {
    runWithWorkspaceDeps(`
      import objectFromSchema from './.workspace/bun/dist/default/esm/index.js';
      import { cloneRef } from './src/xPrompt.js';

      const fn = () => 1;
      const ref = { a: 'x', f: fn, nested: { list: [1, { b: fn }] } };
      const copy = cloneRef(ref);
      if (copy === ref || copy.nested === ref.nested || copy.nested.list === ref.nested.list) {
        throw new Error('expected deep copy of plain objects and arrays');
      }
      if (copy.f !== fn || copy.nested.list[1].b !== fn) {
        throw new Error('expected function reference preserved');
      }
      // Exercise through objectFromSchema with const property so no TTY is needed.
      const res = await objectFromSchema({
        schema: { type: 'object', properties: { a: { const: 'x' } } },
        ref,
      });
      if (res.a !== 'x' || typeof res.f !== 'function') {
        throw new Error('unexpected result: ' + JSON.stringify(res));
      }
    `);
  });

  test('summarizeExisting shows only count for secret array items', () => {
    const schema = {
      type: 'object',
      properties: {
        tokens: {
          type: 'array',
          items: { type: 'string', subtype: 'password' },
        },
      },
    };
    const run = runScriptedCase({
      schema,
      ref: { tokens: ['top-secret-alpha', 'top-secret-beta'] },
      steps: [
        { wait: 'Do you want to add another item to tokens?', send: 'n' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ tokens: ['top-secret-alpha', 'top-secret-beta'] });
    const transcript = run.transcript.join('\n');
    expect(transcript).toContain('tokens already has 2 item(s).');
    expect(transcript).not.toContain('top-secret-alpha');
    expect(transcript).not.toContain('top-secret-beta');
  });

  test('oneOf/anyOf branches and processTypeInstance preserve dotted paths and full primitive messages', () => {
    // Property o with oneOf: [object{a}] -> o.a (not oa)
    const rOneOfProp = runScriptedCase({
      schema: {
        type: 'object',
        properties: {
          o: {
            oneOf: [
              { type: 'object', properties: { a: { type: 'string' } } },
            ],
          },
        },
      },
      steps: [
        { wait: 'Choose the option for o:', send: '\r' },
        { wait: 'Enter the value for o.a:', send: 'val\r' },
      ],
    });
    expect(rOneOfProp.status).toBe(0);
    expect(rOneOfProp.result).toEqual({ o: { a: 'val' } });

    // Array list with items.oneOf: [object{a}] -> list[0].a (not a)
    const rOneOfArr = runScriptedCase({
      schema: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            minItems: 1,
            items: {
              oneOf: [
                { type: 'object', properties: { a: { type: 'string' } } },
              ],
            },
          },
        },
      },
      steps: [
        { wait: 'Choose the option for list[0]:', send: '\r' },
        { wait: 'Enter the value for list[0].a:', send: 'v1\r' },
        { wait: 'Do you want to add another item to list?', send: 'n' },
      ],
    });
    expect(rOneOfArr.status).toBe(0);
    expect(rOneOfArr.result).toEqual({ list: [{ a: 'v1' }] });

    // Array list with items.anyOf: [object{a}] -> list[0].a (not list[0]a)
    const rAnyOfArr = runScriptedCase({
      schema: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            minItems: 1,
            items: {
              anyOf: [
                { type: 'object', properties: { a: { type: 'string' } } },
              ],
            },
          },
        },
      },
      steps: [
        { wait: 'Choose the options for list[0]:', send: ' \r' },
        { wait: 'Enter the value for list[0].a:', send: 'v2\r' },
        { wait: 'Do you want to add another item to list?', send: 'n' },
      ],
    });
    expect(rAnyOfArr.status).toBe(0);
    expect(rAnyOfArr.result).toEqual({ list: [{ a: 'v2' }] });

    // Plain value in items.oneOf reads "Enter the value for list[0]:" (not bare "list[0]")
    const rPlain = runScriptedCase({
      schema: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            minItems: 1,
            items: {
              oneOf: [{ type: 'string' }],
            },
          },
        },
      },
      steps: [
        { wait: 'Choose the option for list[0]:', send: '\r' },
        { wait: 'Enter the value for list[0]:', send: 'hello\r' },
        { wait: 'Do you want to add another item to list?', send: 'n' },
      ],
    });
    expect(rPlain.status).toBe(0);
    expect(rPlain.result).toEqual({ list: ['hello'] });
  });

  test('nested array inside oneOf branch keeps parent prefix in processTypeInstance', () => {
    const run = runScriptedCase({
      schema: {
        type: 'object',
        properties: {
          list: {
            type: 'array',
            minItems: 1,
            items: {
              oneOf: [
                { type: 'array', minItems: 1, items: { type: 'string' } },
              ],
            },
          },
        },
      },
      steps: [
        { wait: 'Choose the option for list[0]:', send: '\r' },
        { wait: 'Enter the value for list[0][0]:', send: 'deep\r' },
        { wait: 'Do you want to add another item to list[0]?', send: 'n' },
        { wait: 'Do you want to add another item to list?', send: 'n' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ list: [['deep']] });
  });

  test('uniqueItems retry key is never shown in message (l[1].a, not l[1]#1.a)', () => {
    const schema = {
      type: 'object',
      properties: {
        l: {
          type: 'array',
          minItems: 2,
          uniqueItems: true,
          items: {
            type: 'object',
            properties: {
              a: { type: 'string' },
            },
          },
        },
      },
    };
    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for l[0].a:', send: 'dup\r' },
        { wait: 'Enter the value for l[1].a:', send: 'dup\r' },
        { wait: 'Do you want to enter a different value for l?', send: 'y' },
        { wait: 'Enter the value for l[1].a:', send: 'uniq\r' },
        { wait: 'Do you want to add another item to l?', send: 'n' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ l: [{ a: 'dup' }, { a: 'uniq' }] });
    const transcript = run.transcript.join('\n');
    expect(transcript).not.toContain('#1');
    expect(transcript).toContain('l[1].a');
  });

  test('an array chosen in oneOf / anyOf, behind a $ref, or inside an array is the value itself', () => {
    const texts = { type: 'array', title: 'Texts', items: { type: 'string' } };
    const wrap = (pay) => ({ type: 'object', properties: { pay }, required: ['pay'], $defs: { texts } });
    const inList = [
      { wait: 'Enter the value for pay[0][0]:', send: 'A\r' },
      { wait: 'Do you want to add another item to pay[0]?', send: 'n' },
      { wait: 'Do you want to add another item to pay?', send: 'n' },
    ];
    const cases = [
      [wrap({ oneOf: [texts, { type: 'string' }] }), [
        { wait: 'Choose the option for pay:', send: '\r' },
        { wait: 'Enter the value for pay[0]:', send: 'A\r' },
        { wait: 'Do you want to add another item to pay?', send: 'n' },
      ], ['A']],
      [wrap({ anyOf: [texts, { type: 'object', properties: { b: { type: 'string' } } }] }), [
        { wait: 'Choose the options for pay:', send: ' \r' },
        { wait: 'Enter the value for pay[0]:', send: 'A\r' },
        { wait: 'Do you want to add another item to pay?', send: 'n' },
      ], ['A']],
      [wrap({ type: 'array', items: { $ref: '#/$defs/texts' } }), inList, [['A']]],
      [wrap({ type: 'array', items: { type: 'array', items: { type: 'string' } } }), inList, [['A']]],
      [wrap({ type: 'array', items: { oneOf: [texts] } }), [
        { wait: 'Choose the option for pay[0]:', send: '\r' }, ...inList,
      ], [['A']]],
    ];
    for (const [schema, steps, pay] of cases) {
      const run = runScriptedCase({ schema, steps });
      expect(run.status).toBe(0);
      expect(run.result).toEqual({ pay });
    }
  }, 30_000);

  test('an array chosen in oneOf keeps the items that ref holds', () => {
    const run = runScriptedCase({
      schema: { type: 'object', properties: { pay: { oneOf: [{ type: 'array', items: { type: 'string' } }] } } },
      ref: { pay: ['x', 'y'] },
      steps: [
        { wait: 'Choose the option for pay:', send: '\r' },
        { wait: 'Do you want to add another item to pay?', send: 'n' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ pay: ['x', 'y'] });
  });

  test('Ctrl+O leaves out an optional oneOf / anyOf property, and a required one stays', () => {
    const card = { type: 'object', title: 'Card', properties: { n: { type: 'string' } }, required: ['n'] };
    for (const word of ['oneOf', 'anyOf']) {
      const wait = word === 'oneOf' ? 'Choose the option for pay:' : 'Choose the options for pay:';
      const run = runScriptedCase({
        schema: { type: 'object', properties: { pay: { [word]: [card] } } },
        ref: { pay: { n: '1' } },
        steps: [{ wait, send: CTRL_O }],
      });
      expect(run.status).toBe(0);
      expect(run.result).toEqual({});
    }
    const required = runScriptedCase({
      schema: { type: 'object', properties: { pay: { oneOf: [card] } }, required: ['pay'] },
      steps: [
        { wait: 'Choose the option for pay:', send: `${CTRL_O}\r` },
        { wait: 'Enter the value for pay.n:', send: '7\r' },
      ],
    });
    expect(required.result).toEqual({ pay: { n: '7' } });
  });

  test('a branch in a list that is a type list, has no type, or is a choice itself is asked as a value', () => {
    const other = { type: 'integer' };
    const cases = [
      [{ type: ['string', 'null'] }, []],
      [{ title: 'Anything' }, []],
      [{ title: 'Inner', oneOf: [{ type: 'string' }, other] }, [{ wait: 'Inner', send: '\r' }]],
    ];
    for (const [branch, inner] of cases) {
      const run = runScriptedCase({
        schema: { type: 'object', required: ['l'], properties: { l: { type: 'array', items: { oneOf: [branch, other] } } } },
        steps: [
          { wait: 'Choose the option for l[0]:', send: '\r' },
          ...inner,
          { wait: branch.title === 'Anything' ? 'Anything ' : 'Enter the value for l[0]:', send: 'T\r' },
          { wait: 'Do you want to add another item to l?', send: 'n' },
        ],
      });
      expect(run.status).toBe(0);
      expect(run.result).toEqual({ l: ['T'] });
    }
  }, 30_000);

  test('a oneOf beside properties that only names required fields asks nothing of its own', () => {
    const run = runScriptedCase({
      schema: {
        type: 'object',
        required: ['p'],
        properties: {
          p: { type: 'object', properties: { a: { type: 'string' } }, oneOf: [{ required: ['a'] }, { required: ['b'] }] },
        },
      },
      steps: [
        { wait: 'Enter the value for p.a:', send: 'A\r' },
        { wait: 'Choose the option for p:', send: '\r' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ p: { a: 'A' } });
  });

  test('null as a branch is the answer, and a branch that allows null may be left empty in a list', () => {
    const wrap = (x) => ({ type: 'object', required: ['x'], properties: { x } });
    const text = { type: 'string' };
    const more = { wait: 'Do you want to add another item to x?', send: 'n' };
    const second = '\x1b[B\r';
    const cases = [
      [wrap({ oneOf: [text, { type: 'null' }] }), [{ wait: 'Choose the option for x:', send: second }], null],
      [wrap({ type: 'array', items: { oneOf: [text, { type: 'null' }] } }), [{ wait: 'Choose the option for x[0]:', send: second }, more], [null]],
      [wrap({ type: 'array', items: { oneOf: [{ type: ['string', 'null'] }] } }), [
        { wait: 'Choose the option for x[0]:', send: '\r' },
        { wait: 'Enter the value for x[0]:', send: '\r' },
        more,
      ], [null]],
    ];
    for (const [schema, steps, x] of cases) {
      const run = runScriptedCase({ schema, steps });
      expect(run.status).toBe(0);
      expect(run.result).toEqual({ x });
    }
  }, 30_000);

  test('invariant (c) direct: mid-record mismatch truncates stale tail instead of replaying it', () => {
    runWithWorkspaceDeps(`
      import { createSession } from './src/ask.js';
      let step = 0;
      const s = createSession({
        asker: async () => {
          step++;
          if (step === 1) return { action: 'answer', value: 'A' };
          if (step === 2) return { action: 'answer', value: 'A-detail' };
          if (step === 3) return { action: 'answer', value: 'stale-done' };
          if (step === 4) return { action: 'answer', value: 'B-detail' };
          return { action: 'answer', value: 'fresh-done' };
        },
      });
      await s.ask({ path: 'mode', kind: 'select' });
      await s.ask({ path: 'aDetail', kind: 'input' });
      await s.ask({ path: 'done', kind: 'input' });
      s.beginWalk();
      const m = await s.ask({ path: 'mode', kind: 'select' });
      const b = await s.ask({ path: 'bDetail', kind: 'input' });
      const d = await s.ask({ path: 'done', kind: 'input' });
      if (m !== 'A' || b !== 'B-detail' || d !== 'fresh-done') {
        throw new Error('stale tail leaked: ' + JSON.stringify({ m, b, d, step }));
      }
    `);
  });

  test('#18.1: oneOf single-value branch respects enum, const, x-prompt, and minimum/checks', () => {
    // enum: select list instead of free text, refuses nonsense in pipe too
    const enumSchema = {
      type: 'object',
      properties: {
        plan: {
          oneOf: [
            { type: 'string', enum: ['free', 'pro'] },
            { type: 'object', properties: { custom: { type: 'string' } } },
          ],
        },
      },
    };
    const rEnum = runScriptedCase({
      schema: enumSchema,
      steps: [
        { wait: 'Choose the option for plan:', send: '\r' },
        { wait: 'Enter the value for plan:', send: '\x1b[B\r' }, // pick 'pro' from select
      ],
    });
    expect(rEnum.status).toBe(0);
    expect(rEnum.result).toEqual({ plan: 'pro' });

    // const: taken without asking a second question
    const constSchema = {
      type: 'object',
      properties: {
        mode: {
          oneOf: [
            { const: 'auto' },
            { type: 'string' },
          ],
        },
      },
    };
    const rConst = runScriptedCase({
      schema: constSchema,
      steps: [
        { wait: 'Choose the option for mode:', send: '\r' },
      ],
    });
    expect(rConst.status).toBe(0);
    expect(rConst.result).toEqual({ mode: 'auto' });

    // minimum: refuses 2, accepts 5
    const minSchema = {
      type: 'object',
      properties: {
        n: {
          oneOf: [
            { type: 'integer', minimum: 5 },
            { type: 'string' },
          ],
        },
      },
    };
    const rMin = runScriptedCase({
      schema: minSchema,
      steps: [
        { wait: 'Choose the option for n:', send: '\r' },
        { wait: 'Enter the value for n:', send: '2\r' },
        { wait: 'must be >= 5', send: '\x7f5\r' },
      ],
    });
    expect(rMin.status).toBe(0);
    expect(rMin.result).toEqual({ n: 5 });

    // x-prompt: uses custom message and password masking
    const xpSchema = {
      type: 'object',
      properties: {
        auth: {
          oneOf: [
            { type: 'string', 'x-prompt': { type: 'password', message: 'API token:' } },
            { type: 'object', properties: { user: { type: 'string' } } },
          ],
        },
      },
    };
    const rXp = runScriptedCase({
      schema: xpSchema,
      steps: [
        { wait: 'Choose the option for auth:', send: '\r' },
        { wait: 'API token:', send: 'secret\r' },
      ],
    });
    expect(rXp.status).toBe(0);
    expect(rXp.result).toEqual({ auth: 'secret' });
  });

  test('#18.1 pipe: enum in oneOf branch accepts "pro" and refuses "nonsense"', () => {
    const schema = {
      type: 'object',
      properties: {
        plan: {
          oneOf: [
            { type: 'string', enum: ['free', 'pro'] },
            { type: 'object', properties: { custom: { type: 'string' } } },
          ],
        },
      },
    };
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-18pipe-'));
    const payload = path.join(tmp, 'payload.json');
    fs.writeFileSync(payload, JSON.stringify({ schema, format: 'json' }));
    try {
      const ok = spawnSync(process.execPath, [RUN_ONE, payload], { input: '0\npro\n', encoding: 'utf8', timeout: 8000 });
      expect(ok.status, ok.stderr).toBe(0);
      const m = ok.stdout.match(/__OFS_RESULT__([\s\S]*?)__OFS_END__/);
      expect(JSON.parse(m[1])).toEqual({ plan: 'pro' });

      const bad = spawnSync(process.execPath, [RUN_ONE, payload], { input: '0\nnonsense\n', encoding: 'utf8', timeout: 8000 });
      expect(bad.status).not.toBe(0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('#18.2: ref kind mismatch never spreads array/scalar indices into object branch or passes object as scalar/array', () => {
    // Array in ref -> user picks object branch -> no "0", "1" keys!
    const arrObjSchema = {
      type: 'object',
      properties: {
        x: {
          oneOf: [
            { type: 'array', items: { type: 'string' } },
            { type: 'object', properties: { a: { type: 'string' } } },
          ],
        },
      },
    };
    const rArrToObj = runScriptedCase({
      schema: arrObjSchema,
      ref: { x: ['p', 'q'] },
      steps: [
        { wait: 'Choose the option for x:', send: '\x1b[B\r' },
        { wait: 'Enter the value for x.a:', send: 'hi\r' },
      ],
    });
    expect(rArrToObj.status).toBe(0);
    expect(rArrToObj.result).toEqual({ x: { a: 'hi' } });

    // Scalar in ref -> user picks object branch -> no "0", "1", "2" keys!
    const scalarObjSchema = {
      type: 'object',
      properties: {
        x: {
          oneOf: [
            { type: 'string' },
            { type: 'object', properties: { a: { type: 'string' } } },
          ],
        },
      },
    };
    const rScalarToObj = runScriptedCase({
      schema: scalarObjSchema,
      ref: { x: 'abc' },
      steps: [
        { wait: 'Choose the option for x:', send: '\x1b[B\r' },
        { wait: 'Enter the value for x.a:', send: 'hi\r' },
      ],
    });
    expect(rScalarToObj.status).toBe(0);
    expect(rScalarToObj.result).toEqual({ x: { a: 'hi' } });

    // Object in ref -> user picks scalar branch -> object is not passed as [Current: [object Object]]
    const rObjToScalar = runScriptedCase({
      schema: scalarObjSchema,
      ref: { x: { a: 'old' } },
      steps: [
        { wait: 'Choose the option for x:', send: '\r' },
        { wait: 'Enter the value for x:', send: 'fresh\r' },
      ],
    });
    expect(rObjToScalar.status).toBe(0);
    expect(rObjToScalar.result).toEqual({ x: 'fresh' });
    expect(rObjToScalar.transcript.join('\n')).not.toContain('[object Object]');

    // Object in ref -> user picks array branch -> starts fresh at x[0]
    const rObjToArr = runScriptedCase({
      schema: arrObjSchema,
      ref: { x: { a: 'old' } },
      steps: [
        { wait: 'Choose the option for x:', send: '\r' },
        { wait: 'Enter the value for x[0]:', send: 'item1\r' },
        { wait: 'Do you want to add another item to x?', send: 'n' },
      ],
    });
    expect(rObjToArr.status).toBe(0);
    expect(rObjToArr.result).toEqual({ x: ['item1'] });
  });

  test('#18.3: empty answer to a scalar oneOf branch inside a list is refused (no [null])', () => {
    const schema = {
      type: 'object',
      properties: {
        l: {
          type: 'array',
          minItems: 1,
          items: { oneOf: [{ type: 'string' }, { type: 'integer' }] },
        },
      },
    };
    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Choose the option for l[0]:', send: '\r' },
        { wait: 'Enter the value for l[0]: (required)', send: '\r' },
        { wait: 'This field is required.', send: 'filled\r' },
        { wait: 'Do you want to add another item to l?', send: 'n' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ l: ['filled'] });
  });

  test('#18: anyOf with a single-value branch asks it properly instead of returning {}', () => {
    const schema = {
      type: 'object',
      properties: {
        val: {
          anyOf: [
            { type: 'string', enum: ['a', 'b'] },
            { type: 'object', properties: { k: { type: 'string' } } },
          ],
        },
      },
    };
    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Choose the options for val:', send: ' \r' },
        { wait: 'Enter the value for val:', send: '\x1b[B\r' }, // pick 'b'
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ val: 'b' });
  });
});
