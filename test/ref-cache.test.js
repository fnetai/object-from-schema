import { describe, test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const BUILT_MOD = path.resolve(import.meta.dir, '../.workspace/bun/dist/default/esm/index.js');

describe('ref cache scoping across multiple schemas and cwds', () => {
  test('two schemas in one process sharing #/$defs/x resolve their own definitions (0.1.26 returned first twice)', () => {
    const driver = `
      import fs from 'node:fs';
      import { pathToFileURL } from 'node:url';
      const mod = await import(pathToFileURL(process.env.OFS_MODULE).href);
      const ofs = mod.default || mod;
      const s1 = {
        type: 'object',
        properties: { item: { $ref: '#/$defs/x' } },
        $defs: { x: { const: 'first' } },
      };
      const s2 = {
        type: 'object',
        properties: { item: { $ref: '#/$defs/x' } },
        $defs: { x: { const: 'second' } },
      };
      const r1 = await ofs({ schema: s1 });
      const r2 = await ofs({ schema: s2 });
      console.log(JSON.stringify({ r1, r2 }));
    `;
    const r = spawnSync(process.execPath, ['-e', driver], {
      env: { ...process.env, OFS_MODULE: process.env.OFS_MODULE || BUILT_MOD },
      encoding: 'utf8',
    });
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout.trim())).toEqual({
      r1: { item: 'first' },
      r2: { item: 'second' },
    });
  });

  test('relative file $ref resolved from two different cwds does not collide in cache', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-ref-cwd-'));
    try {
      const dirA = path.join(tmp, 'a');
      const dirB = path.join(tmp, 'b');
      fs.mkdirSync(dirA, { recursive: true });
      fs.mkdirSync(dirB, { recursive: true });
      fs.writeFileSync(path.join(dirA, 'shared.yaml'), 'const: fromA\n', 'utf8');
      fs.writeFileSync(path.join(dirB, 'shared.yaml'), 'const: fromB\n', 'utf8');

      // Verify relative file resolution directly using the built module via cwd switches
      const driver = `
        import { pathToFileURL } from 'node:url';
        const mod = await import(pathToFileURL(process.env.OFS_MODULE).href);
        const ofs = mod.default || mod;
        const schema = { type: 'object', properties: { item: { $ref: './shared.yaml' } } };
        process.chdir(${JSON.stringify(dirA)});
        const rA = await ofs({ schema });
        process.chdir(${JSON.stringify(dirB)});
        const rB = await ofs({ schema });
        console.log(JSON.stringify({ rA, rB }));
      `;
      const r = spawnSync(process.execPath, ['-e', driver], {
        env: { ...process.env, OFS_MODULE: process.env.OFS_MODULE || BUILT_MOD },
        encoding: 'utf8',
      });
      expect(r.status, r.stderr).toBe(0);
      expect(JSON.parse(r.stdout.trim())).toEqual({
        rA: { item: 'fromA' },
        rB: { item: 'fromB' },
      });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
