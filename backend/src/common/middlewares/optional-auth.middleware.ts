import type { RequestHandler } from 'express';

/**
 * Guest or customer: without an Authorization header the request continues as a guest. A header that is present must be
 * valid, so an expired session is answered with 401 and renewed instead of silently turning into a guest.
 */
export const optionalAuth =
  (authenticate: RequestHandler): RequestHandler =>
  (req, res, next) =>
    req.headers.authorization ? authenticate(req, res, next) : next();
