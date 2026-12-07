/** Verifies the seeded mobile catalog and the public endpoints without changing data: npm run verify:mobile-catalog */
import { config } from 'dotenv';
import request from 'supertest';

import { createApp } from '../src/app.js';
import { appInfo } from '../src/config/app-info.js';
import { env } from '../src/config/env.js';
import { disconnectPrisma, prisma } from '../src/database/prisma.js';

import { checkImageUrls, verifyMobileCatalog } from './mobile-catalog.lib.js';

config({ quiet: true });

async function main(): Promise<void> {
  const app = createApp({ config: env, appInfo, prisma });
  const checks = await verifyMobileCatalog(prisma, { prefix: env.API_PREFIX, get: async (path) => { const r = await request(app).get(path); return { status: r.status, body: r.body }; } });
  for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok ? '' : `  (${c.detail ?? ''})`}`);
  const failed = checks.filter((c) => !c.ok);
  console.log(failed.length ? `\n${failed.length} check(s) FAILED` : `\nAll ${checks.length} checks passed`);
  if (failed.length) process.exitCode = 1;
  if (!process.argv.includes('--no-images')) {
    const images = await checkImageUrls(prisma);
    console.log(`\nIMAGE REACHABILITY (external hosts, reported separately): ${images.total - images.failed.length}/${images.total} reachable`);
    for (const u of images.failed) console.log(`  UNREACHABLE  ${u}`);
  }
}

main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => disconnectPrisma());
