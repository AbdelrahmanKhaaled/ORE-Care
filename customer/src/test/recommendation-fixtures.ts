import { product } from "@/test/catalog-fixtures";
import { explained } from "@/test/routine-fixtures";
import type { RecommendationSection, RecommendationSections, SectionKey } from "@/types/recommendations";

export const section = (key: SectionKey, titleEn: string, over: Partial<RecommendationSection> = {}): RecommendationSection => ({
  section: key, contextId: `context-${key}`, titleEn, titleAr: `${titleEn} ع`, personalized: false, note: null,
  items: [{ product: product({ id: `${key}-1`, slug: `${key.toLowerCase()}-1`, name: `${titleEn} one`, nameEn: `${titleEn} one`, nameAr: `${titleEn} واحد` }), reasons: [explained("REASON", `Because of ${key}`)] }], ...over,
});
export const sections = (list: RecommendationSection[], personalization: RecommendationSections["personalization"] = "ON"): RecommendationSections => ({ personalization, activity: personalization === "ON" ? "ALLOWED" : personalization === "OFF" ? "NOT_ALLOWED" : null, sections: list });
