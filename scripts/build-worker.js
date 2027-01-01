import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';

const output = resolve(process.argv[2] ?? '.local/worker');
const origin = process.env.INVOICEGUARD_FRONTEND_ORIGIN;
if (!origin) throw new Error('Set INVOICEGUARD_FRONTEND_ORIGIN to the public frontend origin.');
const additionalOrigins = (process.env.INVOICEGUARD_ADDITIONAL_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean);
const samples = {};
for (const name of await readdir('test-invoices')) {
  const bytes = await readFile('test-invoices/' + name);
  samples[createHash('sha256').update(bytes).digest('hex')] = name;
}
await mkdir(output, { recursive: true });
await build({
  entryPoints: ['backend/worker.js'], outfile: resolve(output, 'index.js'),
  bundle: true, format: 'esm', platform: 'browser',
  plugins: [{
    name: 'hosting-config',
    setup(context) {
      context.onResolve({ filter: /hosting-config\.json$/ }, () => ({ path: 'config', namespace: 'config' }));
      context.onLoad({ filter: /.*/, namespace: 'config' }, () => ({
        contents: JSON.stringify({ origin, additionalOrigins, samples }), loader: 'json'
      }));
    }
  }]
});
