import { Router, type RequestHandler } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { Env } from '../../config/env.js';

/**
 * Customer features that need the owner's explicit release. They are off unless the environment says otherwise, so a
 * deployment alone never releases them. The dashboard can prepare and try them while they are off.
 */
export interface FeatureFlags {
  skinRoutine: boolean;
  /** Suggestions from a customer's own profile and behaviour, and recording that behaviour. */
  personalizedRecommendations: boolean;
}

export const featuresFromEnv = (env: Pick<Env, 'SKIN_ROUTINE_ENABLED' | 'PERSONALIZED_RECOMMENDATIONS_ENABLED'>): FeatureFlags => ({
  skinRoutine: env.SKIN_ROUTINE_ENABLED,
  personalizedRecommendations: env.PERSONALIZED_RECOMMENDATIONS_ENABLED,
});

const notAvailable = () => AppError.forbidden('This feature is not available yet.', { reason: 'FEATURE_NOT_AVAILABLE' });

/** Mount after authentication, so a missing sign-in is still answered with 401. */
export const requireFeature =
  (isEnabled: boolean): RequestHandler =>
  (_req, _res, next) =>
    next(isEnabled ? undefined : notAvailable());

/**
 * @openapi
 * /features:
 *   get:
 *     summary: Which optional customer features are released
 *     description: Apps show an entry point only when its value is true. The API refuses calls to a feature that is off with 403 FEATURE_NOT_AVAILABLE.
 *     tags: [Features]
 *     responses:
 *       200: { description: "{ skinRoutine, personalizedRecommendations }" }
 */
export function createFeatureRoutes(features: FeatureFlags): Router {
  const router = Router();
  router.get('/', (_req, res) => sendSuccess(res, features, 'Features retrieved successfully'));
  return router;
}
