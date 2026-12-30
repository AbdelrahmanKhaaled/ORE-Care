import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    clearMocks: true,
    // Deterministic, credential-free environment for tests. No real database is contacted.
    env: {
      NODE_ENV: 'test',
      PORT: '4001',
      API_PREFIX: '/api/v1',
      CORS_ORIGINS: 'http://localhost:3000',
      DATABASE_URL: 'mysql://test:test@localhost:3306/ore_care_test',
      JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-123',
      SWAGGER_ENABLED: 'true',
      OTP_PROVIDER: 'mock',
      // Push stays disabled even when a developer's .env points at a real Firebase credential.
      SKIN_ROUTINE_ENABLED: 'true', PERSONALIZED_RECOMMENDATIONS_ENABLED: 'true',
      FIREBASE_SERVICE_ACCOUNT_PATH: '',
      // Deterministic test-only key (never a real secret).
      PAYOUT_ENCRYPTION_KEYS: 'k1:BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=',
    },
  },
});
