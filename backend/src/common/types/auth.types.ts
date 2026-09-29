import type { Request } from 'express';
import type { UserRole, UserStatus } from '../../generated/prisma/enums.js';

export interface AuthenticatedUser {
  id: string;
  role: UserRole;
  phoneE164?: string;
  email?: string | null;
  status?: UserStatus;
  fullName?: string;
}

export interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}
