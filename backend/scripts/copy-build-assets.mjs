/* global URL, console */
// tsc only emits .ts files. Runtime data files that sit next to compiled modules must be copied into dist/.
// Currently: the legal policy bundles read by src/modules/legal/legal.content.ts relative to the compiled module.
import { cpSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const backend = fileURLToPath(new URL('..', import.meta.url));
const assets = [['src/modules/legal/content', 'dist/modules/legal/content']];

for (const [from, to] of assets) {
  const source = `${backend}${from}`;
  if (!existsSync(source)) throw new Error(`Missing runtime asset directory: ${from}`);
  cpSync(source, `${backend}${to}`, { recursive: true });
  console.log(`copied ${from} -> ${to}`);
}
