import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const payload = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const modPath = process.env.OFS_MODULE || path.resolve(import.meta.dir, '../.workspace/bun/dist/default/esm/index.js');
const mod = await import(pathToFileURL(modPath).href);
const objectFromSchema = mod.default || mod;

try {
  const result = await objectFromSchema({
    schema: payload.schema,
    ...(payload.ref !== undefined ? { ref: payload.ref } : {}),
    ...(payload.format !== undefined ? { format: payload.format } : {}),
  });
  process.stdout.write(`\n__OFS_RESULT__${JSON.stringify(result)}__OFS_END__\n`);
  process.exit(0);
} catch (err) {
  console.error(err?.stack || String(err));
  process.exit(1);
}
