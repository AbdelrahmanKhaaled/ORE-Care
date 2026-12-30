import type { Request, RequestHandler, Response } from 'express';

import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { requestAudit } from '../admin/admin.utils.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import type { IntelligenceLibraryService } from './intelligence-library.service.js';
import type { ProductIntelligenceService } from './product-intelligence.service.js';
import type * as V from './product-intelligence.validation.js';

const idOf = (req: Request) => getValidated<{ id: string }>(req, 'params').id;
const bodyOf = <T>(req: Request) => getValidated<T>(req, 'body');
const queryOf = <T>(req: Request) => getValidated<T>(req, 'query');
const taxonomyOf = (req: Request) => getValidated<{ kind: V.TaxonomyKind; id: string }>(req, 'params');

function handle(message: string, work: (req: Request, audit: AuditActorContext) => Promise<unknown>, status = 200): RequestHandler {
  return async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await work(req, requestAudit(req)), message, status);
  };
}

export class ProductIntelligenceController {
  constructor(
    private readonly products: ProductIntelligenceService,
    private readonly library: IntelligenceLibraryService,
  ) {}

  // ---- products ----
  options = handle('Options retrieved successfully', () => this.library.getOptions());
  summaries = handle('Summaries retrieved successfully', async (req) => ({
    items: await this.products.getSummaries(queryOf<{ ids: string[] }>(req).ids),
  }));
  getProduct = handle('Product intelligence retrieved successfully', (req) => this.products.getProduct(idOf(req)));
  history = handle('History retrieved successfully', (req) => this.products.getHistory(idOf(req), queryOf<V.HistoryQuery>(req)));
  update = handle('Product intelligence saved', (req, audit) =>
    this.products.update(idOf(req), bodyOf<V.UpdateIntelligenceInput>(req), audit),
  );
  submit = handle('Submitted for review', (req, audit) => this.products.submit(idOf(req), bodyOf<V.ReviewInput>(req), audit));
  approve = handle('Product intelligence approved', (req, audit) => this.products.approve(idOf(req), bodyOf<V.ReviewInput>(req), audit));
  requestRevision = handle('Revision requested', (req, audit) =>
    this.products.requestRevision(idOf(req), bodyOf<V.RequestRevisionInput>(req), audit),
  );
  replaceRelations = handle('Related products saved', (req, audit) =>
    this.products.replaceRelations(idOf(req), bodyOf<V.ReplaceRelationsInput>(req), audit),
  );
  bulkPreview = handle('Preview created; nothing was changed', (req) => this.products.previewBulk(bodyOf<V.BulkPreviewInput>(req)));
  bulkApply = handle('Bulk change finished', (req, audit) => this.products.applyBulk(bodyOf<V.BulkApplyInput>(req), audit));

  // ---- library ----
  listIngredients = handle('Ingredients retrieved successfully', (req) => this.library.listIngredients(queryOf<V.IngredientListQuery>(req)));
  createIngredient = handle('Ingredient created', (req, audit) => this.library.createIngredient(bodyOf<V.CreateIngredientInput>(req), audit), 201);
  updateIngredient = handle('Ingredient saved', (req, audit) => this.library.updateIngredient(idOf(req), bodyOf<V.UpdateIngredientInput>(req), audit));

  listGroups = handle('Ingredient groups retrieved successfully', (req) => this.library.listGroups(queryOf<V.LibraryListQuery>(req)));
  createGroup = handle('Ingredient group created', (req, audit) => this.library.createGroup(bodyOf<V.CreateGroupInput>(req), audit), 201);
  updateGroup = handle('Ingredient group saved', (req, audit) => this.library.updateGroup(idOf(req), bodyOf<V.UpdateGroupInput>(req), audit));

  listSteps = handle('Routine steps retrieved successfully', () => this.library.listSteps());
  createStep = handle('Routine step created', (req, audit) => this.library.createStep(bodyOf<V.CreateStepInput>(req), audit), 201);
  updateStep = handle('Routine step saved', (req, audit) => this.library.updateStep(idOf(req), bodyOf<V.UpdateStepInput>(req), audit));

  listRules = handle('Compatibility rules retrieved successfully', (req) => this.library.listRules(queryOf<V.RuleListQuery>(req)));
  createRule = handle('Compatibility rule created', (req, audit) => this.library.createRule(bodyOf<V.CreateRuleInput>(req), audit), 201);
  updateRule = handle('Compatibility rule saved', (req, audit) => this.library.updateRule(idOf(req), bodyOf<V.UpdateRuleInput>(req), audit));
  approveRule = handle('Compatibility rule approved', (req, audit) =>
    this.library.approveRule(idOf(req), bodyOf<{ expectedVersion: number }>(req).expectedVersion, audit),
  );
  withdrawRule = handle('Compatibility rule withdrawn', (req, audit) =>
    this.library.withdrawRule(idOf(req), bodyOf<{ expectedVersion: number }>(req).expectedVersion, audit),
  );

  listTemplates = handle('Templates retrieved successfully', (req) => this.library.listTemplates(queryOf<V.LibraryListQuery>(req)));
  createTemplate = handle('Template created', (req, audit) => this.library.createTemplate(bodyOf<V.CreateTemplateInput>(req), audit), 201);
  updateTemplate = handle('Template saved', (req, audit) => this.library.updateTemplate(idOf(req), bodyOf<V.UpdateTemplateInput>(req), audit));

  listTaxonomy = handle('Options retrieved successfully', (req) => this.library.listTaxonomy(taxonomyOf(req).kind));
  createTaxonomy = handle('Option created', (req, audit) => this.library.createTaxonomy(taxonomyOf(req).kind, bodyOf<V.CreateTaxonomyInput>(req), audit), 201);
  updateTaxonomy = handle('Option saved', (req, audit) =>
    this.library.updateTaxonomy(taxonomyOf(req).kind, taxonomyOf(req).id, bodyOf<V.UpdateTaxonomyInput>(req), audit),
  );
}
