import type { Request, RequestHandler, Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { IDEMPOTENCY_KEY_HEADER, parseIdempotencyKey } from '../../common/utils/idempotency.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { RoutineService } from './routine.service.js';
import type { AddToCartInput, GenerateRoutineInput, ReplaceStepInput, RoutineIdParam, RoutineListQuery, RoutineStepParam, ScheduleInput, VersionInput } from './routine.validation.js';

/** Every action is for the signed-in customer; no endpoint accepts a customer id. */
const userOf = (req: Request): string => {
  if (!req.user) throw AppError.unauthorized('Authentication required');
  return req.user.id;
};
const idOf = (req: Request) => getValidated<RoutineIdParam>(req, 'params').id;

export function createRoutineController(service: RoutineService) {
  const answer =
    (message: string, work: (req: Request) => Promise<unknown>): RequestHandler =>
    async (req, res) => {
      sendSuccess(res, await work(req), message);
    };

  return {
    generate: async (req: Request, res: Response): Promise<void> => {
      const key = parseIdempotencyKey(req.get(IDEMPOTENCY_KEY_HEADER), false);
      const { result, created, replayed } = await service.generate(userOf(req), getValidated<GenerateRoutineInput>(req, 'body'), key);
      if (key) res.setHeader('Idempotency-Replayed', String(replayed));
      sendSuccess(res, result, result.routine ? 'Routine created' : 'No routine was created', created ? 201 : 200);
    },
    current: answer('Routine retrieved successfully', (req) => service.getCurrent(userOf(req))),
    list: answer('Routines retrieved successfully', (req) => service.list(userOf(req), getValidated<RoutineListQuery>(req, 'query'))),
    get: answer('Routine retrieved successfully', (req) => service.getRoutine(userOf(req), idOf(req))),
    alternatives: answer('Alternatives retrieved successfully', (req) => {
      const { id, stepId } = getValidated<RoutineStepParam>(req, 'params');
      return service.getAlternatives(userOf(req), id, stepId);
    }),
    replaceStep: answer('Product replaced', (req) => {
      const { id, stepId } = getValidated<RoutineStepParam>(req, 'params');
      return service.replaceStep(userOf(req), id, stepId, getValidated<ReplaceStepInput>(req, 'body'));
    }),
    schedule: answer('Schedule saved', (req) => service.updateSchedule(userOf(req), idOf(req), getValidated<ScheduleInput>(req, 'body'))),
    activate: answer('Routine activated', (req) => service.activate(userOf(req), idOf(req), getValidated<VersionInput>(req, 'body').expectedVersion)),
    archive: answer('Routine archived', (req) => service.archive(userOf(req), idOf(req), getValidated<VersionInput>(req, 'body').expectedVersion)),
    delete: answer('Routine deleted', (req) => service.delete(userOf(req), idOf(req))),
    addToCart: answer('Cart updated', (req) => service.addToCart(userOf(req), idOf(req), getValidated<AddToCartInput>(req, 'body'))),
  };
}
export type RoutineController = ReturnType<typeof createRoutineController>;
