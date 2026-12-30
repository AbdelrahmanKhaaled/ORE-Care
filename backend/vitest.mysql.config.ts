import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

/**
 * Real-MySQL integration tests (isolated QA database ONLY). Run with:
 *   QA_DATABASE_URL=mysql://root:<pw>@127.0.0.1:3319/qa_e2e npx vitest run -c vitest.mysql.config.ts
 * Refuses to start unless the URL points at the throw-away container on 127.0.0.1:3319 (3317 belongs to another project).
 */
const url = process.env.QA_DATABASE_URL ?? '';
if (!/^mysql:\/\/[^@]+@127\.0\.0\.1:3319\/qa_[a-z0-9_]+$/.test(url)) {
  throw new Error('QA_DATABASE_URL must point at the isolated QA MySQL (127.0.0.1:3319, qa_*). Refusing to run.');
}

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    environment: 'node',
    include: ['tests/mysql/**/*.qa.ts'],
    fileParallelism: false,
    testTimeout: 60000,
    hookTimeout: 60000,
    env: {
      NODE_ENV: 'test', PORT: '4002', API_PREFIX: '/api/v1', CORS_ORIGINS: 'http://localhost:3000',
      DATABASE_URL: url, JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-123', OTP_PROVIDER: 'mock',
      SKIN_ROUTINE_ENABLED: 'true', PERSONALIZED_RECOMMENDATIONS_ENABLED: 'true',
      FIREBASE_SERVICE_ACCOUNT_PATH: '', PAYOUT_ENCRYPTION_KEYS: 'k1:BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=',
    },
  },
});
