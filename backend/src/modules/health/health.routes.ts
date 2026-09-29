import { Router } from 'express';

import { validateRequest } from '@/common/middlewares/validate-request.middleware.js';

import type { HealthController } from './health.controller.js';
import { healthQuerySchema } from './health.validation.js';

/**
 * @openapi
 * components:
 *   schemas:
 *     DependencyCheck:
 *       type: object
 *       required: [status, latencyMs]
 *       properties:
 *         status: { type: string, enum: [up, down] }
 *         latencyMs: { type: number, example: 3 }
 *         error: { type: string }
 *     HealthReport:
 *       type: object
 *       required: [status, service, version, environment, uptimeSeconds, timestamp]
 *       properties:
 *         status: { type: string, enum: [ok, degraded] }
 *         service: { type: string, example: ore-care-backend }
 *         version: { type: string, example: 0.1.0 }
 *         environment: { type: string, example: development }
 *         uptimeSeconds: { type: integer, example: 42 }
 *         timestamp: { type: string, format: date-time }
 *         checks:
 *           type: object
 *           properties:
 *             database: { $ref: '#/components/schemas/DependencyCheck' }
 */
export function createHealthRoutes(controller: HealthController): Router {
  const router = Router();

  /**
   * @openapi
   * /health:
   *   get:
   *     tags: [Health]
   *     summary: Liveness check
   *     description: Returns process status. Pass `checks=true` to also verify the database connection.
   *     parameters:
   *       - in: query
   *         name: checks
   *         required: false
   *         schema: { type: string, enum: ['true', 'false'], default: 'false' }
   *     responses:
   *       200:
   *         description: Service is alive
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 success: { type: boolean, example: true }
   *                 data: { $ref: '#/components/schemas/HealthReport' }
   *       422:
   *         $ref: '#/components/responses/ValidationError'
   */
  router.get('/', validateRequest({ query: healthQuerySchema }), controller.getHealth);

  /**
   * @openapi
   * /health/ready:
   *   get:
   *     tags: [Health]
   *     summary: Readiness check
   *     description: Verifies that all dependencies (MySQL) are reachable.
   *     responses:
   *       200:
   *         description: Service is ready to receive traffic
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 success: { type: boolean, example: true }
   *                 data: { $ref: '#/components/schemas/HealthReport' }
   *       503:
   *         $ref: '#/components/responses/ServiceUnavailable'
   */
  router.get('/ready', controller.getReadiness);

  return router;
}
