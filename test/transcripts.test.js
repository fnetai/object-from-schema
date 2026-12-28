import { describe, test, expect } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { CASES } from './cases.js';
import { runScriptedCase } from './pty-runner.js';

const ROOT = path.resolve(import.meta.dir, '..');
const BASELINE = JSON.parse(fs.readFileSync(path.join(import.meta.dir, 'baseline-0.1.26.json'), 'utf8'));

function loadData(rel) {
  return Bun.YAML.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

describe('@fnet/object-from-schema scripted terminal parity', () => {
  for (const c of CASES) {
    test(c.name, () => {
      const schema = loadData(c.schemaFile);
      const ref = c.refFile ? loadData(c.refFile) : undefined;
      const run = runScriptedCase({
        schema,
        ref,
        steps: c.steps,
        modulePath: process.env.OFS_MODULE,
        allowError: !!c.allowError,
        stopOn: c.expectError || null,
      });
      if (c.expectError) {
        expect(run.status).not.toBe(0);
        expect(run.result).toBeNull();
        expect(run.transcript.join('\n')).toContain(c.expectError);
      } else {
        expect(run.status).toBe(0);
        expect(run.result).toEqual(BASELINE[c.name].result);
      }
    }, 30_000);
  }
});
