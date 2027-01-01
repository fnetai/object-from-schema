import { describe, test, expect } from 'bun:test';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dir, '..');

function runFuzz(envExtra = {}) {
  const script = `
    import collect from './src/collectInputsForSchema.js';
    import { BackSignal, createSession } from './src/ask.js';
    import { cloneRef } from './src/xPrompt.js';

    function rng(s) {
      return () => {
        s |= 0;
        s = (s + 0x6D2B79F5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    const hashStr = (s) => {
      let x = 2166136261;
      for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
      return x >>> 0;
    };

    function gen(r, d) {
      const k = r();
      if (d <= 0 || k < 0.45) {
        const t = ['string', 'integer', 'boolean', 'enum', 'pw'][(r() * 5) | 0];
        return t === 'enum'
          ? { type: 'string', enum: ['u', 'v', 'w'] }
          : t === 'pw'
            ? { type: 'string', 'x-prompt': { type: 'password', message: 'P' } }
            : { type: t };
      }
      if (k < 0.68) return obj(r, d - 1);
      if (k < 0.82) return { type: 'array', items: gen(r, d - 1), ...(r() < 0.3 ? { minItems: 1 } : {}), maxItems: 3, ...(r() < 0.3 ? { uniqueItems: true } : {}) };
      if (k < 0.90) return { oneOf: [obj(r, d - 1), { type: 'string' }, { type: 'array', items: gen(r, d - 1), maxItems: 3 }] };
      if (k < 0.95) return { anyOf: [obj(r, d - 1), obj(r, d - 1)] };
      return { type: 'object', additionalProperties: { type: 'string' } };
    }

    function obj(r, d) {
      const p = {};
      const q = [];
      const n = 1 + ((r() * 3) | 0);
      for (let i = 0; i < n; i++) {
        const k = 'abcdefgh'[(r() * 8) | 0];
        p[k] = gen(r, d);
        if (r() < 0.5 && !q.includes(k)) q.push(k);
      }
      const o = { type: 'object', properties: p, required: q };
      if (r() < 0.25) {
        const b = Object.keys(p).find((k) => p[k].type === 'boolean');
        if (b) {
          o.if = { properties: { [b]: { const: true } }, required: [b] };
          o.then = { properties: { zt: { type: 'string' } }, required: ['zt'] };
          o.else = { properties: { ze: { type: 'integer' } } };
        }
      }
      return o;
    }

    function sample(s, r) {
      if (r() < 0.25) return undefined;
      if (s.enum) return s.enum[(r() * 3) | 0];
      if (s.oneOf || s.anyOf) return undefined;
      switch (s.type) {
        case 'string': return 'r' + ((r() * 9) | 0);
        case 'integer': return (r() * 5) | 0;
        case 'boolean': return r() < 0.5;
        case 'array': return Array.from({ length: 1 + ((r() * 2) | 0) }, () => sample(s.items, r)).filter((x) => x !== undefined);
        case 'object': {
          const o = {};
          for (const [k, v] of Object.entries(s.properties || {})) {
            const x = sample(v, r);
            if (x !== undefined) o[k] = x;
          }
          return o;
        }
        default: return undefined;
      }
    }

    function expectedLabel(qPath) {
      return String(qPath || '')
        .replace(/\\[\\d+\\]\\[(?:add-more|retry)\\]$/g, '')
        .replace(/\\[(?:oneOf|anyOf|value|add-first|add-more|add-more-after-existing|retry|entry-more-\\d+|entry-name-\\d+)\\]$/g, '')
        .replace(/\\.$/, '');
    }

    async function run(schema, ref, seed, withBack) {
      const r = rng(seed * 7 + 1);
      let n = 0;
      let backs = 0;
      const hashErrors = [];
      const labelErrors = [];
      const retryHits = new Map();
      const answeredStack = [];

      const asker = async (q) => {
        if (++n > 4000) throw new Error('LOOP');
        const msg = String(q.message ?? '');
        if (/#\\d/.test(msg)) hashErrors.push(msg);
        if (!q.title && !q.description && !q.xPrompt?.message) {
          const want = expectedLabel(q.path);
          if (want && !msg.includes(want)) {
            labelErrors.push({ path: q.path, want, msg });
          }
        }
        if (withBack && q.canGoBack && r() < 0.25) {
          backs++;
          const prevKey = answeredStack.pop();
          if (prevKey !== undefined) {
            retryHits.set(prevKey, Math.max(0, (retryHits.get(prevKey) || 1) - 1));
          }
          return { action: 'back' };
        }
        const hitKey = q.path + '\\0' + q.kind;
        const attempt = retryHits.get(hitKey) || 0;
        retryHits.set(hitKey, attempt + 1);
        answeredStack.push(hitKey);
        const x = hashStr(seed + '|' + q.path + '|' + q.kind + '|' + attempt);
        if (q.skippable && x % 5 === 0 && q.canSkip) return { action: 'skip' };
        let v;
        const ch = q.choices;
        if (q.kind === 'multiselect') v = ch ? ch.filter((c, i) => (x >> i) & 1).map((c) => c?.value ?? c?.name ?? c) : [];
        else if (ch) {
          const c = ch[x % ch.length];
          v = c?.value ?? c?.name ?? c;
        } else if (/confirm|toggle/.test(q.kind) || q.type === 'confirm') {
          v = /add-|add_|retry/.test(q.path) ? (attempt === 0 && x % 3 === 0) : x % 2 === 0;
        } else if (/number|numeral/.test(q.kind)) {
          v = x % 50;
        } else {
          v = 's' + (x % 3) + (attempt > 0 ? '_' + attempt : '');
        }
        return { action: 'answer', value: v };
      };

      const s = createSession({ asker });
      s.log = () => {};
      let res;
      for (;;) {
        s.beginWalk();
        try {
          res = await collect(schema, '', schema.required || [], cloneRef(ref), { rootSchema: schema, session: s });
          break;
        } catch (e) {
          if (e instanceof BackSignal || e?.name === 'BackSignal') continue;
          throw e;
        }
      }
      return { res, backs, hashErrors, labelErrors };
    }

    const N = 300;
    let backs = 0;
    let diffs = 0;
    let refChanged = 0;
    const hashErrors = [];
    const labelErrors = [];
    const diffSamples = [];

    for (let i = 0; i < N; i++) {
      const r = rng(i + 1);
      const schema = obj(r, 3);
      const ref = r() < 0.5 ? (sample(schema, r) ?? {}) : {};
      const keep = JSON.stringify(ref);
      const a = await run(schema, ref, i, false);
      const b = await run(schema, ref, i, true);
      backs += b.backs;
      if (JSON.stringify(ref) !== keep) refChanged++;
      hashErrors.push(...a.hashErrors, ...b.hashErrors);
      labelErrors.push(...a.labelErrors, ...b.labelErrors);
      if (JSON.stringify(a.res) !== JSON.stringify(b.res)) {
        diffs++;
        if (diffSamples.length < 3) {
          diffSamples.push({ seed: i, a: a.res, b: b.res });
        }
      }
    }

    process.stdout.write(JSON.stringify({ N, backs, diffs, refChanged, hashErrors: hashErrors.slice(0, 5), labelErrors: labelErrors.slice(0, 5), diffSamples }));
  `;

  const r = spawnSync(process.execPath, ['-e', script], {
    cwd: ROOT,
    env: {
      ...process.env,
      ...envExtra,
      NODE_PATH: path.join(ROOT, '.workspace/bun/node_modules'),
    },
    encoding: 'utf8',
    timeout: 60_000,
  });
  expect(r.status, `${r.stderr}\n${r.stdout}`).toBe(0);
  return JSON.parse(r.stdout);
}

describe('randomized Back replay fuzz test (300 schemas, fixed seed)', () => {
  test('matches no-Back result, leaves ref untouched, no #<n> in messages, dotted paths present', () => {
    const out = runFuzz();
    expect(out.backs).toBeGreaterThan(50);
    expect(out.diffs, JSON.stringify(out.diffSamples)).toBe(0);
    expect(out.refChanged).toBe(0);
    expect(out.hashErrors).toEqual([]);
    expect(out.labelErrors).toEqual([]);
  }, 60_000);
});
