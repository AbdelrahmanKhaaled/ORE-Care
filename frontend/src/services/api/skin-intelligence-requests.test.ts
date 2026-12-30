import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "./client";
import { saveIngredient, saveIngredientGroup, saveRoutineStep, saveTaxonomyOption } from "./product-intelligence.api";
import { previewRoutine, saveRoutineTemplate } from "./skin-routine.api";
import { saveRecommendationSettings } from "./recommendations.api";
import { discardQuestionnaireDraft, publishQuestionnaire, saveQuestionnaireDraft } from "./skin-questionnaire.api";

vi.mock("./client");
beforeEach(() => vi.clearAllMocks());

/** The API refuses an update of a shared record that does not name the version it was based on. */
describe("requests that change shared records", () => {
  const item = { id: "x", version: 3 };
  const input = { nameEn: "A" } as never;

  it("name the version when updating, and only then", () => {
    void saveIngredient(item, input);
    void saveIngredientGroup(item, input);
    void saveRoutineStep(item, input);
    void saveTaxonomyOption("skin-types", item, input);
    expect(vi.mocked(client.patch).mock.calls).toEqual(
      ["ingredients/x", "ingredient-groups/x", "routine-steps/x", "taxonomies/skin-types/x"].map((path) => [`/admin/product-intelligence/${path}`, { expectedVersion: 3, nameEn: "A" }])
    );
    void saveIngredient(null, input);
    expect(client.post).toHaveBeenCalledWith("/admin/product-intelligence/ingredients", { nameEn: "A" });
  });

  it("name the draft revision of the questionnaire", () => {
    void saveQuestionnaireDraft(0, { screens: [] });
    void publishQuestionnaire(2);
    void discardQuestionnaireDraft(2);
    expect(client.put).toHaveBeenCalledWith("/admin/skin-questionnaire/draft", { expectedRevision: 0, config: { screens: [] } });
    expect(client.post).toHaveBeenCalledWith("/admin/skin-questionnaire/publish", { expectedRevision: 2 });
    expect(client.del).toHaveBeenCalledWith("/admin/skin-questionnaire/draft", undefined, { expectedRevision: 2 });
  });

  it("name the version of the recommendation settings", () => {
    const config = {} as never;
    void saveRecommendationSettings(0, config);
    expect(client.put).toHaveBeenCalledWith("/admin/recommendations/settings", { expectedVersion: 0, config });
  });

  it("name the version of the routine structure; a trial sends the structure only when it was changed", () => {
    const config = {} as never;
    const profile = {} as never;
    void saveRoutineTemplate(4, config, null);
    expect(client.put).toHaveBeenCalledWith("/admin/skin-routine/template", { expectedVersion: 4, config, note: null });
    void previewRoutine(profile);
    void previewRoutine(profile, config);
    expect(vi.mocked(client.post).mock.calls).toEqual([["/admin/skin-routine/preview", { profile }], ["/admin/skin-routine/preview", { profile, config }]]);
  });
});
