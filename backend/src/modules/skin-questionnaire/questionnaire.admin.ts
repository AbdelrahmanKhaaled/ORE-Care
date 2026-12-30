import { Router, type Request, type RequestHandler, type Response } from 'express';

import type { PermissionGuard } from '../../common/middlewares/permission.middleware.js';
import { getValidated, validate } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { requestAudit } from '../admin/admin.utils.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { QuestionnaireService } from './questionnaire.service.js';
import { draftRevisionSchema, saveDraftSchema, versionParamSchema, type DraftRevisionInput, type SaveDraftInput, type VersionParam } from './questionnaire.validation.js';

function handle(message: string, work: (req: Request, audit: AuditActorContext) => Promise<unknown>): RequestHandler {
  return async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await work(req, requestAudit(req)), message);
  };
}

const revisionOf = (req: Request) => getValidated<DraftRevisionInput>(req, 'body').expectedRevision;

/**
 * Mounted under the admin router, which already enforces authentication and the admin roles. The questionnaire holds no
 * customer data, so reading it needs the same permission as the rest of Skin Intelligence.
 * Contracts: docs/api/skin-profile.md.
 */
export function createSkinQuestionnaireAdminRoutes(service: QuestionnaireService, permit: PermissionGuard): Router {
  const router = Router();
  const view = permit([PermissionCode.PRODUCTS_VIEW, PermissionCode.SKIN_QUESTIONNAIRE_MANAGE]);
  const manage = permit(PermissionCode.SKIN_QUESTIONNAIRE_MANAGE);

  router.get('/', view, handle('Questionnaire retrieved successfully', () => service.getAdminState()));
  router.get('/preview', view, handle('Preview retrieved successfully', () => service.preview()));
  router.get('/versions', view, handle('Versions retrieved successfully', () => service.listVersions()));
  router.get(
    '/versions/:version',
    view,
    validate({ params: versionParamSchema }),
    handle('Version retrieved successfully', (req) => service.getDefinitionVersion(getValidated<VersionParam>(req, 'params').version)),
  );
  router.put(
    '/draft',
    manage,
    validate({ body: saveDraftSchema }),
    handle('Draft saved', (req, audit) => service.saveDraft(getValidated<SaveDraftInput>(req, 'body'), audit)),
  );
  router.delete(
    '/draft',
    manage,
    validate({ body: draftRevisionSchema }),
    handle('Draft discarded', (req, audit) => service.discardDraft(revisionOf(req), audit)),
  );
  router.post(
    '/publish',
    manage,
    validate({ body: draftRevisionSchema }),
    handle('Questionnaire published', (req, audit) => service.publish(revisionOf(req), audit)),
  );
  return router;
}
