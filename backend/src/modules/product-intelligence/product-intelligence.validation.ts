import { z } from 'zod';

import {
  AllergenDeclaration,
  AllergenPresence,
  CompatibilityEffect,
  CompatibilityRuleStatus,
  CompatibilityScope,
  IngredientsDeclaration,
  IntelligenceReviewStatus,
  ProductCareClass,
  RestrictionStatus,
  SensitiveSkinStatus,
  UsageFrequency,
} from '../../generated/prisma/enums.js';

export const MAX_BULK_PRODUCTS = 100;

const uuid = (label: string) =>
  z
    .string({ message: `${label} is required` })
    .trim()
    .pipe(z.uuid({ message: `${label} must be a valid UUID` }));

const uuids = (label: string, max: number) =>
  z
    .array(uuid(label), { message: `${label}s must be an array` })
    .max(max, `No more than ${max} ${label.toLowerCase()}s are allowed`)
    .refine((ids) => new Set(ids).size === ids.length, `${label}s must not contain duplicates`);

const text = (label: string, max: number) =>
  z
    .string({ message: `${label} must be a string` })
    .trim()
    .min(1, `${label} cannot be empty`)
    .max(max, `${label} cannot exceed ${max} characters`);

/** Optional text: an empty string means the same as null, so clearing a field in a form works. */
const nullableText = (label: string, max: number) =>
  z
    .string({ message: `${label} must be a string` })
    .trim()
    .max(max, `${label} cannot exceed ${max} characters`)
    .transform((value) => (value === '' ? null : value))
    .nullable();

const enumOf = <T extends Record<string, string>>(e: T, label: string) =>
  z.enum(Object.values(e) as [T[keyof T], ...T[keyof T][]], { message: `${label} must be one of: ${Object.values(e).join(', ')}` });

const version = z.number({ message: 'expectedVersion is required' }).int().min(0);
const priority = z.number().int().min(0, 'Priority must be between 0 and 100').max(100, 'Priority must be between 0 and 100');

const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');
const pagination = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};
const search = text('Search', 100).optional();

const notEmpty = [
  (data: Record<string, unknown>) => Object.values(data).some((value) => value !== undefined),
  { message: 'At least one field must be provided' },
] as const;
/** For edits that also carry the version they are based on. */
const changesSomething = [
  ({ expectedVersion: _version, ...changes }: Record<string, unknown>) => notEmpty[0](changes),
  notEmpty[1],
] as const;

const uniqueBy = <T>(key: (item: T) => string) => (items: T[]) => new Set(items.map(key)).size === items.length;

// -----------------------------------------------------------------------------
// Product intelligence
// -----------------------------------------------------------------------------

const ingredientEntry = z.strictObject({ ingredientId: uuid('Ingredient ID'), isKey: z.boolean().default(false) });
const allergenEntry = z.strictObject({
  ingredientId: uuid('Ingredient ID'),
  presence: enumOf(AllergenPresence, 'Presence').default('CONTAINS'),
});

/** The editable fields. ERP fields, review fields and unknown keys are rejected because the object is strict. */
export const intelligenceFields = {
  careClass: enumOf(ProductCareClass, 'Classification'),
  routineStepId: uuid('Routine step ID').nullable(),
  useMorning: z.boolean().nullable(),
  useEvening: z.boolean().nullable(),
  usageFrequency: enumOf(UsageFrequency, 'Usage frequency').nullable(),
  maxUsesPerWeek: z.number().int().min(1, 'Must be between 1 and 7').max(7, 'Must be between 1 and 7').nullable(),
  instructionsAr: nullableText('Arabic instructions', 5000),
  instructionsEn: nullableText('English instructions', 5000),
  applicationNotesAr: nullableText('Arabic application notes', 2000),
  applicationNotesEn: nullableText('English application notes', 2000),
  ingredientsDeclaration: enumOf(IngredientsDeclaration, 'Ingredient declaration'),
  ingredientsSource: nullableText('Ingredient source', 500),
  allergenDeclaration: enumOf(AllergenDeclaration, 'Allergen declaration'),
  sensitiveSkin: enumOf(SensitiveSkinStatus, 'Sensitive skin'),
  generalCare: enumOf(SensitiveSkinStatus, 'General care'),
  restrictionStatus: enumOf(RestrictionStatus, 'Restriction status'),
  warningsAr: nullableText('Arabic warnings', 5000),
  warningsEn: nullableText('English warnings', 5000),
  routineEnabled: z.boolean(),
  recommendationEnabled: z.boolean(),
  adminPriority: priority,
  skinTypeIds: uuids('Skin type ID', 20),
  skinConcernIds: uuids('Skin concern ID', 30),
  beautyGoalIds: uuids('Beauty goal ID', 30),
  ingredients: z
    .array(ingredientEntry)
    .max(150, 'No more than 150 ingredients are allowed')
    .refine(uniqueBy((i: { ingredientId: string }) => i.ingredientId), 'The same ingredient is listed twice'),
  allergens: z
    .array(allergenEntry)
    .max(50, 'No more than 50 allergens are allowed')
    .refine(uniqueBy((i: { ingredientId: string }) => i.ingredientId), 'The same allergen is listed twice'),
};

export const intelligencePatchSchema = z.strictObject(intelligenceFields).partial();

export const updateIntelligenceSchema = z.strictObject({
  expectedVersion: version,
  changes: intelligencePatchSchema.refine(...notEmpty),
});

export const submitReviewSchema = z.strictObject({ expectedVersion: version, note: nullableText('Note', 1000).optional() });
export const approveSchema = submitReviewSchema;
export const requestRevisionSchema = z.strictObject({ expectedVersion: version, note: text('Note', 1000) });

const relationEntry = z.strictObject({
  productId: uuid('Product ID'),
  priority: priority.default(0),
  isActive: z.boolean().default(true),
});
const relationList = z
  .array(relationEntry)
  .max(50, 'No more than 50 related products are allowed')
  .refine(uniqueBy((r: { productId: string }) => r.productId), 'The same product is listed twice');

export const replaceRelationsSchema = z.strictObject({
  expectedVersion: version,
  similar: relationList,
  complementary: relationList,
});

export const productIdSchema = z.object({ id: uuid('ID') });
export const historyQuerySchema = z.object(pagination);
export const summariesQuerySchema = z.object({
  ids: z
    .string()
    .transform((value) => value.split(',').map((id) => id.trim()).filter(Boolean))
    .pipe(uuids('Product ID', 100).min(1, 'At least one product ID is required')),
});

// -----------------------------------------------------------------------------
// Bulk editing, templates and copying
// -----------------------------------------------------------------------------

const SCALAR_BULK_FIELDS = [
  'careClass', 'routineStepId', 'useMorning', 'useEvening', 'usageFrequency', 'maxUsesPerWeek', 'instructionsAr',
  'instructionsEn', 'applicationNotesAr', 'applicationNotesEn', 'ingredientsDeclaration', 'ingredientsSource',
  'allergenDeclaration', 'sensitiveSkin', 'generalCare', 'restrictionStatus', 'warningsAr', 'warningsEn', 'routineEnabled',
  'recommendationEnabled', 'adminPriority',
] as const;
const LIST_BULK_FIELDS = ['skinTypeIds', 'skinConcernIds', 'beautyGoalIds', 'ingredients', 'allergens'] as const;

/** One field-level change. Scalars take SET/CLEAR; lists take ADD/REMOVE/REPLACE/CLEAR, so nothing is replaced by accident. */
const bulkOperation = z
  .discriminatedUnion('op', [
    z.strictObject({ op: z.literal('SET'), field: z.enum(SCALAR_BULK_FIELDS), value: z.unknown() }),
    z.strictObject({ op: z.literal('CLEAR'), field: z.enum([...SCALAR_BULK_FIELDS, ...LIST_BULK_FIELDS]) }),
    z.strictObject({ op: z.enum(['ADD', 'REMOVE', 'REPLACE']), field: z.enum(LIST_BULK_FIELDS), value: z.unknown() }),
  ])
  .transform((operation, ctx) => {
    if (operation.op === 'CLEAR') return { ...operation, value: undefined };
    const parsed = intelligenceFields[operation.field].safeParse(operation.value);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({ code: 'custom', message: issue.message, path: ['value', ...issue.path] });
      }
      return z.NEVER;
    }
    if (operation.op !== 'SET' && (parsed.data as unknown[]).length === 0) {
      ctx.addIssue({ code: 'custom', message: 'Choose at least one value, or use CLEAR to empty the list', path: ['value'] });
      return z.NEVER;
    }
    if (parsed.data === null) {
      ctx.addIssue({ code: 'custom', message: 'Use CLEAR to empty a field', path: ['value'] });
      return z.NEVER;
    }
    return { ...operation, value: parsed.data as unknown };
  });

const fillMode = z.enum(['FILL_EMPTY', 'OVERWRITE']).default('FILL_EMPTY');

export const changeSourceSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('OPERATIONS'),
    operations: z
      .array(bulkOperation)
      .min(1, 'Add at least one change')
      .max(25)
      .refine(uniqueBy((o: { field: string }) => o.field), 'Each field can be changed once per request'),
  }),
  z.strictObject({ type: z.literal('TEMPLATE'), templateId: uuid('Template ID'), mode: fillMode }),
  z.strictObject({
    type: z.literal('PRODUCT'),
    productId: uuid('Product ID'),
    mode: fillMode,
    /** Ingredients, allergens, sensitive-skin status and warnings are only copied when asked for. */
    includeProductFacts: z.boolean().default(false),
  }),
]);

export const bulkPreviewSchema = z.strictObject({
  productIds: uuids('Product ID', MAX_BULK_PRODUCTS).min(1, 'Select at least one product'),
  source: changeSourceSchema,
});

export const bulkApplySchema = z
  .strictObject({
    items: z
      .array(z.strictObject({ productId: uuid('Product ID'), expectedVersion: version }))
      .min(1, 'Select at least one product')
      .max(MAX_BULK_PRODUCTS, `No more than ${MAX_BULK_PRODUCTS} products can be changed at once`)
      .refine(uniqueBy((i: { productId: string }) => i.productId), 'The same product is listed twice'),
    source: changeSourceSchema,
    confirm: z.literal(true, { message: 'Confirm the bulk change' }),
    confirmedCount: z.number().int(),
    /** Needed as well when existing values would be replaced or emptied. */
    confirmOverwrite: z.boolean().default(false),
  })
  .refine((body) => body.confirmedCount === body.items.length, {
    path: ['confirmedCount'],
    message: 'The confirmed number of products does not match the selection',
  })
  .refine((body) => body.confirmOverwrite || !overwrites(body.source), {
    path: ['confirmOverwrite'],
    message: 'Confirm that existing values will be replaced or emptied',
  });

export function overwrites(source: ChangeSource): boolean {
  if (source.type !== 'OPERATIONS') return source.mode === 'OVERWRITE';
  return source.operations.some((o) => o.op === 'REPLACE' || o.op === 'CLEAR' || o.op === 'REMOVE');
}

// -----------------------------------------------------------------------------
// Library
// -----------------------------------------------------------------------------

const code = z
  .string({ message: 'Code is required' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9_]{1,49}$/, 'Code must be 2-50 characters: letters, digits and underscores, starting with a letter');

const libraryFilters = { ...pagination, search, isActive: booleanQuery.optional() };
export const libraryListQuerySchema = z.object(libraryFilters);
export const ingredientListQuerySchema = z.object({
  ...libraryFilters,
  isAllergen: booleanQuery.optional(),
  groupId: uuid('Group ID').optional(),
});

const ingredientBody = {
  nameEn: text('English name', 191),
  nameAr: nullableText('Arabic name', 191),
  aliases: z
    .array(text('Alias', 191))
    .max(30, 'No more than 30 aliases are allowed')
    .refine(uniqueBy((a: string) => normalizeName(a)), 'The same alias is listed twice'),
  groupIds: uuids('Group ID', 20),
  isAllergen: z.boolean(),
  warningAr: nullableText('Arabic warning', 1000),
  warningEn: nullableText('English warning', 1000),
  sourceReference: nullableText('Source reference', 500),
  isActive: z.boolean(),
};
export const createIngredientSchema = z.strictObject(ingredientBody).partial().required({ nameEn: true });
export const updateIngredientSchema = z
  .strictObject(ingredientBody)
  .partial()
  .extend({ expectedVersion: version })
  .refine(...changesSomething);

const groupBody = {
  nameAr: text('Arabic name', 100),
  nameEn: text('English name', 100),
  isActive: z.boolean(),
  ingredientIds: uuids('Ingredient ID', 300),
};
export const createGroupSchema = z.strictObject({ code, ...groupBody }).partial({ isActive: true, ingredientIds: true });
export const updateGroupSchema = z
  .strictObject(groupBody)
  .partial()
  .extend({ expectedVersion: version })
  .refine(...changesSomething);

const stepBody = {
  nameAr: text('Arabic name', 100),
  nameEn: text('English name', 100),
  sortOrder: z.number().int().min(0).max(1000),
  defaultMorning: z.boolean(),
  defaultEvening: z.boolean(),
  isActive: z.boolean(),
};
export const createStepSchema = z
  .strictObject({ code, ...stepBody })
  .partial({ isActive: true, defaultMorning: true, defaultEvening: true });
export const updateStepSchema = z
  .strictObject(stepBody)
  .partial()
  .extend({ expectedVersion: version })
  .refine(...changesSomething);

const subject = z.strictObject({ type: z.enum(['INGREDIENT', 'GROUP']), id: uuid('ID') });
const ruleTexts = {
  effect: enumOf(CompatibilityEffect, 'Effect'),
  reasonEn: text('English reason', 1000),
  reasonAr: nullableText('Arabic reason', 1000),
  sourceReference: nullableText('Source reference', 500),
  isActive: z.boolean(),
};
export const createRuleSchema = z
  .strictObject({
    scope: enumOf(CompatibilityScope, 'Scope'),
    left: subject,
    right: subject.nullable().default(null),
    skinTypeId: uuid('Skin type ID').nullable().default(null),
    ...ruleTexts,
  })
  .partial({ reasonAr: true, sourceReference: true, isActive: true })
  .refine((r) => (r.scope === 'SKIN_TYPE' ? r.right === null && r.skinTypeId !== null : r.right !== null && r.skinTypeId === null), {
    path: ['scope'],
    message: 'A skin type rule needs a skin type; the other rules need a second ingredient or group',
  })
  .refine((r) => r.right === null || r.left.type !== r.right.type || r.left.id !== r.right.id, {
    path: ['right'],
    message: 'A rule needs two different sides',
  });
/** The pair and scope identify a rule, so only its content can change. */
export const updateRuleSchema = z.strictObject({ expectedVersion: version, ...ruleTexts }).partial().required({ expectedVersion: true });
export const ruleVersionSchema = z.strictObject({ expectedVersion: version });
export const ruleListQuerySchema = z.object({
  ...libraryFilters,
  scope: enumOf(CompatibilityScope, 'Scope').optional(),
  effect: enumOf(CompatibilityEffect, 'Effect').optional(),
  status: enumOf(CompatibilityRuleStatus, 'Status').optional(),
});

const templateFields = z
  .strictObject({
    careClass: intelligenceFields.careClass,
    routineStepId: intelligenceFields.routineStepId,
    useMorning: intelligenceFields.useMorning,
    useEvening: intelligenceFields.useEvening,
    usageFrequency: intelligenceFields.usageFrequency,
    maxUsesPerWeek: intelligenceFields.maxUsesPerWeek,
    instructionsAr: intelligenceFields.instructionsAr,
    instructionsEn: intelligenceFields.instructionsEn,
    applicationNotesAr: intelligenceFields.applicationNotesAr,
    applicationNotesEn: intelligenceFields.applicationNotesEn,
    adminPriority: intelligenceFields.adminPriority,
    skinTypeIds: intelligenceFields.skinTypeIds,
    skinConcernIds: intelligenceFields.skinConcernIds,
    beautyGoalIds: intelligenceFields.beautyGoalIds,
  })
  .partial()
  .refine(...notEmpty);
export const createTemplateSchema = z.strictObject({
  name: text('Name', 150),
  description: nullableText('Description', 500).optional(),
  isActive: z.boolean().optional(),
  fields: templateFields,
});
export const updateTemplateSchema = createTemplateSchema
  .partial()
  .extend({ expectedVersion: version })
  .refine(...changesSomething);

export const TAXONOMY_KINDS = ['skin-types', 'skin-concerns', 'beauty-goals'] as const;
export const taxonomyKindSchema = z.object({ kind: z.enum(TAXONOMY_KINDS) });
export const taxonomyItemSchema = taxonomyKindSchema.extend({ id: uuid('ID') });
const taxonomyBody = {
  nameEn: text('English name', 100),
  nameAr: nullableText('Arabic name', 100),
  descriptionEn: nullableText('English description', 255),
  descriptionAr: nullableText('Arabic description', 255),
  sortOrder: z.number().int().min(0).max(1000),
  isActive: z.boolean(),
};
export const createTaxonomySchema = z.strictObject({ code, ...taxonomyBody }).partial().required({ code: true, nameEn: true });
export const updateTaxonomySchema = z
  .strictObject(taxonomyBody)
  .partial()
  .extend({ expectedVersion: version })
  .refine(...changesSomething);

// -----------------------------------------------------------------------------
// Extra filters of GET /admin/products
// -----------------------------------------------------------------------------

export const MISSING_FIELDS = [
  'CLASSIFICATION', 'ROUTINE_STEP', 'USAGE_PERIOD', 'USAGE_FREQUENCY', 'INSTRUCTIONS_AR', 'INSTRUCTIONS_EN', 'INGREDIENTS',
  'ALLERGENS', 'SKIN_TYPES', 'SENSITIVE_SKIN', 'RESTRICTIONS', 'CONCERNS_OR_GOALS',
] as const;

/** What keeps a product out of routines, or out of what is chosen for one customer. A product can have several. */
export const EXCLUSION_FILTERS = [
  'PRODUCT_INACTIVE', 'NOT_CLASSIFIED', 'NOT_FACE_SKINCARE', 'ROUTINE_DISABLED', 'METADATA_INCOMPLETE', 'STEP_INACTIVE', 'NOT_APPROVED',
  /** Skin and body care without a valid approval: never chosen for a customer personally. */
  'NOT_APPROVED_SKINCARE',
  'RECOMMENDATION_DISABLED',
] as const;

export const intelligenceListFilters = {
  skinTypeId: z.uuid({ message: 'Must be a valid ID' }).optional(),
  routineStepId: z.uuid({ message: 'Must be a valid ID' }).optional(),
  withdrawnBy: z.enum(['ANY', 'ERP_IDENTITY', 'SHARED_DATA', 'PRODUCT_EDIT']).optional(),
  excludedBecause: z.enum(EXCLUSION_FILTERS).optional(),
  careClass: enumOf(ProductCareClass, 'Classification').optional(),
  completeness: z.enum(['NOT_STARTED', 'INCOMPLETE', 'COMPLETE']).optional(),
  reviewStatus: enumOf(IntelligenceReviewStatus, 'Review status').optional(),
  routineEligibility: z.enum(['ELIGIBLE', 'NOT_ELIGIBLE']).optional(),
  recommendationEligibility: z.enum(['ELIGIBLE', 'NOT_ELIGIBLE']).optional(),
  missingField: z.enum(MISSING_FIELDS).optional(),
};

/** Case, spacing and Unicode-form differences do not make a different ingredient. */
export function normalizeName(name: string): string {
  return name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export type ChangeSource = z.infer<typeof changeSourceSchema>;
export type BulkOperation = Extract<ChangeSource, { type: 'OPERATIONS' }>['operations'][number];
export type UpdateIntelligenceInput = z.infer<typeof updateIntelligenceSchema>;
export type ReviewInput = z.infer<typeof submitReviewSchema>;
export type RequestRevisionInput = z.infer<typeof requestRevisionSchema>;
export type ReplaceRelationsInput = z.infer<typeof replaceRelationsSchema>;
export type HistoryQuery = z.infer<typeof historyQuerySchema>;
export type BulkPreviewInput = z.infer<typeof bulkPreviewSchema>;
export type BulkApplyInput = z.infer<typeof bulkApplySchema>;
export type LibraryListQuery = z.infer<typeof libraryListQuerySchema>;
export type IngredientListQuery = z.infer<typeof ingredientListQuerySchema>;
export type CreateIngredientInput = z.infer<typeof createIngredientSchema>;
export type UpdateIngredientInput = z.infer<typeof updateIngredientSchema>;
export type CreateGroupInput = z.infer<typeof createGroupSchema>;
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;
export type CreateStepInput = z.infer<typeof createStepSchema>;
export type UpdateStepInput = z.infer<typeof updateStepSchema>;
export type CreateRuleInput = z.infer<typeof createRuleSchema>;
export type UpdateRuleInput = z.infer<typeof updateRuleSchema>;
export type RuleListQuery = z.infer<typeof ruleListQuerySchema>;
export type CreateTemplateInput = z.infer<typeof createTemplateSchema>;
export type UpdateTemplateInput = z.infer<typeof updateTemplateSchema>;
export type TaxonomyKind = (typeof TAXONOMY_KINDS)[number];
export type CreateTaxonomyInput = z.infer<typeof createTaxonomySchema>;
export type UpdateTaxonomyInput = z.infer<typeof updateTaxonomySchema>;
export type IntelligenceListFilters = z.infer<z.ZodObject<typeof intelligenceListFilters>>;
