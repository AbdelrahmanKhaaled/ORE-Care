import { get, patch, post, put } from "./client";
import type { PaginatedResult } from "@/types/admin";
import type {
  BulkPreview,
  BulkResult,
  ChangeSource,
  CompatibilityRule,
  HistoryEvent,
  Ingredient,
  IngredientGroup,
  IngredientGroupInput,
  IngredientInput,
  IntelligenceOptions,
  IntelligenceState,
  IntelligenceSummary,
  IntelligenceTemplate,
  ProductIntelligence,
  RoutineStep,
  RoutineStepInput,
  RuleContentInput,
  RuleEffect,
  RuleImpact,
  RuleInput,
  RuleScope,
  RuleStatus,
  TaxonomyInput,
  TaxonomyKind,
  TaxonomyOption,
  TemplateInput,
} from "@/types/product-intelligence";

const BASE = "/admin/product-intelligence";

export interface LibraryQuery {
  page?: number;
  limit?: number;
  search?: string;
  isActive?: boolean;
}
export interface IngredientQuery extends LibraryQuery {
  isAllergen?: boolean;
  groupId?: string;
}
export interface RuleQuery extends LibraryQuery {
  scope?: RuleScope;
  effect?: RuleEffect;
  status?: RuleStatus;
}
export interface RelationInput {
  productId: string;
  priority: number;
  isActive: boolean;
}

/** A shared record being edited; its version stops one admin from silently overwriting another. */
type Existing = { id: string; version: number } | null;

const asParams = (query: object) => query as Record<string, unknown>;

// ---- products ----
export const getIntelligenceOptions = () => get<IntelligenceOptions>(`${BASE}/options`);
export const getProductIntelligence = (id: string) => get<ProductIntelligence>(`${BASE}/products/${id}`);
export const getIntelligenceSummaries = async (ids: string[]) =>
  (await get<{ items: IntelligenceSummary[] }>(`${BASE}/summaries`, { ids: ids.join(",") })).items;
export const getIntelligenceHistory = (id: string, page: number, limit: number) =>
  get<PaginatedResult<HistoryEvent>>(`${BASE}/products/${id}/history`, { page, limit });
export const updateProductIntelligence = (id: string, expectedVersion: number, changes: Partial<IntelligenceState>) =>
  patch<ProductIntelligence>(`${BASE}/products/${id}`, { expectedVersion, changes });
export const replaceProductRelations = (
  id: string,
  expectedVersion: number,
  relations: { similar: RelationInput[]; complementary: RelationInput[] }
) => put<ProductIntelligence>(`${BASE}/products/${id}/relations`, { expectedVersion, ...relations });
/** `note` is optional for submitting and approving and required for a revision request. */
export const transitionReview = (id: string, action: "submit" | "approve" | "request-revision", expectedVersion: number, note: string | null) =>
  post<ProductIntelligence>(`${BASE}/products/${id}/${action}`, { expectedVersion, note });

// ---- bulk ----
export const previewBulkChange = (productIds: string[], source: ChangeSource) =>
  post<BulkPreview>(`${BASE}/bulk/preview`, { productIds, source });
export const applyBulkChange = (
  items: Array<{ productId: string; expectedVersion: number }>,
  source: ChangeSource,
  confirmOverwrite: boolean
) => post<BulkResult>(`${BASE}/bulk/apply`, { items, source, confirm: true, confirmedCount: items.length, confirmOverwrite });

// ---- library ----
export const getIngredients = (query: IngredientQuery) => get<PaginatedResult<Ingredient>>(`${BASE}/ingredients`, asParams(query));
export const saveIngredient = (item: Existing, input: IngredientInput) =>
  item ? patch<Ingredient>(`${BASE}/ingredients/${item.id}`, { expectedVersion: item.version, ...input }) : post<Ingredient>(`${BASE}/ingredients`, input);

export const getIngredientGroups = (query: LibraryQuery) =>
  get<PaginatedResult<IngredientGroup>>(`${BASE}/ingredient-groups`, asParams(query));
export const saveIngredientGroup = (item: Existing, input: IngredientGroupInput) =>
  item
    ? patch<IngredientGroup>(`${BASE}/ingredient-groups/${item.id}`, { expectedVersion: item.version, ...input })
    : post<IngredientGroup>(`${BASE}/ingredient-groups`, input);

export const getRoutineSteps = async () => (await get<{ items: RoutineStep[] }>(`${BASE}/routine-steps`)).items;
export const saveRoutineStep = (item: Existing, input: RoutineStepInput) =>
  item ? patch<RoutineStep>(`${BASE}/routine-steps/${item.id}`, { expectedVersion: item.version, ...input }) : post<RoutineStep>(`${BASE}/routine-steps`, input);

export const getCompatibilityRules = (query: RuleQuery) =>
  get<PaginatedResult<CompatibilityRule>>(`${BASE}/compatibility-rules`, asParams(query));
export const createCompatibilityRule = (input: RuleInput) => post<CompatibilityRule>(`${BASE}/compatibility-rules`, input);
export const updateCompatibilityRule = (id: string, expectedVersion: number, input: RuleContentInput) =>
  patch<CompatibilityRule>(`${BASE}/compatibility-rules/${id}`, { expectedVersion, ...input });
export const setCompatibilityRuleStatus = (id: string, action: "approve" | "withdraw", expectedVersion: number) =>
  post<CompatibilityRule & RuleImpact>(`${BASE}/compatibility-rules/${id}/${action}`, { expectedVersion });

export const getTemplates = (query: LibraryQuery) => get<PaginatedResult<IntelligenceTemplate>>(`${BASE}/templates`, asParams(query));
export const createTemplate = (input: TemplateInput) => post<IntelligenceTemplate>(`${BASE}/templates`, input);
export const updateTemplate = (id: string, expectedVersion: number, input: TemplateInput) =>
  patch<IntelligenceTemplate>(`${BASE}/templates/${id}`, { expectedVersion, ...input });

export const getTaxonomy = async (kind: TaxonomyKind) => (await get<{ items: TaxonomyOption[] }>(`${BASE}/taxonomies/${kind}`)).items;
export const saveTaxonomyOption = (kind: TaxonomyKind, item: Existing, input: TaxonomyInput) =>
  item
    ? patch<TaxonomyOption>(`${BASE}/taxonomies/${kind}/${item.id}`, { expectedVersion: item.version, ...input })
    : post<TaxonomyOption>(`${BASE}/taxonomies/${kind}`, input);
