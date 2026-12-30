/**
 * The answers a mobile app gets, as strict schemas: a field that is added, removed, renamed or becomes nullable fails
 * `tests/mysql/mobile-contract.qa.ts`. The models in docs/skin-intelligence/phase-06/PHASE_06_MOBILE_MODELS_AND_EXAMPLES.md
 * mirror these. Codes that may grow are plain strings here, because an app must accept codes it does not know.
 */
import { z } from 'zod';

const id = z.uuid();
const when = z.iso.datetime();
const code = z.string().regex(/^[A-Z][A-Z0-9_]*$/);
const texts = { titleEn: z.string(), titleAr: z.string(), descriptionEn: z.string().nullable(), descriptionAr: z.string().nullable() };
export const pagination = z.strictObject({ page: z.number().int(), limit: z.number().int(), total: z.number().int(), totalPages: z.number().int() });
/** A code with its text in both languages. */
export const explained = z.strictObject({ code, textEn: z.string().min(1), textAr: z.string().min(1) });
export const label = z.strictObject({ id, code, nameEn: z.string(), nameAr: z.string().nullable() });
export const message = z.strictObject({ message: z.string() });

export const features = z.strictObject({ skinRoutine: z.boolean(), personalizedRecommendations: z.boolean() });

// ---- questionnaire and profile ----

export const questionnaire = z.strictObject({
  version: z.number().int(),
  publishedAt: when.nullable(),
  notice: z.strictObject({ version: z.string(), textEn: z.string(), textAr: z.string() }),
  screens: z.array(z.strictObject({
    key: z.string(), ...texts,
    questions: z.array(z.strictObject({
      key: z.string(), ...texts, type: z.enum(['SINGLE_SELECT', 'MULTI_SELECT', 'ALLERGIES', 'OWNED_PRODUCTS', 'NUMBER', 'TIME', 'TIMEZONE']), required: z.boolean(),
      visibleWhen: z.strictObject({ question: z.string(), in: z.array(z.string()) }).nullable(),
      options: z.array(z.strictObject({
        value: z.string(), code, labelEn: z.string(), labelAr: z.string(), descriptionEn: z.string().nullable(), descriptionAr: z.string().nullable(), exclusive: z.boolean(), adultsOnly: z.boolean(),
      })),
      maxSelections: z.number().int().nullable(), min: z.number().nullable(), max: z.number().nullable(), currency: z.string().nullable(),
    })),
  })),
});
export const ingredients = z.strictObject({ items: z.array(z.strictObject({ id, nameEn: z.string(), nameAr: z.string().nullable() })) });

export const answerStatus = z.enum(['NOT_ANSWERED', 'UNKNOWN', 'NONE', 'NO_PREFERENCE', 'SELECTED']);
export const ageRange = z.enum(['UNDER_18', 'AGE_18_25', 'AGE_25_35', 'AGE_35_PLUS']);
export const carePath = z.enum(['STANDARD', 'GENERAL_CARE']);
const clock = z.string().regex(/^\d{2}:\d{2}$/).nullable();
export const details = z.strictObject({
  exists: z.boolean(), version: z.number().int(), questionnaireVersion: z.number().int().nullable(), currentQuestionnaireVersion: z.number().int(),
  provenance: z.enum(['QUESTIONNAIRE', 'EARLIER_FORM']).nullable(),
  completion: z.strictObject({ status: z.enum(['NOT_STARTED', 'INCOMPLETE', 'COMPLETE']), missing: z.array(z.string()) }),
  age: z.strictObject({ range: ageRange.nullable(), source: z.enum(['DATE_OF_BIRTH', 'ANSWER']).nullable() }),
  carePath,
  answers: z.strictObject({
    ageRange: ageRange.nullable(), skinType: z.string().nullable(), sensitivity: z.string().nullable(), concerns: z.array(z.string()).nullable(), goals: z.array(id).nullable(),
    allergies: z.strictObject({ selection: z.array(z.enum(['NONE', 'NOT_SURE', 'KNOWN', 'OTHER'])), ingredients: z.array(z.strictObject({ id, nameEn: z.string(), nameAr: z.string().nullable() })) }).nullable(),
    currentRoutine: z.string().nullable(), routineComplexity: z.string().nullable(), textures: z.array(z.string()).nullable(), fragrance: z.string().nullable(), productPreference: z.string().nullable(),
    budget: z.strictObject({ amount: z.number(), currency: z.string().nullable() }).nullable(), morningTime: clock, eveningTime: clock, timezone: z.string().nullable(),
  }).nullable(),
  statuses: z.record(z.string(), answerStatus).nullable(),
  notices: z.array(explained),
  submittedAt: when.nullable(), createdAt: when.nullable(), updatedAt: when.nullable(),
});

const productRef = z.strictObject({
  id, slug: z.string(), name: z.string(), nameAr: z.string().nullable(), nameEn: z.string().nullable(), brand: z.string().nullable(), imageUrl: z.string().nullable(), isAvailable: z.boolean(),
});
export const ownedProducts = z.strictObject({ limit: z.number().int(), items: z.array(z.strictObject({ usage: z.enum(['IN_USE', 'NOT_IN_USE']), createdAt: when, updatedAt: when, product: productRef })) });
export const ownedSuggestions = z.strictObject({ items: z.array(productRef) });

export const activity = z.enum(['ALLOWED', 'AGE_RESTRICTED', 'NOT_ALLOWED', 'NOTICE_OUTDATED']);
export const privacy = z.strictObject({
  personalization: z.strictObject({ status: z.enum(['NOT_SET', 'GRANTED', 'DECLINED']), noticeVersion: z.string().nullable(), decidedAt: when.nullable() }),
  activity, currentNoticeVersion: z.string(),
});

// ---- older profile and analysis ----

const option = z.strictObject({ id, code, name: z.string(), description: z.string().nullable(), iconUrl: z.string().nullable() });
const goal = z.strictObject({ id, code, name: z.string() });
export const olderProfile = z.strictObject({
  exists: z.boolean(), skinType: option.nullable(), concerns: z.array(option), goals: z.array(goal),
  questionnaire: z.strictObject({ ageRange: z.enum(['AGE_18_25', 'AGE_25_35', 'AGE_35_PLUS']).nullable(), productPreference: z.enum(['NATURAL', 'PREMIUM', 'SIMPLE_ROUTINE']).nullable(), submittedAt: when }).nullable(),
  createdAt: when.nullable(), updatedAt: when.nullable(),
});
export const analysis = z.strictObject({
  id, imageUrl: z.string().nullable(), status: z.string(), createdAt: when, startedAt: when.nullable(), completedAt: when.nullable(),
  result: z.strictObject({
    skinType: goal.nullable(), concerns: z.array(goal), confidenceScore: z.null(), metrics: z.array(z.never()), headlineGoal: z.string().nullable(), summary: z.string(), recommendations: z.array(z.never()),
    assessment: z.strictObject({
      method: z.string(), provenance: z.enum(['QUESTIONNAIRE', 'EARLIER_FORM']), questionnaireVersion: z.number().int().nullable(),
      completion: z.strictObject({ status: z.enum(['INCOMPLETE', 'COMPLETE']), missing: z.array(z.string()) }), carePath,
      skinType: z.strictObject({ status: answerStatus, value: label.nullable() }),
      sensitivity: z.strictObject({ status: answerStatus, value: z.string().nullable() }),
      concerns: z.strictObject({ status: answerStatus, values: z.array(label) }),
      goals: z.strictObject({ status: answerStatus, values: z.array(label) }),
      allergies: z.strictObject({ status: answerStatus, ingredients: z.array(z.strictObject({ id, nameEn: z.string(), nameAr: z.string().nullable() })), hasUnlisted: z.boolean() }),
      preferences: z.strictObject({ currentRoutine: z.string().nullable(), routineComplexity: z.string().nullable(), textures: z.array(z.string()).nullable(), fragrance: z.string().nullable(), productPreference: z.string().nullable() }),
      notices: z.array(explained),
    }),
  }).nullable(),
});

// ---- routines ----

export const routineProduct = z.strictObject({
  id, slug: z.string(), name: z.string(), nameAr: z.string().nullable(), nameEn: z.string().nullable(), brand: z.string().nullable(), imageUrl: z.string().nullable(), sizeValue: z.number().nullable(), sizeUnit: z.string().nullable(),
  price: z.number(), compareAtPrice: z.number().nullable(), currency: z.string(), availability: z.enum(['IN_STOCK', 'OUT_OF_STOCK', 'NOT_SOLD']),
});
export const frequency = z.enum(['DAILY', 'EVERY_OTHER_DAY', 'WEEKLY_LIMIT', 'AS_NEEDED']);
export const routineStep = z.strictObject({
  id, order: z.number().int(), code, nameEn: z.string(), nameAr: z.string(), isRequired: z.boolean(), status: z.string(),
  unavailable: explained.nullable(), product: routineProduct.nullable(), isOwned: z.boolean(), reasons: z.array(explained), review: z.array(explained),
  usage: z.strictObject({
    status: z.enum(['CURRENT', 'HISTORICAL', 'WITHDRAWN']), frequency: frequency.nullable(), maxUsesPerWeek: z.number().int().nullable(), instructionsEn: z.string().nullable(), instructionsAr: z.string().nullable(),
    notesEn: z.string().nullable(), notesAr: z.string().nullable(), warningsEn: z.string().nullable(), warningsAr: z.string().nullable(), cautions: z.array(explained),
  }).nullable(),
  scheduledDays: z.array(z.number().int().min(0).max(6)).nullable(), canChooseDays: z.boolean(),
});
export const routine = z.strictObject({
  id, version: z.number().int(), isActive: z.boolean(), status: z.enum(['COMPLETE', 'PARTIAL']),
  state: z.strictObject({ status: z.enum(['CURRENT', 'OUTDATED', 'NEEDS_REVIEW', 'ARCHIVED']), reasons: z.array(explained) }),
  createdAt: when, archivedAt: when.nullable(), replacedRoutineId: id.nullable(),
  basedOn: z.strictObject({ profileVersion: z.number().int().nullable(), templateVersion: z.number().int().nullable(), engine: z.string().nullable() }),
  complexity: z.enum(['BASIC', 'COMPLETE']), carePath, notices: z.array(explained),
  cost: z.strictObject({ currency: z.string(), estimated: z.number().nullable(), current: z.number().nullable(), budget: z.number().nullable(), limitedByBudget: z.boolean() }),
  schedule: z.strictObject({ morningTime: clock, eveningTime: clock, timezone: z.string().nullable(), remindersEnabled: z.boolean() }),
  periods: z.tuple([z.strictObject({ period: z.literal('MORNING'), ...texts, steps: z.array(routineStep) }), z.strictObject({ period: z.literal('NIGHT'), ...texts, steps: z.array(routineStep) })]),
});
export const generated = z.strictObject({ outcome: z.enum(['COMPLETE', 'PARTIAL', 'BLOCKED', 'NO_ELIGIBLE_PRODUCTS']), reasons: z.array(explained), routine: routine.nullable() });
export const currentRoutine = z.strictObject({ routine: routine.nullable(), readiness: z.strictObject({ canGenerate: z.boolean(), reasons: z.array(explained) }) });
export const routineList = z.strictObject({ items: z.array(z.strictObject({ id, isActive: z.boolean(), status: z.enum(['COMPLETE', 'PARTIAL']), createdAt: when, archivedAt: when.nullable(), complexity: z.enum(['BASIC', 'COMPLETE']), stepCount: z.number().int(), estimatedCost: z.number().nullable(), currency: z.string() })), pagination });
export const alternatives = z.strictObject({
  items: z.array(z.strictObject({ product: routineProduct, isOwned: z.boolean(), isSimilar: z.boolean(), reasons: z.array(explained), frequency: frequency.nullable(), appliesTo: z.array(z.strictObject({ applyTo: z.enum(['STEP', 'SAME_PRODUCT']), routineCost: z.number() })) })),
});
export const routineCart = z.strictObject({
  items: z.array(z.strictObject({ productId: id, outcome: z.enum(['ADDED', 'ALREADY_IN_CART', 'ALREADY_OWNED', 'OUT_OF_STOCK', 'UNAVAILABLE']) })),
  cart: z.looseObject({ id: z.string(), items: z.array(z.looseObject({ productId: id, quantity: z.number() })), summary: z.looseObject({ totalItems: z.number() }) }),
});

// ---- recommendations ----

const named = z.strictObject({ id, name: z.string(), nameAr: z.string().nullable(), nameEn: z.string().nullable(), slug: z.string() });
const brand = z.looseObject({ id, name: z.string(), slug: z.string() });
export const listProduct = z.strictObject({
  id, name: z.string(), nameAr: z.string().nullable(), nameEn: z.string().nullable(), slug: z.string(), sku: z.string().nullable(), barcode: z.string().nullable(), shortDescription: z.string().nullable(),
  price: z.number(), regularPrice: z.number(), salePrice: z.number().nullable(), compareAtPrice: z.number().nullable(), onSale: z.boolean(), currency: z.string(), sizeValue: z.number().nullable(), sizeUnit: z.string().nullable(),
  inStock: z.boolean(), availableQuantity: z.number().int(), ratingAvg: z.number(), ratingCount: z.number().int(), isFeatured: z.boolean(), brand: brand.nullable(), categories: z.array(named), primaryImage: z.string().nullable(),
});
export const sectionKey = z.enum(['FOR_YOU', 'COMPLETE_ROUTINE', 'ROUTINE_PRODUCTS', 'RECENTLY_VIEWED', 'BUY_AGAIN', 'POPULAR', 'SIMILAR', 'COMPLEMENTARY', 'BOUGHT_TOGETHER', 'ALSO_LIKE']);
export const sections = z.strictObject({
  personalization: z.enum(['ON', 'OFF', 'SIGN_IN', 'NOT_AVAILABLE']), activity: activity.nullable(),
  sections: z.array(z.strictObject({
    section: sectionKey, contextId: z.string().min(20), titleEn: z.string(), titleAr: z.string(), personalized: z.boolean(), basis: z.enum(['PERSONAL', 'OWN_HISTORY', 'OWN_ROUTINE', 'PRODUCT', 'SALES', 'FEATURED', 'NEWEST']), note: explained.nullable(),
    items: z.array(z.strictObject({ product: listProduct, reasons: z.array(explained), isOwned: z.boolean().optional() })).min(1),
  })),
  omitted: z.array(z.strictObject({ section: sectionKey, reason: z.enum(['SECTION_DISABLED', 'FEATURE_NOT_AVAILABLE', 'SIGN_IN_REQUIRED', 'PERSONALIZATION_OFF', 'NOT_ENOUGH_DATA']) })),
});
export const events = z.strictObject({ received: z.number().int(), stored: z.number().int() });
export const feedback = z.strictObject({ productId: id, notInterested: z.boolean() });
export const olderRecommendations = z.strictObject({
  items: z.array(z.strictObject({ product: listProduct.omit({ barcode: true, isFeatured: true }).extend({ keyIngredient: z.string().nullable() }), score: z.number(), reasons: z.array(z.string()) })),
  basedOn: z.strictObject({ skinProfile: z.boolean(), skinAnalysis: z.literal(false) }), pagination,
});

// ---- notifications and errors ----

export const reminder = z.strictObject({
  id, type: z.literal('ROUTINE'), title: z.string(), message: z.string(), data: z.looseObject({ event: z.literal('ROUTINE_REMINDER'), routineId: id, period: z.enum(['MORNING', 'NIGHT']) }), isRead: z.boolean(), readAt: when.nullable(), createdAt: when,
});
export const envelope = z.strictObject({ success: z.literal(true), message: z.string(), data: z.unknown() });
export const failure = z.strictObject({
  success: z.literal(false), message: z.string(), code, error: z.strictObject({ code, message: z.string(), details: z.unknown().optional() }), errors: z.array(z.strictObject({ location: z.enum(['body', 'query', 'params', 'headers']).optional(), path: z.string(), message: z.string() })).optional(),
});
