import type { AnswerChanges, AnswerKey, IngredientOption, Question, QuestionKey, QuestionOption, Questionnaire, QuestionnaireScreen, SkinProfile } from "@/types/skin-profile";
import { isApiError } from "@/types/api-error";

export interface AllergyDraft {
  selection: string[];
  ingredients: IngredientOption[];
}

/** What the form edits. Empty values mean "not answered". */
export interface Draft {
  ageRange: string;
  skinType: string;
  sensitivity: string;
  concerns: string[];
  goals: string[];
  allergies: AllergyDraft;
  currentRoutine: string;
  routineComplexity: string;
  textures: string[];
  fragrance: string;
  productPreference: string;
  budget: string;
  morningTime: string;
  eveningTime: string;
  timezone: string;
}
export type DraftChanges = Partial<Draft>;

const EMPTY_DRAFT: Draft = {
  ageRange: "", skinType: "", sensitivity: "", concerns: [], goals: [], allergies: { selection: [], ingredients: [] }, currentRoutine: "",
  routineComplexity: "", textures: [], fragrance: "", productPreference: "", budget: "", morningTime: "", eveningTime: "", timezone: "",
};

const questionsOf = (questionnaire: Questionnaire) => questionnaire.screens.flatMap((screen) => screen.questions);

/** The saved answers as form values. Choices that are no longer offered are left out, so they cannot be sent again. */
export function savedDraft(profile: SkinProfile, questionnaire: Questionnaire): Draft {
  const { answers } = profile;
  if (!answers) return EMPTY_DRAFT;
  const values = new Map(questionsOf(questionnaire).map((q) => [q.key, new Set(q.options.map((o) => o.value))]));
  const one = (key: AnswerKey, value: string | null) => (value && values.get(key)?.has(value) ? value : "");
  const many = (key: AnswerKey, list: string[] | null) => (list ?? []).filter((value) => values.get(key)?.has(value));
  return {
    ageRange: one("ageRange", answers.ageRange),
    skinType: one("skinType", answers.skinType),
    sensitivity: one("sensitivity", answers.sensitivity),
    concerns: many("concerns", answers.concerns),
    goals: many("goals", answers.goals),
    allergies: answers.allergies ?? EMPTY_DRAFT.allergies,
    currentRoutine: one("currentRoutine", answers.currentRoutine),
    routineComplexity: one("routineComplexity", answers.routineComplexity),
    textures: many("textures", answers.textures),
    fragrance: one("fragrance", answers.fragrance),
    productPreference: one("productPreference", answers.productPreference),
    budget: answers.budget ? String(answers.budget.amount) : "",
    morningTime: answers.morningTime ?? "",
    eveningTime: answers.eveningTime ?? "",
    timezone: answers.timezone ?? "",
  };
}

export function isAnswered(draft: Draft, key: QuestionKey): boolean {
  if (key === "ownedProducts") return false;
  const value = draft[key];
  if (typeof value === "string") return value !== "";
  return Array.isArray(value) ? value.length > 0 : value.selection.length > 0;
}

const isMinor = (profile: SkinProfile, draft: Draft) => (profile.age.source === "DATE_OF_BIRTH" ? profile.age.range : draft.ageRange) === "UNDER_18";

/** Screens and questions that apply to these answers. The age is not asked when the account already has a date of birth. */
export function visibleScreens(questionnaire: Questionnaire, profile: SkinProfile, draft: Draft): QuestionnaireScreen[] {
  const shown = new Set<QuestionKey>();
  const minor = isMinor(profile, draft);
  return questionnaire.screens
    .map((screen) => ({
      ...screen,
      questions: screen.questions
        .filter((question) => {
          if (question.key === "ageRange" && profile.age.source === "DATE_OF_BIRTH") return false;
          const condition = question.visibleWhen;
          const visible = !condition || (shown.has(condition.question) && condition.in.includes(String(draft[condition.question as "currentRoutine"])));
          if (visible) shown.add(question.key);
          return visible;
        })
        .map((question) => (minor ? { ...question, options: question.options.filter((option) => !option.adultsOnly) } : question)),
    }))
    .filter((screen) => screen.questions.length > 0);
}

/** Removes the choices for adults, which are not offered to a customer under 18. */
function withoutAdultChoices(draft: Draft, questionnaire: Questionnaire): Draft {
  const adults = new Set(questionsOf(questionnaire).flatMap((q) => q.options.filter((o) => o.adultsOnly).map((o) => o.value)));
  return { ...draft, concerns: draft.concerns.filter((id) => !adults.has(id)), goals: draft.goals.filter((id) => !adults.has(id)) };
}

/** The saved answers with the unsaved changes on top. */
export function currentDraft(saved: Draft, changes: DraftChanges, profile: SkinProfile, questionnaire: Questionnaire): Draft {
  const draft = { ...saved, ...changes };
  return isMinor(profile, draft) ? withoutAdultChoices(draft, questionnaire) : draft;
}

/** Toggles one choice; a choice such as "None" or "No preference" stands alone. */
export function toggleChoice(selected: string[], option: Pick<QuestionOption, "value" | "exclusive">, options: Pick<QuestionOption, "value" | "exclusive">[]): string[] {
  if (selected.includes(option.value)) return selected.filter((value) => value !== option.value);
  if (option.exclusive) return [option.value];
  const exclusive = new Set(options.filter((o) => o.exclusive).map((o) => o.value));
  return [...selected.filter((value) => !exclusive.has(value)), option.value];
}

export type AnswerProblem = "required" | "ingredient" | "budget";
export type Problems = Partial<Record<QuestionKey, AnswerProblem | "server">>;

export function problemsOf(questions: Question[], draft: Draft): Problems {
  const problems: Problems = {};
  for (const question of questions) {
    if (question.required && !isAnswered(draft, question.key)) problems[question.key] = "required";
    else if (question.key === "allergies" && draft.allergies.selection.includes("KNOWN") && draft.allergies.ingredients.length === 0) problems.allergies = "ingredient";
    else if (question.key === "budget" && draft.budget !== "") {
      const amount = Number(draft.budget);
      if (!/^\d+(\.\d{1,2})?$/.test(draft.budget) || amount < (question.min ?? 0) || amount > (question.max ?? Infinity)) problems.budget = "budget";
    }
  }
  return problems;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (value: Draft[AnswerKey]) => (Array.isArray(value) ? [...value].sort() : value);

/** Only what the customer changed and can still see. An emptied optional answer is sent as null, which clears it. */
export function answerChanges(saved: Draft, draft: Draft, visible: QuestionnaireScreen[]): AnswerChanges {
  const changes: AnswerChanges = {};
  for (const question of visible.flatMap((screen) => screen.questions)) {
    const key = question.key;
    if (key === "ownedProducts" || same(sorted(saved[key]), sorted(draft[key]))) continue;
    const answered = isAnswered(draft, key);
    if (key === "allergies") {
      const { selection, ingredients } = draft.allergies;
      changes.allergies = { selection, ingredientIds: selection.includes("KNOWN") ? ingredients.map((i) => i.id) : [] };
    } else if (!answered) changes[key] = null;
    else changes[key] = key === "budget" ? Number(draft.budget) : draft[key];
  }
  return changes;
}

// -----------------------------------------------------------------------------
// Progress in this browser tab
// -----------------------------------------------------------------------------

/**
 * Unsaved answers survive a reload in the same tab only, are kept per customer and questionnaire version, and are removed
 * when they are saved or discarded and on sign-out. Guests have no saved progress.
 */
const PROGRESS_PREFIX = "ore-skin-progress:";
export interface Progress {
  changes: DraftChanges;
  screen: string;
}
export const progressKey = (userId: string, questionnaireVersion: number) => `${PROGRESS_PREFIX}${userId}:${questionnaireVersion}`;

export function readProgress(key: string): Progress | null {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(key) ?? "null") as Progress | null;
    if (!stored || typeof stored.screen !== "string" || typeof stored.changes !== "object" || stored.changes === null) return null;
    const known = Object.entries(stored.changes).filter(([field, value]) => {
      const empty = EMPTY_DRAFT[field as AnswerKey];
      if (field === "allergies") return Array.isArray((value as AllergyDraft)?.selection) && Array.isArray((value as AllergyDraft).ingredients);
      return empty !== undefined && typeof value === typeof empty && Array.isArray(value) === Array.isArray(empty);
    });
    return { screen: stored.screen, changes: Object.fromEntries(known) };
  } catch {
    return null;
  }
}

export function writeProgress(key: string, progress: Progress | null) {
  try {
    if (progress) window.sessionStorage.setItem(key, JSON.stringify(progress));
    else window.sessionStorage.removeItem(key);
  } catch {
    // Without storage the form still works; it only starts over after a reload.
  }
}

export function clearSkinProgress() {
  try {
    for (const key of Object.keys(window.sessionStorage)) if (key.startsWith(PROGRESS_PREFIX)) window.sessionStorage.removeItem(key);
  } catch {
    // Nothing was stored.
  }
}

// -----------------------------------------------------------------------------
// Rejected saves
// -----------------------------------------------------------------------------

export interface SaveProblem {
  message: "offline" | "stale" | "notice" | "unavailable" | "review" | "failed";
  /** What has to be loaded again before another try. */
  reload: "profile" | "questionnaire" | null;
  questions: Problems;
}

export function saveProblem(error: unknown): SaveProblem {
  const problem = (message: SaveProblem["message"], reload: SaveProblem["reload"] = null, questions: Problems = {}): SaveProblem => ({ message, reload, questions });
  if (!isApiError(error)) return problem("failed");
  if (error.status === 0) return problem("offline");
  if (error.status === 409) {
    const reason = (error.details as { reason?: string } | undefined)?.reason;
    return reason === "NOTICE_CHANGED" ? problem("notice", "questionnaire") : problem("stale", "profile");
  }
  if (error.status === 400 || error.status === 404) return problem("unavailable", "questionnaire");
  if (error.status === 422) {
    const keys = error.errors.map((issue) => /answers\.(\w+)/.exec(issue.path)?.[1]).filter((key): key is AnswerKey => key !== undefined && key in EMPTY_DRAFT);
    return problem("review", null, Object.fromEntries(keys.map((key) => [key, "server"])));
  }
  return problem("failed");
}
