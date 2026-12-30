import type { Question, Questionnaire, QuestionOption, SavedAnswers, SkinProfile } from "@/types/skin-profile";

const option = (value: string, labelEn: string, labelAr: string, extra: Partial<QuestionOption> = {}): QuestionOption => ({
  value, code: value, labelEn, labelAr, descriptionEn: null, descriptionAr: null, exclusive: false, adultsOnly: false, ...extra,
});
const question = (key: Question["key"], type: Question["type"], titleEn: string, titleAr: string, extra: Partial<Question> = {}): Question => ({
  key, type, titleEn, titleAr, descriptionEn: null, descriptionAr: null, required: false, visibleWhen: null, options: [], maxSelections: null, min: null, max: null, currency: null, ...extra,
});
const screen = (key: string, titleEn: string, titleAr: string, questions: Question[]) => ({ key, titleEn, titleAr, descriptionEn: null, descriptionAr: null, questions });

/** Shaped like `GET /skin-profile/questionnaire`, with every question type and fewer choices. */
export const questionnaire: Questionnaire = {
  version: 1,
  publishedAt: "2026-12-29T12:00:00.000Z",
  notice: { version: "draft-2026-12", textEn: "We keep your answers in your account.", textAr: "نحفظ إجاباتك في حسابك." },
  screens: [
    screen("skinType", "Your skin", "بشرتك", [
      question("ageRange", "SINGLE_SELECT", "Your age range", "فئتك العمرية", { required: true, options: [option("UNDER_18", "Under 18", "أقل من 18"), option("AGE_25_35", "25–35", "25–35")] }),
      question("skinType", "SINGLE_SELECT", "Your skin type", "نوع بشرتك", {
        required: true,
        options: [option("st-oily", "Oily", "دهنية", { code: "OILY" }), option("NOT_SURE", "Not sure", "لست متأكدًا")],
      }),
    ]),
    screen("concerns", "Your concerns", "اهتماماتك", [
      question("concerns", "MULTI_SELECT", "Skin concerns", "اهتمامات البشرة", {
        required: true,
        maxSelections: 20,
        options: [
          option("NONE", "No specific concerns", "لا توجد اهتمامات", { exclusive: true }),
          option("sc-acne", "Acne", "حب الشباب", { code: "ACNE" }),
          option("sc-wrinkles", "Wrinkles", "التجاعيد", { code: "WRINKLES", adultsOnly: true }),
        ],
      }),
    ]),
    screen("allergies", "Known allergies", "الحساسية المعروفة", [
      question("allergies", "ALLERGIES", "Are you allergic to an ingredient?", "هل لديك حساسية من مكوّن؟", {
        required: true,
        options: [
          option("NONE", "No known allergies", "لا توجد حساسية", { exclusive: true }),
          option("KNOWN", "Yes, I know the ingredient", "نعم، أعرف المكوّن"),
          option("OTHER", "It is not in the list", "غير موجود في القائمة"),
          option("NOT_SURE", "I don't know", "لا أعرف", { exclusive: true }),
        ],
      }),
    ]),
    screen("currentRoutine", "Your routine", "روتينك", [
      question("currentRoutine", "SINGLE_SELECT", "Current routine", "الروتين الحالي", { options: [option("NONE", "No routine yet", "لا يوجد"), option("BASIC", "A basic one", "بسيط")] }),
      question("ownedProducts", "OWNED_PRODUCTS", "Products at home", "منتجات لديك", { visibleWhen: { question: "currentRoutine", in: ["BASIC"] } }),
    ]),
    screen("schedule", "Budget and time", "الميزانية والوقت", [
      question("budget", "NUMBER", "Total budget", "الميزانية", { min: 1, max: 100000, currency: "SAR" }),
      question("morningTime", "TIME", "Morning time", "وقت الصباح"),
      question("timezone", "TIMEZONE", "Time zone", "المنطقة الزمنية"),
    ]),
  ],
};

export const emptySkinProfile: SkinProfile = {
  exists: false,
  version: 0,
  questionnaireVersion: null,
  currentQuestionnaireVersion: 1,
  provenance: null,
  completion: { status: "NOT_STARTED", missing: ["ageRange", "skinType", "concerns", "allergies"] },
  age: { range: null, source: null },
  carePath: "GENERAL_CARE",
  answers: null,
  statuses: null,
  notices: [],
  submittedAt: null,
  createdAt: null,
  updatedAt: null,
};

export const savedAnswers: SavedAnswers = {
  ageRange: "AGE_25_35",
  skinType: "st-oily",
  sensitivity: "LOW",
  concerns: ["sc-acne"],
  goals: null,
  allergies: { selection: ["KNOWN"], ingredients: [{ id: "in-1", nameEn: "Lanolin", nameAr: "لانولين" }] },
  currentRoutine: "BASIC",
  routineComplexity: null,
  textures: null,
  fragrance: null,
  productPreference: null,
  budget: { amount: 300, currency: "SAR" },
  morningTime: null,
  eveningTime: null,
  timezone: null,
};

/** A complete profile: oily skin, acne, a lanolin allergy, a basic routine and a budget. */
export function skinProfile(overrides: Partial<SkinProfile> = {}): SkinProfile {
  return {
    ...emptySkinProfile,
    exists: true,
    version: 3,
    questionnaireVersion: 1,
    provenance: "QUESTIONNAIRE",
    completion: { status: "COMPLETE", missing: [] },
    age: { range: "AGE_25_35", source: "ANSWER" },
    carePath: "STANDARD",
    answers: savedAnswers,
    notices: [{ code: "NOT_MEDICAL", textEn: "This is general information, not medical advice.", textAr: "هذه معلومات عامة وليست نصيحة طبية." }],
    submittedAt: "2026-10-01T10:00:00.000Z",
    createdAt: "2026-09-20T10:00:00.000Z",
    updatedAt: "2026-10-01T10:00:00.000Z",
    ...overrides,
  };
}
