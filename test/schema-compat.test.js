import { describe, test, expect } from 'bun:test';
import { runScriptedCase } from './pty-runner.js';

describe('@fnet/schema compatibility and newly enforced rules', () => {
  test('format: time accepts 14:30, 14:30:00, and 14:30:00Z; refuses 25:99', () => {
    const schema = {
      type: 'object',
      properties: {
        t1: { type: 'string', format: 'time' },
        t2: { type: 'string', format: 'time' },
        t3: { type: 'string', format: 'time' },
      },
    };
    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for t1:', send: '25:99\r' },
        { wait: 't1: must be a time like 10:30:00Z', send: `${'\x7f'.repeat(5)}14:30\r` },
        { wait: 'Enter the value for t2:', send: '14:30:00\r' },
        { wait: 'Enter the value for t3:', send: '14:30:00Z\r' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ t1: '14:30', t2: '14:30:00', t3: '14:30:00Z' });
  }, 30_000);

  test('format: date-time accepts 2026-01-01 and 2026-12-28 10:00; refuses 2026-02-31', () => {
    const schema = {
      type: 'object',
      properties: {
        d1: { type: 'string', format: 'date-time' },
        d2: { type: 'string', format: 'date-time' },
      },
    };
    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for d1:', send: '2026-02-31\r' },
        { wait: 'd1: must be a date and time like 2024-01-31T10:30:00Z', send: `${'\x7f'.repeat(10)}2026-01-01\r` },
        { wait: 'Enter the value for d2:', send: '2026-12-28 10:00\r' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ d1: '2026-01-01', d2: '2026-12-28 10:00' });
  }, 30_000);

  test('format: url is checked as uri (accepts https://a.b and http://localhost:3000)', () => {
    const schema = {
      type: 'object',
      properties: {
        u1: { type: 'string', format: 'url' },
        u2: { type: 'string', format: 'url' },
      },
    };
    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for u1:', send: 'not-a-url\r' },
        { wait: 'u1: must be a full URL like https://example.com', send: `${'\x7f'.repeat(9)}https://a.b\r` },
        { wait: 'Enter the value for u2:', send: 'http://localhost:3000\r' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ u1: 'https://a.b', u2: 'http://localhost:3000' });
  }, 30_000);

  test('invalid regex pattern warns once and lets value through without throwing', () => {
    const schema = {
      type: 'object',
      properties: {
        p: { type: 'string', pattern: '(' },
      },
    };
    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for p:', send: 'anything\r' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ p: 'anything' });
    const warnings = run.transcript.filter((l) => l.includes('Invalid regex pattern: ('));
    expect(warnings.length).toBe(1);
  }, 30_000);

  test('newly refused formats (ipv4, email, uuid, hostname) and newly accepted (ipv6, multipleOf, unknown format)', () => {
    const schema = {
      type: 'object',
      properties: {
        ip: { type: 'string', format: 'ipv4' },
        em: { type: 'string', format: 'email' },
        id: { type: 'string', format: 'uuid' },
        host: { type: 'string', format: 'hostname' },
        ip6: { type: 'string', format: 'ipv6' },
        m: { type: 'number', multipleOf: 0.1 },
        cf: { type: 'string', format: 'x-custom-format' },
      },
    };
    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for ip:', send: '999.1.1.1\r' },
        { wait: 'ip: must be a valid ipv4', send: `${'\x7f'.repeat(9)}127.0.0.1\r` },
        { wait: 'Enter the value for em:', send: 'a..b@c.de\r' },
        { wait: 'em: must be a valid email', send: `${'\x7f'.repeat(9)}ada@example.com\r` },
        { wait: 'Enter the value for id:', send: 'bad\r' },
        { wait: 'id: must be a valid uuid', send: `${'\x7f'.repeat(3)}550e8400-e29b-41d4-a716-446655440000\r` },
        { wait: 'Enter the value for host:', send: 'bad_host!\r' },
        { wait: 'host: must be a valid hostname', send: `${'\x7f'.repeat(9)}example.com\r` },
        { wait: 'Enter the value for ip6:', send: '::1\r' },
        { wait: 'Enter the value for m:', send: '0.3\r' },
        { wait: 'Enter the value for cf:', send: 'anything\r' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({
      ip: '127.0.0.1',
      em: 'ada@example.com',
      id: '550e8400-e29b-41d4-a716-446655440000',
      host: 'example.com',
      ip6: '::1',
      m: 0.3,
      cf: 'anything',
    });
  }, 30_000);

  test('x-prompt.type: password does not echo invalid typed secret in error line', () => {
    const schema = {
      type: 'object',
      properties: {
        secret: {
          type: 'string',
          minLength: 8,
          'x-prompt': {
            type: 'password',
            message: 'Enter secret:',
          },
        },
      },
      required: ['secret'],
    };
    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter secret:', send: 's3cr\r' },
        { wait: 'must be at least 8 characters', send: `${'\x7f'.repeat(4)}longpass9\r` },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ secret: 'longpass9' });
    expect(run.transcript.join('\n')).not.toContain('s3cr');
    expect(run.transcript.join('\n')).toContain('secret: must be at least 8 characters');
  }, 30_000);

  test('allOf/if with minimum, pattern, not, and absent/null handling', () => {
    const schemaMin = {
      type: 'object',
      properties: {
        age: { type: 'integer' },
        license: { type: 'string' },
      },
      allOf: [
        {
          if: { properties: { age: { minimum: 18 } } },
          then: { required: ['license'] },
        },
      ],
    };
    const rHigh = runScriptedCase({
      schema: schemaMin,
      steps: [
        { wait: 'Enter the value for age:', send: '21\r' },
        { wait: 'Enter the value for license: (required)', send: 'DL-42\r' },
      ],
    });
    expect(rHigh.status).toBe(0);
    expect(rHigh.result).toEqual({ age: 21, license: 'DL-42' });

    const rLow = runScriptedCase({
      schema: schemaMin,
      steps: [
        { wait: 'Enter the value for age:', send: '16\r' },
      ],
    });
    expect(rLow.status).toBe(0);
    expect(rLow.result).toEqual({ age: 16 });

    const rEmpty = runScriptedCase({
      schema: schemaMin,
      steps: [
        { wait: 'Enter the value for age:', send: '\r' },
      ],
    });
    expect(rEmpty.status).toBe(0);
    expect(rEmpty.result).toEqual({ age: null });
  }, 30_000);

  test('allOf/if supports pattern, not, nested object, and null-admitting condition', () => {
    const schemaPatternNot = {
      type: 'object',
      properties: {
        tag: { type: 'string' },
        name: { type: 'string' },
        extra: { type: 'string' },
      },
      allOf: [
        {
          if: {
            properties: {
              tag: { pattern: '^v\\d+$' },
              name: { not: { const: 'root' } },
            },
          },
          then: { required: ['extra'] },
        },
      ],
    };
    const rMatch = runScriptedCase({
      schema: schemaPatternNot,
      steps: [
        { wait: 'Enter the value for tag:', send: 'v2\r' },
        { wait: 'Enter the value for name:', send: 'ada\r' },
        { wait: 'Enter the value for extra: (required)', send: 'ok\r' },
      ],
    });
    expect(rMatch.status).toBe(0);
    expect(rMatch.result).toEqual({ tag: 'v2', name: 'ada', extra: 'ok' });

    const rNoMatch = runScriptedCase({
      schema: schemaPatternNot,
      steps: [
        { wait: 'Enter the value for tag:', send: 'v2\r' },
        { wait: 'Enter the value for name:', send: 'root\r' },
      ],
    });
    expect(rNoMatch.status).toBe(0);
    expect(rNoMatch.result).toEqual({ tag: 'v2', name: 'root' });

    const schemaNested = {
      type: 'object',
      properties: {
        meta: {
          type: 'object',
          properties: {
            tier: { type: 'string', enum: ['free', 'pro'] },
          },
        },
        billingEmail: { type: 'string' },
      },
      allOf: [
        {
          if: {
            properties: {
              meta: {
                properties: { tier: { const: 'pro' } },
                required: ['tier'],
              },
            },
          },
          then: { required: ['billingEmail'] },
        },
      ],
    };
    const rNested = runScriptedCase({
      schema: schemaNested,
      steps: [
        { wait: 'Enter the value for meta.tier:', send: '\x1b[B\r' },
        { wait: 'Enter the value for billingEmail: (required)', send: 'bill@example.com\r' },
      ],
    });
    expect(rNested.status).toBe(0);
    expect(rNested.result).toEqual({ meta: { tier: 'pro' }, billingEmail: 'bill@example.com' });

    const schemaNullAdmit = {
      type: 'object',
      properties: {
        v: { type: ['string', 'null'] },
        note: { type: 'string' },
      },
      allOf: [
        {
          if: { properties: { v: { type: ['string', 'null'] } } },
          then: { required: ['note'] },
        },
      ],
    };
    const rNull = runScriptedCase({
      schema: schemaNullAdmit,
      steps: [
        { wait: 'Enter the value for v:', send: '\r' },
        { wait: 'Enter the value for note: (required)', send: 'handled\r' },
      ],
    });
    expect(rNull.status).toBe(0);
    expect(rNull.result).toEqual({ v: null, note: 'handled' });
  }, 30_000);
});
