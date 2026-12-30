import { canonicalLabels } from '../../common/utils/skin-taxonomy.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AgeRange } from '../../generated/prisma/enums.js';
import type { QuestionKey } from '../skin-questionnaire/questionnaire.catalogue.js';

/**
 * The customer's answers, stored as one snapshot row (`SkinQuestionnaireResponse`). Snapshots are never edited: a change
 * creates a new one, so an earlier assessment keeps the answers it was made from. This file is the only place that
 * knows how a snapshot is read and copied, so a new answer cannot be lost by one of the flows that create snapshots.
 */

const labelSelect = { id: true, code: true, name: true } as const;
const bilingualSelect = { ...labelSelect, nameAr: true, nameEn: true } as const;

/** Plain answer columns, copied one to one between snapshots. */
const answerColumns = {
  skinTypeId: true,
  skinTypeUnknown: true,
  ageRange: true,
  productPreference: true,
  sensitivity: true,
  noSpecificConcerns: true,
  allergyStatus: true,
  hasUnlistedAllergy: true,
  currentRoutine: true,
  routineComplexity: true,
  texturePreferences: true,
  fragrancePreference: true,
  routineBudget: true,
  budgetCurrency: true,
  morningTime: true,
  eveningTime: true,
  timezone: true,
  questionnaireVersion: true,
  noticeVersion: true,
} as const satisfies Prisma.SkinQuestionnaireResponseSelect;

export const answersSelect = {
  ...answerColumns,
  skinType: { select: bilingualSelect },
  concerns: {
    select: { skinConcern: { select: { ...bilingualSelect, sortOrder: true, canonical: { select: bilingualSelect } } } },
  },
  goals: { select: { beautyGoal: { select: { ...bilingualSelect, sortOrder: true } } } },
  allergies: { select: { ingredient: { select: { id: true, nameEn: true, nameAr: true, isActive: true } } } },
} as const satisfies Prisma.SkinQuestionnaireResponseSelect;

export type AnswersRecord = Prisma.SkinQuestionnaireResponseGetPayload<{ select: typeof answersSelect }>;

type AnswerColumns = Pick<AnswersRecord, keyof typeof answerColumns>;

/** Everything a new snapshot needs. */
export interface AnswersSnapshot extends Omit<AnswerColumns, 'texturePreferences' | 'routineBudget'> {
  texturePreferences: string[] | null;
  routineBudget: string | null;
  concernIds: string[];
  beautyGoalIds: string[];
  allergyIngredientIds: string[];
}

export const EMPTY_ANSWERS: AnswersSnapshot = {
  skinTypeId: null,
  skinTypeUnknown: false,
  ageRange: null,
  productPreference: null,
  sensitivity: null,
  noSpecificConcerns: false,
  allergyStatus: null,
  hasUnlistedAllergy: false,
  currentRoutine: null,
  routineComplexity: null,
  texturePreferences: null,
  fragrancePreference: null,
  routineBudget: null,
  budgetCurrency: null,
  morningTime: null,
  eveningTime: null,
  timezone: null,
  questionnaireVersion: null,
  noticeVersion: null,
  concernIds: [],
  beautyGoalIds: [],
  allergyIngredientIds: [],
};

export function toSnapshot(record: AnswersRecord): AnswersSnapshot {
  const columns = Object.fromEntries(Object.keys(answerColumns).map((key) => [key, record[key as keyof AnswerColumns]])) as AnswerColumns;
  return {
    ...columns,
    texturePreferences: Array.isArray(record.texturePreferences) ? (record.texturePreferences as string[]) : null,
    routineBudget: record.routineBudget?.toString() ?? null,
    concernIds: record.concerns.map((c) => c.skinConcern.id),
    beautyGoalIds: record.goals.map((g) => g.beautyGoal.id),
    allergyIngredientIds: record.allergies.map((a) => a.ingredient.id),
  };
}

export function snapshotCreateData(id: string, userId: string, snapshot: AnswersSnapshot): Prisma.SkinQuestionnaireResponseUncheckedCreateInput {
  const { concernIds, beautyGoalIds, allergyIngredientIds, texturePreferences, ...columns } = snapshot;
  return {
    id,
    userId,
    ...columns,
    ...(texturePreferences !== null && { texturePreferences }),
    concerns: { createMany: { data: concernIds.map((skinConcernId) => ({ skinConcernId })) } },
    goals: { createMany: { data: beautyGoalIds.map((beautyGoalId) => ({ beautyGoalId })) } },
    allergies: { createMany: { data: allergyIngredientIds.map((ingredientId) => ({ ingredientId })) } },
  };
}

/** Clears what the older profile form never collected, for snapshots kept because an assessment uses them. */
export const SCRUB_QUESTIONNAIRE_ANSWERS = {
  sensitivity: null,
  allergyStatus: null,
  hasUnlistedAllergy: false,
  currentRoutine: null,
  routineComplexity: null,
  fragrancePreference: null,
  routineBudget: null,
  budgetCurrency: null,
  morningTime: null,
  eveningTime: null,
  timezone: null,
} as const satisfies Prisma.SkinQuestionnaireResponseUncheckedUpdateManyInput;

// -----------------------------------------------------------------------------
// Reading answers
// -----------------------------------------------------------------------------

/**
 * NOT_ANSWERED: never asked, or skipped. UNKNOWN: the customer said they are not sure. NO_PREFERENCE / NONE: an explicit
 * answer. These are never merged: "not answered" about allergies must not be read as "no allergies".
 */
export type AnswerStatus = 'NOT_ANSWERED' | 'UNKNOWN' | 'NONE' | 'NO_PREFERENCE' | 'SELECTED';

export interface BilingualLabel {
  id: string;
  code: string;
  name: string;
  nameEn: string | null;
  nameAr: string | null;
}

type Sortable = BilingualLabel & { sortOrder: number };
const byOrder = (a: Sortable, b: Sortable) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
export const toLabel = ({ id, code, name, nameEn, nameAr }: BilingualLabel): BilingualLabel => ({ id, code, name, nameEn, nameAr });

/** Declared concerns with merged ones shown as their canonical option. */
export const declaredConcerns = (record: Pick<AnswersRecord, 'concerns'>): BilingualLabel[] =>
  canonicalLabels(record.concerns.map((c) => c.skinConcern).sort(byOrder)).map(toLabel);

export const declaredGoals = (record: Pick<AnswersRecord, 'goals'>): BilingualLabel[] =>
  record.goals.map((g) => g.beautyGoal).sort(byOrder).map(toLabel);

export type AnswerStatuses = Record<Exclude<QuestionKey, 'ownedProducts'>, AnswerStatus>;

export function answerStatuses(record: AnswersRecord, ageRange: AgeRange | null = record.ageRange): AnswerStatuses {
  const given = (value: unknown): AnswerStatus =>
    value === null || value === undefined ? 'NOT_ANSWERED' : value === 'NO_PREFERENCE' ? 'NO_PREFERENCE' : 'SELECTED';
  const textures = toSnapshot(record).texturePreferences;
  return {
    ageRange: given(ageRange),
    skinType: record.skinTypeId ? 'SELECTED' : record.skinTypeUnknown ? 'UNKNOWN' : 'NOT_ANSWERED',
    sensitivity: record.sensitivity === 'NOT_SURE' ? 'UNKNOWN' : given(record.sensitivity),
    concerns: record.concerns.length > 0 ? 'SELECTED' : record.noSpecificConcerns ? 'NONE' : 'NOT_ANSWERED',
    goals: record.goals.length > 0 ? 'SELECTED' : 'NOT_ANSWERED',
    allergies:
      record.allergyStatus === null
        ? 'NOT_ANSWERED'
        : ({ NONE: 'NONE', NOT_SURE: 'UNKNOWN', DECLARED: 'SELECTED' } as const)[record.allergyStatus],
    currentRoutine: record.currentRoutine === 'NONE' ? 'NONE' : given(record.currentRoutine),
    routineComplexity: given(record.routineComplexity),
    textures: given(textures?.includes('NO_PREFERENCE') ? 'NO_PREFERENCE' : textures),
    fragrance: given(record.fragrancePreference),
    productPreference: given(record.productPreference),
    budget: given(record.routineBudget),
    morningTime: given(record.morningTime),
    eveningTime: given(record.eveningTime),
    timezone: given(record.timezone),
  };
}

/** The questions suggestions depend on; the profile is complete when all of them have an answer ("not sure" counts). */
export const REQUIRED_ANSWERS = ['ageRange', 'skinType', 'sensitivity', 'concerns', 'allergies'] as const satisfies ReadonlyArray<keyof AnswerStatuses>;

export const missingAnswers = (statuses: AnswerStatuses) => REQUIRED_ANSWERS.filter((key) => statuses[key] === 'NOT_ANSWERED');

// -----------------------------------------------------------------------------
// Age and care path
// -----------------------------------------------------------------------------

/** Age band from the account's date of birth. Null for a missing or impossible date. */
export function ageRangeFromBirthDate(birthDate: Date | null | undefined, now: Date = new Date()): AgeRange | null {
  if (!birthDate) return null;
  let age = now.getUTCFullYear() - birthDate.getUTCFullYear();
  const beforeBirthday =
    now.getUTCMonth() < birthDate.getUTCMonth() ||
    (now.getUTCMonth() === birthDate.getUTCMonth() && now.getUTCDate() < birthDate.getUTCDate());
  if (beforeBirthday) age -= 1;
  if (age < 0 || age > 120) return null;
  if (age < 18) return AgeRange.UNDER_18;
  if (age < 25) return AgeRange.AGE_18_25;
  return age < 35 ? AgeRange.AGE_25_35 : AgeRange.AGE_35_PLUS;
}

/**
 * GENERAL_CARE means gentle basics only (no advanced actives). It applies to customers under 18 and, to stay on the
 * safe side, whenever the age is not known. The age policy still needs the owner's approval.
 */
export type CarePath = 'STANDARD' | 'GENERAL_CARE';
export const carePathFor = (ageRange: AgeRange | null): CarePath =>
  ageRange === null || ageRange === AgeRange.UNDER_18 ? 'GENERAL_CARE' : 'STANDARD';

// -----------------------------------------------------------------------------
// Older clients
// -----------------------------------------------------------------------------

/** Answers that exist only in the questionnaire are reported to older clients as null: they do not know the values. */
export const legacyAgeRange = (value: AgeRange | null) => (value === AgeRange.UNDER_18 ? null : value);
export const legacyProductPreference = (value: AnswersRecord['productPreference']) => (value === 'NO_PREFERENCE' ? null : value);

// -----------------------------------------------------------------------------
// Notices
// -----------------------------------------------------------------------------

export interface CareNotice {
  code: string;
  textEn: string;
  textAr: string;
}

const NOTICES = {
  NOT_MEDICAL: ['This is based only on your answers. It is not a medical diagnosis.', 'يعتمد هذا على إجاباتك فقط، وليس تشخيصًا طبيًا.'],
  GENERAL_CARE: [
    'We will keep to gentle, general care. If your skin worries you, talk to a parent, a pharmacist or a doctor.',
    'سنكتفي بالعناية العامة اللطيفة. إذا كان هناك ما يقلقك بشأن بشرتك، تحدّث مع أحد والديك أو صيدلي أو طبيب.',
  ],
  AGE_UNKNOWN: ['We do not know your age range, so we keep to gentle, general care.', 'لا نعرف فئتك العمرية، لذلك نكتفي بالعناية العامة اللطيفة.'],
  SKIN_TYPE_UNKNOWN: ['You are not sure of your skin type. That is fine; we do not guess it.', 'لست متأكدًا من نوع بشرتك، ولا بأس بذلك، فنحن لا نخمّنه.'],
  HIGH_SENSITIVITY: ['Your skin reacts easily. Try a new product on a small area first.', 'بشرتك تتأثر بسهولة. جرّب أي منتج جديد على مساحة صغيرة أولًا.'],
  ALLERGY_UNLISTED: [
    'We cannot check products for an allergy that is not in our list. Always read the ingredients on the pack.',
    'لا يمكننا فحص المنتجات لحساسية غير موجودة في قائمتنا. اقرأ المكوّنات على العبوة دائمًا.',
  ],
  ALLERGY_DECLARED: [
    'Always check the ingredients on the pack for what you are allergic to; our product information may be incomplete.',
    'تحقّق دائمًا من المكوّنات على العبوة بحثًا عمّا لديك حساسية منه، فقد تكون معلومات المنتجات لدينا غير مكتملة.',
  ],
  ALLERGY_UNKNOWN: ['We do not know whether you have allergies. Read the ingredients on the pack before you use a product.', 'لا نعرف إن كانت لديك حساسية. اقرأ المكوّنات على العبوة قبل استخدام أي منتج.'],
} as const satisfies Record<string, readonly [string, string]>;

export function careNotices(statuses: AnswerStatuses, record: AnswersRecord, ageRange: AgeRange | null): CareNotice[] {
  const codes: Array<keyof typeof NOTICES> = ['NOT_MEDICAL'];
  if (ageRange === AgeRange.UNDER_18) codes.push('GENERAL_CARE');
  if (ageRange === null) codes.push('AGE_UNKNOWN');
  if (statuses.skinType === 'UNKNOWN') codes.push('SKIN_TYPE_UNKNOWN');
  if (record.sensitivity === 'HIGH') codes.push('HIGH_SENSITIVITY');
  if (statuses.allergies === 'SELECTED') codes.push(record.hasUnlistedAllergy ? 'ALLERGY_UNLISTED' : 'ALLERGY_DECLARED');
  if (statuses.allergies === 'UNKNOWN' || statuses.allergies === 'NOT_ANSWERED') codes.push('ALLERGY_UNKNOWN');
  return codes.map((code) => ({ code, textEn: NOTICES[code][0], textAr: NOTICES[code][1] }));
}
