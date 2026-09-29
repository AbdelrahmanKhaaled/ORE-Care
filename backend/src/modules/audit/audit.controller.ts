import type { Request, Response } from 'express';

import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { AuditListQueryInput } from '../permissions/permissions.validation.js';
import type { AuditService } from './audit.service.js';

export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<AuditListQueryInput>(req, 'query');
    const result = await this.auditService.list(query);
    sendSuccess(res, result, 'Audit logs retrieved successfully', 200);
  };
}
