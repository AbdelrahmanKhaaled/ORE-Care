import { fileURLToPath } from 'node:url';

import swaggerJsdoc from 'swagger-jsdoc';

import type { AppInfo } from './app-info.js';

const modulesDir = fileURLToPath(new URL('../modules', import.meta.url)).replace(/\\/g, '/');

export function createOpenApiSpec(appInfo: AppInfo, apiPrefix: string): object {
  return swaggerJsdoc({
    definition: {
      openapi: '3.0.3',
      info: {
        title: 'ORÈ CARE API',
        version: appInfo.version,
        description: 'REST API for the ORÈ CARE beauty e-commerce platform.',
      },
      servers: [{ url: apiPrefix, description: 'Current server' }],
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        },
        schemas: {
          ApiError: {
            type: 'object',
            required: ['success', 'error'],
            properties: {
              success: { type: 'boolean', example: false },
              error: {
                type: 'object',
                required: ['code', 'message'],
                properties: {
                  code: { type: 'string', example: 'VALIDATION_ERROR' },
                  message: { type: 'string' },
                  details: {},
                },
              },
            },
          },
        },
        responses: {
          ValidationError: {
            description: 'Request validation failed',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } },
          },
          ServiceUnavailable: {
            description: 'A required dependency is unavailable',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } },
          },
        },
      },
    },
    // JSDoc @openapi blocks live next to route definitions (.ts in dev, compiled .js in dist).
    apis: [`${modulesDir}/**/*.routes.ts`, `${modulesDir}/**/*.routes.js`],
  });
}
