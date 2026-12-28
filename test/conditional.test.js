import { describe, test, expect } from 'bun:test';
import { runScriptedCase } from './pty-runner.js';

describe('allOf/if three-group property partitioning', () => {
  const schemaA = {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['a', 'b'] },
      extra: { type: 'string' },
    },
    allOf: [
      {
        if: { properties: { kind: { const: 'a' } } },
        then: { required: ['extra'] },
      },
    ],
  };

  test('group 1: optional property read by if is asked; branch holds and asks extra', () => {
    const run = runScriptedCase({
      schema: schemaA,
      steps: [
        { wait: 'Enter the value for kind:', send: '\r' },
        { wait: 'Enter the value for extra: (required)', send: 'yes\r' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ kind: 'a', extra: 'yes' });
  });

  test('group 1: optional property read by if answered with non-matching value skips extra', () => {
    const run = runScriptedCase({
      schema: schemaA,
      steps: [
        { wait: 'Enter the value for kind:', send: '\x1b[B\r' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ kind: 'b' });
  });

  test('group 3: ordinary properties (userType and note) not named by if/then/else are asked', () => {
    const schemaB = {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['a', 'b'] },
        userType: { type: 'string' },
        note: { type: 'string' },
        extra: { type: 'string' },
      },
      allOf: [
        {
          if: { properties: { kind: { const: 'a' } } },
          then: { required: ['extra'] },
        },
      ],
    };
    const run = runScriptedCase({
      schema: schemaB,
      steps: [
        { wait: 'Enter the value for kind:', send: '\x1b[B\r' },
        { wait: 'Enter the value for userType:', send: 'admin\r' },
        { wait: 'Enter the value for note:', send: 'hi\r' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ kind: 'b', userType: 'admin', note: 'hi' });
  });

  test('group 2 property also required by schema is asked in first walk', () => {
    const schema = {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['a', 'b'] },
        extra: { type: 'string' },
      },
      required: ['extra'],
      allOf: [
        {
          if: { properties: { kind: { const: 'a' } } },
          then: { required: ['extra'] },
        },
      ],
    };
    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for kind:', send: '\x1b[B\r' },
        { wait: 'Enter the value for extra: (required)', send: 'always\r' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ kind: 'b', extra: 'always' });
  });

  test('two ifs in one allOf and else branch', () => {
    const schema = {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['fast', 'slow'] },
        region: { type: 'string', enum: ['us', 'eu'] },
        fastOpt: { type: 'string' },
        slowOpt: { type: 'string' },
        euTax: { type: 'string' },
      },
      allOf: [
        {
          if: { properties: { mode: { const: 'fast' } } },
          then: { required: ['fastOpt'] },
          else: { required: ['slowOpt'] },
        },
        {
          if: { properties: { region: { const: 'eu' } } },
          then: { required: ['euTax'] },
        },
      ],
    };
    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for mode:', send: '\x1b[B\r' },
        { wait: 'Enter the value for region:', send: '\x1b[B\r' },
        { wait: 'Enter the value for slowOpt: (required)', send: 'careful\r' },
        { wait: 'Enter the value for euTax: (required)', send: 'VAT\r' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ mode: 'slow', region: 'eu', slowOpt: 'careful', euTax: 'VAT' });
  });

  test('group 1 optional string read by if left empty does not trigger branch', () => {
    const schema = {
      type: 'object',
      properties: {
        kind: { type: 'string' },
        extra: { type: 'string' },
      },
      allOf: [
        {
          if: { properties: { kind: { const: 'a' } } },
          then: { required: ['extra'] },
        },
      ],
    };
    const run = runScriptedCase({
      schema,
      steps: [
        { wait: 'Enter the value for kind:', send: '\r' },
      ],
    });
    expect(run.status).toBe(0);
    expect(run.result).toEqual({ kind: null });
  });
});
