import { describe, expect, it } from 'vitest';
import { parseEnv } from '@/config/env.js';

describe('Environment Configuration Validation (Zod)', () => {
  const validBaseEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'development',
    PORT: '4000',
    API_PREFIX: '/api/v1',
    CORS_ORIGINS: 'http://localhost:3000,http://localhost:3100',
    DATABASE_URL: 'mysql://root:secret@localhost:3306/ore_care_test',
    JWT_ACCESS_SECRET: 'super_secret_access_token_key_1234567890',
    JWT_ACCESS_EXPIRES_IN: '15m',
    JWT_REFRESH_SECRET: 'super_secret_refresh_token_key_1234567890',
    JWT_REFRESH_EXPIRES_IN: '30d',
    SWAGGER_ENABLED: 'true',
    AI_PROVIDER: 'mock',
    OTP_PROVIDER: 'mock',
    MOCK_OTP_CODE: '123456',
  };

  it('successfully parses and normalizes valid environment variables', () => {
    const config = parseEnv(validBaseEnv);

    expect(config.NODE_ENV).toBe('development');
    expect(config.PORT).toBe(4000);
    expect(config.CORS_ORIGINS).toEqual(['http://localhost:3000', 'http://localhost:3100']);
    expect(config.SWAGGER_ENABLED).toBe(true);
    expect(config.DATABASE_URL).toBe('mysql://root:secret@localhost:3306/ore_care_test');
  });

  it('fails fast when DATABASE_URL is missing', () => {
    const invalidEnv = { ...validBaseEnv };
    delete invalidEnv.DATABASE_URL;

    expect(() => parseEnv(invalidEnv)).toThrow('Invalid environment configuration');
  });

  it('fails fast when DATABASE_URL does not start with mysql://', () => {
    const invalidEnv = { ...validBaseEnv, DATABASE_URL: 'postgres://root@localhost/db' };

    expect(() => parseEnv(invalidEnv)).toThrow('DATABASE_URL must be a mysql:// URL');
  });

  it('fails fast when JWT_ACCESS_SECRET is shorter than 32 characters', () => {
    const invalidEnv = { ...validBaseEnv, JWT_ACCESS_SECRET: 'short_key' };

    expect(() => parseEnv(invalidEnv)).toThrow('JWT_ACCESS_SECRET must be at least 32 characters');
  });

  it('fails fast when PORT is outside valid TCP port range', () => {
    const invalidEnv = { ...validBaseEnv, PORT: '70000' };

    expect(() => parseEnv(invalidEnv)).toThrow('Invalid environment configuration');
  });

  it('fails when OTP_PROVIDER is mock in production environment', () => {
    const invalidEnv = {
      ...validBaseEnv,
      NODE_ENV: 'production',
      OTP_PROVIDER: 'mock',
    };

    expect(() => parseEnv(invalidEnv)).toThrow('The mock OTP provider is development-only');
  });
});
