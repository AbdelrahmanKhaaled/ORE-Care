import type { Explained, Routine, RoutineAlternative, RoutineProduct, RoutineStep } from "@/types/routine";

/** Synthetic products only. */
export const explained = (code: string, textEn: string, textAr = `${textEn} ع`): Explained => ({ code, textEn, textAr });
export const routineProduct = (id: string, name: string, price = 40, over: Partial<RoutineProduct> = {}): RoutineProduct => ({
  id, slug: id, name, nameEn: name, nameAr: `${name} ع`, brand: "Test brand", imageUrl: null, price, compareAtPrice: null, currency: "SAR", availability: "IN_STOCK", ...over,
});
export const routineStep = (id: string, nameEn: string, product: RoutineProduct | null, over: Partial<RoutineStep> = {}): RoutineStep => ({
  id, order: 1, code: nameEn.toUpperCase(), nameEn, nameAr: `${nameEn} ع`, isRequired: true, status: product ? "SELECTED" : "UNAVAILABLE", unavailable: product ? null : explained("NO_APPROVED_PRODUCT", "No product has been checked for this step yet."), product,
  isOwned: false, reasons: product ? [explained("MATCHES_SKIN_TYPE", "Meant for your skin type")] : [], review: [],
  usage: product ? { status: "CURRENT", frequency: "DAILY", maxUsesPerWeek: null, instructionsEn: `How to use ${product.name}`, instructionsAr: null, notesEn: null, notesAr: null, warningsEn: null, warningsAr: null, cautions: [] } : null,
  scheduledDays: null, canChooseDays: false, ...over,
});
export const wash = routineProduct("p-wash", "Test wash");
export const cream = routineProduct("p-cream", "Test cream", 60);
export const serum = routineProduct("p-serum", "Test serum", 100);
export const serumStep = routineStep("s-serum", "Serum", serum, { order: 2, isRequired: false, canChooseDays: true, usage: { ...routineStep("x", "x", serum).usage!, frequency: "WEEKLY_LIMIT", maxUsesPerWeek: 2 } });

export const routine = (over: Partial<Routine> = {}): Routine => ({
  id: "r-1", version: 3, isActive: true, status: "PARTIAL", state: { status: "CURRENT", reasons: [] }, createdAt: "2026-12-20T10:00:00.000Z",
  notices: [explained("NOT_MEDICAL_ADVICE", "This is general cosmetic guidance, not medical advice.")],
  cost: { currency: "SAR", estimated: 190, current: 200, budget: 300, limitedByBudget: false },
  schedule: { morningTime: null, eveningTime: null, timezone: null, remindersEnabled: false },
  periods: [
    { period: "MORNING", titleEn: "Morning routine", titleAr: "الروتين الصباحي", descriptionEn: null, descriptionAr: null, steps: [routineStep("s-wash", "Cleanser", wash), routineStep("s-sun", "Sunscreen", null, { order: 2 })] },
    { period: "NIGHT", titleEn: "Evening routine", titleAr: "الروتين المسائي", descriptionEn: null, descriptionAr: null, steps: [routineStep("s-wash2", "Cleanser", wash), serumStep, routineStep("s-cream", "Moisturizer", cream, { order: 3, isOwned: true })] },
  ],
  ...over,
});
export const alternative = (over: Partial<RoutineAlternative> = {}): RoutineAlternative => ({
  product: routineProduct("p-wash2", "Other wash", 30), isOwned: false, isSimilar: true, reasons: [explained("MATCHES_SKIN_TYPE", "Meant for your skin type")], frequency: "DAILY",
  appliesTo: [{ applyTo: "SAME_PRODUCT", routineCost: 130 }, { applyTo: "STEP", routineCost: 230 }], ...over,
});
