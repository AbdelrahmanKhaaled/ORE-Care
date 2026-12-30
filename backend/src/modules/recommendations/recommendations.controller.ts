import type { Request, RequestHandler } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { BehaviourService } from './behaviour.js';
import type { RecommendationsService } from './recommendations.service.js';
import type { ProductIdParam, RecommendationEventsInput, RecommendationsQueryInput, SectionParam, SectionQuery, SectionsQuery } from './recommendations.validation.js';
import { HOME_SECTIONS, PRODUCT_SECTIONS, type SectionsService } from './sections.service.js';

/** Answers depend on who asks and may name what they looked at, so nothing between server and app may keep them. */
const PRIVATE = 'private, no-store';

export function createRecommendationsController(recommendations: RecommendationsService, sections: SectionsService, behaviour: BehaviourService) {
  const handle = (message: string, work: (req: Request) => Promise<unknown>, status = 200): RequestHandler => async (req, res) => {
    res.set('Cache-Control', PRIVATE);
    sendSuccess(res, await work(req), message, status);
  };
  const customer = (req: Request): string => {
    if (!req.user) throw AppError.unauthorized('Authentication required');
    return req.user.id;
  };
  const viewer = (req: Request) => req.user?.id ?? null;
  const productId = (req: Request) => getValidated<ProductIdParam>(req, 'params').productId;

  return {
    getRecommendations: handle('Recommendations retrieved successfully', (req) => recommendations.getRecommendations(customer(req), getValidated<RecommendationsQueryInput>(req, 'query'))),
    getHome: handle('Sections retrieved successfully', (req) => sections.getPage(viewer(req), HOME_SECTIONS, getValidated<SectionsQuery>(req, 'query'))),
    getForProduct: handle('Sections retrieved successfully', (req) => sections.getPage(viewer(req), PRODUCT_SECTIONS, { ...getValidated<SectionsQuery>(req, 'query'), productId: productId(req) })),
    getSection: handle('Section retrieved successfully', (req) => sections.getPage(viewer(req), [getValidated<SectionParam>(req, 'params').section], getValidated<SectionQuery>(req, 'query'))),
    recordEvents: handle('Events received', (req) => behaviour.record({ userId: viewer(req), address: req.ip ?? 'unknown' }, getValidated<RecommendationEventsInput>(req, 'body').events), 202),
    setNotInterested: handle('Saved', (req) => behaviour.setNotInterested(customer(req), productId(req))),
    clearNotInterested: handle('Saved', (req) => behaviour.clearNotInterested(customer(req), productId(req))),
    clearHistory: handle('History deleted', (req) => behaviour.clearHistory(customer(req))),
  };
}
export type RecommendationsController = ReturnType<typeof createRecommendationsController>;
