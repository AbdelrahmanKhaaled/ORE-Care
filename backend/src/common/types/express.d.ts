import type { ValidatedRequestData } from '@/common/middlewares/validate-request.middleware.js';

declare global {
  namespace Express {
    interface Request {
      /** Parsed + typed request parts populated by `validateRequest()`. */
      validated?: ValidatedRequestData;
    }
  }
}

export {};
