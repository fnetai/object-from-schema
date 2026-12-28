import { describe, test, expect } from 'bun:test';
import { runScriptedCase } from './pty-runner.js';

describe('review regression cases (chained conditions, partial faults, $ref/bool/not)', () => {
  test('A: chained allOf/if asks provider once on cloud and skips provider on local', () => {
    const chained = {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['local', 'cloud'] },
        provider: { type: 'string', enum: ['aws', 'gcp'] },
        region: { type: 'string' },
      },
      required: ['kind'],
      allOf: [
        { if: { properties: { kind: { const: 'cloud' } } }, then: { required: ['provider'] } },
        { if: { properties: { provider: { const: 'aws' } } }, then: { required: ['region'] } },
      ],
    };

    const rCloud = runScriptedCase({
      schema: chained,
      steps: [
        { wait: 'Enter the value for kind:', send: '\x1b[B\r' },
        { wait: 'Enter the value for provider: (required)', send: '\r' },
        { wait: 'Enter the value for region: (required)', send: 'eu-west-1\r' },
      ],
    });
    expect(rCloud.status).toBe(0);
    expect(rCloud.result).toEqual({ kind: 'cloud', provider: 'aws', region: 'eu-west-1' });
    expect(rCloud.transcript.filter((l) => l.includes('Enter the value for provider:')).length).toBeGreaterThanOrEqual(1);
    expect(rCloud.transcript.filter((l) => l.includes('✔ Enter the value for provider:')).length).toBe(1);

    const rLocal = runScriptedCase({
      schema: chained,
      steps: [{ wait: 'Enter the value for kind:', send: '\r' }],
    });
    expect(rLocal.status).toBe(0);
    expect(rLocal.result).toEqual({ kind: 'local' });
  }, 30_000);

  test('A: cross allOf/if defers fields owned by another branch', () => {
    const cross = {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['a', 'b'] },
        a: { type: 'string' },
        b: { type: 'string' },
        c: { type: 'string' },
      },
      required: ['mode'],
      allOf: [
        { if: { properties: { mode: { const: 'a' } } }, then: { required: ['a'] } },
        { if: { properties: { a: { const: 'yes' } } }, then: { required: ['b'] } },
        { if: { properties: { b: { const: 'go' } } }, then: { required: ['c'] } },
      ],
    };
    const rStop = runScriptedCase({
      schema: cross,
      steps: [
        { wait: 'Enter the value for mode:', send: '\r' },
        { wait: 'Enter the value for a: (required)', send: 'no\r' },
      ],
    });
    expect(rStop.status).toBe(0);
    expect(rStop.result).toEqual({ mode: 'a', a: 'no' });
  }, 30_000);

  test('B: invalid pattern drops only pattern while minLength and condition const still enforce', () => {
    const sVal = {
      type: 'object',
      properties: {
        p: { type: 'string', minLength: 8, pattern: '(' },
      },
    };
    const rVal = runScriptedCase({
      schema: sVal,
      steps: [
        { wait: 'Enter the value for p:', send: 'abc\r' },
        { wait: 'p: must be at least 8 characters', send: '\x7f\x7f\x7fabcdefgh\r' },
      ],
    });
    expect(rVal.status).toBe(0);
    expect(rVal.result).toEqual({ p: 'abcdefgh' });
    expect(rVal.transcript.join('\n')).toContain('Invalid regex pattern: (');

    const sCond = {
      type: 'object',
      properties: { a: { type: 'string' }, b: { type: 'string' } },
      required: ['a'],
      if: { properties: { a: { const: '1', pattern: '(' } } },
      then: { required: ['b'] },
    };
    const rCond = runScriptedCase({
      schema: sCond,
      steps: [
        { wait: 'Enter the value for a:', send: '1\r' },
        { wait: 'Enter the value for b: (required)', send: 'hit\r' },
      ],
    });
    expect(rCond.status).toBe(0);
    expect(rCond.result).toEqual({ a: '1', b: 'hit' });

    const sNotRef = {
      type: 'object',
      properties: {
        p: { type: 'string', minLength: 8, not: { $ref: '#/$defs/missing' } },
      },
    };
    const rNotRef = runScriptedCase({
      schema: sNotRef,
      steps: [
        { wait: 'Enter the value for p:', send: 'abc\r' },
        { wait: 'p: must be at least 8 characters', send: '\x7f\x7f\x7fabcdefgh\r' },
      ],
    });
    expect(rNotRef.status).toBe(0);
    expect(rNotRef.result).toEqual({ p: 'abcdefgh' });
  }, 30_000);

  test('C: $ref inside if and not resolves against root schema', () => {
    const schema = {
      type: 'object',
      properties: {
        a: { type: 'string', not: { $ref: '#/$defs/banned' } },
        b: { type: 'string' },
      },
      required: ['a'],
      if: { properties: { a: { $ref: '#/$defs/special' } } },
      then: { required: ['b'] },
      $defs: {
        banned: { const: 'forbidden' },
        special: { const: 'vip' },
      },
    };
    const r = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for a:', send: 'forbidden\r' },
        { wait: 'a: must not match the forbidden form', send: `${'\x7f'.repeat(9)}vip\r` },
        { wait: 'Enter the value for b: (required)', send: 'perk\r' },
      ],
    });
    expect(r.status).toBe(0);
    expect(r.result).toEqual({ a: 'vip', b: 'perk' });
  }, 30_000);

  test('D: uncheckable not (unknown format, title, contentEncoding) allows answers', () => {
    const schema = {
      type: 'object',
      properties: {
        x: { type: 'string', not: { format: 'foo' } },
        y: { type: 'string', not: { title: 'ignored' } },
        z: { type: 'string', not: { contentEncoding: 'base64' } },
      },
    };
    const r = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for x:', send: 'ok\r' },
        { wait: 'Enter the value for y:', send: 'ok\r' },
        { wait: 'Enter the value for z:', send: 'ok\r' },
      ],
    });
    expect(r.status).toBe(0);
    expect(r.result).toEqual({ x: 'ok', y: 'ok', z: 'ok' });
  }, 30_000);

  test('E: if: true, if: false, if: not required, format: url in not, $anchor in components, not enum/const wording, Dec 28 2026', () => {
    // if: true
    expect(runScriptedCase({
      schema: { type: 'object', properties: { a: { type: 'string' } }, if: true, then: { required: ['a'] } },
      steps: [{ wait: 'Enter the value for a: (required)', send: 'yes\r' }],
    }).result).toEqual({ a: 'yes' });

    // if: false takes else first (requiring b), then asks deferred optional a
    expect(runScriptedCase({
      schema: { type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' } }, if: false, then: { required: ['a'] }, else: { required: ['b'] } },
      steps: [
        { wait: 'Enter the value for b: (required)', send: 'alt\r' },
        { wait: 'Enter the value for a:', send: '\r' },
      ],
    }).result).toEqual({ a: null, b: 'alt' });

    // if: { not: { required: ['a'] } } with a left empty
    expect(runScriptedCase({
      schema: { type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' } }, if: { not: { required: ['a'] } }, then: { required: ['b'] } },
      steps: [
        { wait: 'Enter the value for a:', send: '\r' },
        { wait: 'Enter the value for b: (required)', send: 'fallback\r' },
      ],
    }).result).toEqual({ a: null, b: 'fallback' });

    // format: url inside not refuses a URL
    const rNotUrl = runScriptedCase({
      schema: { type: 'object', properties: { u: { type: 'string', not: { format: 'url' } } } },
      steps: [
        { wait: 'Enter the value for u:', send: 'https://example.com\r' },
        { wait: 'u: must not match the forbidden form', send: `${'\x7f'.repeat(19)}plain\r` },
      ],
    });
    expect(rNotUrl.result).toEqual({ u: 'plain' });

    // $anchor outside usual places (components)
    expect(runScriptedCase({
      schema: {
        type: 'object',
        properties: { x: { $ref: '#custom' } },
        components: { schemas: { X: { $anchor: 'custom', type: 'string', description: 'From components' } } },
      },
      steps: [{ wait: 'From components', send: 'found\r' }],
    }).result).toEqual({ x: 'found' });

    // not with only const names the value
    const rNotConst = runScriptedCase({
      schema: { type: 'object', properties: { role: { type: 'string', not: { const: 'root' } } } },
      steps: [
        { wait: 'Enter the value for role:', send: 'root\r' },
        { wait: 'role: must not be root', send: '\x7f\x7f\x7f\x7fuser\r' },
      ],
    });
    expect(rNotConst.result).toEqual({ role: 'user' });

    // Dec 28, 2026 refused for date-time
    const rDt = runScriptedCase({
      schema: { type: 'object', properties: { dt: { type: 'string', format: 'date-time' } } },
      steps: [
        { wait: 'Enter the value for dt:', send: 'Dec 28, 2026\r' },
        { wait: 'dt: must be a date and time like 2024-01-31T10:30:00Z', send: `${'\x7f'.repeat(12)}2026-12-28 10:00\r` },
      ],
    });
    expect(rDt.result).toEqual({ dt: '2026-12-28 10:00' });
  }, 60_000);

  test('C: $ref target inside $defs with format: url or invalid pattern is sanitized', () => {
    const schema = {
      type: 'object',
      properties: {
        site: { type: 'string', not: { $ref: '#/$defs/badUrl' } },
        note: { type: 'string' },
      },
      required: ['site'],
      if: { properties: { site: { $ref: '#/$defs/checkSite' } } },
      then: { required: ['note'] },
      $defs: {
        badUrl: { format: 'url' },
        checkSite: { const: 'go', pattern: '(' },
      },
    };
    const r = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for site:', send: 'https://example.com\r' },
        { wait: 'site: must not match the forbidden form', send: `${'\x7f'.repeat(19)}go\r` },
        { wait: 'Enter the value for note: (required)', send: 'ok\r' },
      ],
    });
    expect(r.status).toBe(0);
    expect(r.result).toEqual({ site: 'go', note: 'ok' });
    expect(r.transcript.join('\n')).toContain('Invalid regex pattern: (');
  }, 30_000);

  test('non-unicode regex patterns (valid without /u) enforce at top level, in not, and in if', () => {
    const schema = {
      type: 'object',
      properties: {
        emailish: { type: 'string', pattern: '^[\\w-\\.]+$' },
        notEsc: { type: 'string', not: { pattern: '^\\_a' } },
        flag: { type: 'string', pattern: '^a\\-b$' },
        extra: { type: 'string' },
      },
      if: { properties: { flag: { pattern: '^a\\-b$' } } },
      then: { required: ['extra'] },
    };
    const r = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for emailish:', send: 'bad!\r' },
        { wait: 'must match pattern', send: '\x7f\x7f\x7f\x7fa.b-c\r' },
        { wait: 'Enter the value for notEsc:', send: '_abc\r' },
        { wait: 'notEsc: must not match the forbidden form', send: '\x7f\x7f\x7f\x7fok\r' },
        { wait: 'Enter the value for flag:', send: 'a-b\r' },
        { wait: 'Enter the value for extra: (required)', send: 'triggered\r' },
      ],
    });
    expect(r.status).toBe(0);
    expect(r.result).toEqual({ emailish: 'a.b-c', notEsc: 'ok', flag: 'a-b', extra: 'triggered' });
    expect(r.transcript.join('\n')).not.toContain('Invalid regex pattern');
  }, 30_000);

  test('recursive $ref inside condition evaluates deep structure cleanly', () => {
    const schema = {
      type: 'object',
      properties: {
        note: { type: 'string' },
      },
      if: { properties: { n: { $ref: '#/$defs/bigTree' } } },
      then: { required: ['note'] },
      $defs: {
        bigTree: {
          type: 'object',
          properties: {
            val: { type: 'integer', minimum: 10 },
            kids: { type: 'array', items: { $ref: '#/$defs/bigTree' } },
          },
          required: ['val'],
        },
      },
    };
    const rOk = runScriptedCase({
      schema,
      ref: { n: { val: 10, kids: [{ val: 12, kids: [{ val: 20 }] }] } },
      steps: [
        { wait: 'Enter the value for note: (required)', send: 'all-big\r' },
      ],
    });
    expect(rOk.status).toBe(0);
    expect(rOk.result.note).toBe('all-big');
    expect(rOk.transcript.join('\n')).not.toContain('could not resolve');

    const rDeepBad = runScriptedCase({
      schema,
      ref: { n: { val: 10, kids: [{ val: 12, kids: [{ val: 5 }] }] } },
      steps: [
        { wait: 'Enter the value for note:', send: '\r' },
      ],
    });
    expect(rDeepBad.status).toBe(0);
    expect(rDeepBad.result.note).toBeNull();
    expect(rDeepBad.transcript.join('\n')).not.toContain('Enter the value for note: (required)');
    expect(rDeepBad.transcript.join('\n')).not.toContain('could not resolve');
  }, 30_000);

  test('optional property read by its own if and listed in then.required is asked once', () => {
    const schema = {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['x', 'y'] },
        extra: { type: 'string' },
      },
      allOf: [
        {
          if: { properties: { kind: { const: 'x' } } },
          then: { required: ['kind', 'extra'] },
        },
      ],
    };
    const r = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for kind:', send: '\r' },
        { wait: 'Enter the value for extra: (required)', send: 'once\r' },
      ],
    });
    expect(r.status).toBe(0);
    expect(r.result).toEqual({ kind: 'x', extra: 'once' });
    expect(r.transcript.filter((l) => l.includes('✔ Enter the value for kind:')).length).toBe(1);
  }, 30_000);

  test('non-unicode patterns inside composite not, anyOf, and $ref behave accurately and warn when dropped', () => {
    // 1. not: { pattern: '^a\\-b', minLength: 3 } with 'xyz' -> accepted; 'a-b' -> refused
    const r1 = runScriptedCase({
      schema: { type: 'object', properties: { s: { type: 'string', not: { pattern: '^a\\-b', minLength: 3 } } } },
      steps: [
        { wait: 'Enter the value for s:', send: 'a-b\r' },
        { wait: 's: must not match the forbidden form', send: '\x7f\x7f\x7fxyz\r' },
      ],
    });
    expect(r1.status).toBe(0);
    expect(r1.result).toEqual({ s: 'xyz' });

    // 2. not: { pattern: '^a\\-', minLength: 3 } with 'a-' -> accepted (fails minLength)
    const r2 = runScriptedCase({
      schema: { type: 'object', properties: { s: { type: 'string', not: { pattern: '^a\\-', minLength: 3 } } } },
      steps: [{ wait: 'Enter the value for s:', send: 'a-\r' }],
    });
    expect(r2.status).toBe(0);
    expect(r2.result).toEqual({ s: 'a-' });

    // 3. if a: { anyOf: [{ pattern: '^a\\-b$' }, { const: 'q' }] } with 'q' -> holds (warns about non-u in branch)
    const r3 = runScriptedCase({
      schema: {
        type: 'object',
        properties: { a: { type: 'string' }, b: { type: 'string' } },
        if: { properties: { a: { anyOf: [{ pattern: '^a\\-b$' }, { const: 'q' }] } } },
        then: { required: ['b'] },
      },
      steps: [
        { wait: 'Enter the value for a:', send: 'q\r' },
        { wait: 'Enter the value for b: (required)', send: 'yes\r' },
      ],
    });
    expect(r3.status).toBe(0);
    expect(r3.result).toEqual({ a: 'q', b: 'yes' });
    expect(r3.transcript.join('\n')).toContain('not valid in Unicode mode');

    // 4. if a: { $ref: <pattern '^a\\-b$'> } warns explicitly when non-u pattern is dropped in $ref
    const r4 = runScriptedCase({
      schema: {
        type: 'object',
        properties: { a: { type: 'string' }, b: { type: 'string' } },
        if: { properties: { a: { $ref: '#/$defs/p' } } },
        then: { required: ['b'] },
        $defs: { p: { pattern: '^a\\-b$' } },
      },
      steps: [
        { wait: 'Enter the value for a:', send: 'zzz\r' },
        { wait: 'Enter the value for b: (required)', send: 'seen\r' },
      ],
    });
    expect(r4.status).toBe(0);
    expect(r4.transcript.join('\n')).toContain('not valid in Unicode mode');
  }, 30_000);
});
