import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithPermissions } from "@/test/render-with-permissions";
import { setIntelligenceLanguage } from "@/features/product-intelligence/language";
import * as api from "@/services/api/skin-questionnaire.api";
import { ApiError } from "@/types/api-error";
import type { QuestionnaireConfig, QuestionnaireDefinition, QuestionnaireQuestion, QuestionnaireState, QuestionRules } from "@/types/skin-questionnaire";
import { QuestionnairePanel } from "./questionnaire-panel";

const toast = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/services/api/permissions.api", () => ({ getMyPermissions: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("@/services/api/skin-questionnaire.api");

const mocked = vi.mocked(api);
const MANAGER = { fullAccess: false, codes: new Set(["PRODUCTS_VIEW", "SKIN_QUESTIONNAIRE_MANAGE"]) };
const VIEWER = { fullAccess: false, codes: new Set(["PRODUCTS_VIEW"]) };

const question = (key: string, titleEn: string, codes: string[], over: Partial<QuestionnaireQuestion> = {}): QuestionnaireQuestion => ({
  key, titleEn, titleAr: `${titleEn} ع`, descriptionEn: null, descriptionAr: null, isActive: true, visibleWhen: null,
  options: codes.map((code) => ({ code, isActive: true, labelEn: `${code} en`, labelAr: `${code} ar` })), ...over,
});
const config: QuestionnaireConfig = {
  screens: [
    { key: "allergies", titleEn: "Allergies", titleAr: "الحساسية", descriptionEn: null, descriptionAr: null, questions: [question("allergies", "Known allergies", ["NONE", "KNOWN"])] },
    {
      key: "currentRoutine", titleEn: "Routine", titleAr: "الروتين", descriptionEn: null, descriptionAr: null,
      questions: [question("currentRoutine", "Current routine", ["NONE", "BASIC"]), question("ownedProducts", "Owned products", [], { visibleWhen: { question: "currentRoutine", in: ["BASIC"] } })],
    },
  ],
};
const rule = (key: string, over: Partial<QuestionRules> = {}): QuestionRules => ({ key, screen: "", type: "", required: false, protected: false, managedList: null, conditionOn: [], ...over });
const state = (over: Partial<QuestionnaireState> = {}): QuestionnaireState => ({
  current: { version: 1, publishedAt: null, publishedBy: null, config },
  draft: null,
  questions: [rule("allergies", { required: true, protected: true }), rule("currentRoutine"), rule("ownedProducts", { conditionOn: ["currentRoutine"] })],
  ...over,
});
const draft = (revision: number, over = config) => ({ revision, config: over, updatedAt: "2026-12-01T10:00:00.000Z", updatedBy: { id: "a", fullName: "Sara" } });

beforeEach(() => {
  mocked.getQuestionnaireState.mockResolvedValue(state());
  mocked.getQuestionnaireVersions.mockResolvedValue([{ version: 1, publishedAt: "2026-11-01T10:00:00.000Z", publishedBy: null }]);
});
afterEach(() => {
  act(() => setIntelligenceLanguage("en"));
  cleanup();
  vi.clearAllMocks();
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const group = (name: string) => within(screen.getByRole("group", { name, hidden: true }));
async function open(permissions: Parameters<typeof renderWithPermissions>[1] = MANAGER) {
  const view = renderWithPermissions(<QuestionnairePanel />, permissions);
  await screen.findByText("Published version 1");
  view.container.querySelectorAll("details").forEach((details) => (details.open = true));
  return view;
}
const rename = (value: string) => fireEvent.change(group("Screen 2: Routine").getAllByLabelText(/^English title/)[0]!, { target: { value } });

describe("QuestionnairePanel", () => {
  it("creates a draft from the published version and saves the whole configuration", async () => {
    mocked.saveQuestionnaireDraft.mockResolvedValue(state({ draft: draft(1) }));
    await open();
    expect((button("Publish") as HTMLButtonElement).disabled).toBe(true);
    rename("My routine");
    fireEvent.click(group("Screen 2: My routine").getByRole("button", { name: "Move down: Current routine" }));
    fireEvent.click(button("Save draft"));
    await waitFor(() => expect(mocked.saveQuestionnaireDraft).toHaveBeenCalled());
    const [revision, saved] = mocked.saveQuestionnaireDraft.mock.calls[0]!;
    expect(revision).toBe(0);
    expect(saved.screens[1]!.titleEn).toBe("My routine");
    expect(saved.screens[1]!.questions.map((item) => item.key)).toEqual(["ownedProducts", "currentRoutine"]);
    expect(saved.screens[0]).toEqual(config.screens[0]);
    expect(await screen.findByText(/Last saved .* by Sara/)).toBeTruthy();
    expect((button("Publish") as HTMLButtonElement).disabled).toBe(false);
  });

  it("does not offer to switch off or restrict safety questions", async () => {
    await open();
    const safety = group("Screen 1: Allergies");
    expect(safety.getByText(/Needed for safe suggestions/)).toBeTruthy();
    expect(safety.queryByRole("switch")).toBeNull();
    expect(safety.queryByRole("checkbox")).toBeNull();
    expect(safety.queryByLabelText("Show this question")).toBeNull();
  });

  it("switches an optional question off and changes its condition", async () => {
    mocked.saveQuestionnaireDraft.mockResolvedValue(state({ draft: draft(1) }));
    await open();
    const routine = group("Screen 2: Routine");
    fireEvent.click(routine.getAllByRole("switch", { name: "Ask this question" })[1]!);
    fireEvent.click(routine.getByRole("checkbox", { name: "NONE en" }));
    fireEvent.click(button("Save draft"));
    await waitFor(() => expect(mocked.saveQuestionnaireDraft).toHaveBeenCalled());
    expect(mocked.saveQuestionnaireDraft.mock.calls[0]![1].screens[1]!.questions[1]).toMatchObject({ isActive: false, visibleWhen: { question: "currentRoutine", in: ["BASIC", "NONE"] } });
  });

  it("publishes the saved draft only after a confirmation", async () => {
    mocked.getQuestionnaireState.mockResolvedValue(state({ draft: draft(5) }));
    mocked.publishQuestionnaire.mockResolvedValue(state({ current: { ...state().current, version: 2 } }));
    await open();
    fireEvent.click(button("Publish"));
    expect(mocked.publishQuestionnaire).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Publish" }));
    expect(await screen.findByText("Published version 2")).toBeTruthy();
    expect(mocked.publishQuestionnaire).toHaveBeenCalledWith(5);
    expect(toast.success).toHaveBeenCalled();
  });

  it("keeps the changes when someone else saved first, until the latest version is loaded", async () => {
    mocked.getQuestionnaireState.mockResolvedValueOnce(state({ draft: draft(1) }));
    mocked.saveQuestionnaireDraft.mockRejectedValue(new ApiError("changed", 409, "CONFLICT", [], { reason: "STALE_VERSION" }));
    await open();
    rename("Mine");
    fireEvent.click(button("Save draft"));
    expect(await screen.findByText(/Someone else changed this/)).toBeTruthy();
    expect(screen.getByDisplayValue("Mine")).toBeTruthy();
    const theirs = { screens: [config.screens[0]!, { ...config.screens[1]!, titleEn: "Theirs" }] };
    mocked.getQuestionnaireState.mockResolvedValue(state({ draft: draft(2, theirs) }));
    fireEvent.click(button("Load the latest version"));
    expect(await screen.findByDisplayValue("Theirs")).toBeTruthy();
    expect(screen.queryByText(/Someone else changed this/)).toBeNull();
  });

  it("shows why a draft was refused", async () => {
    mocked.saveQuestionnaireDraft.mockRejectedValue(new ApiError("Keep at least two answers", 422, "VALIDATION_ERROR", [{ path: "questions.textures.options", message: "Keep at least two answers" }]));
    await open();
    rename("X");
    fireEvent.click(button("Save draft"));
    expect(await screen.findByText("Keep at least two answers")).toBeTruthy();
  });

  it("is read-only without the permission", async () => {
    await open(VIEWER);
    expect(screen.getByText(/Editing it needs/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Save|Publish|Discard|Move/ })).toBeNull();
    expect((screen.getByRole("group", { name: "Screen 2: Routine", hidden: true }) as HTMLFieldSetElement).disabled).toBe(true);
  });

  it("previews the draft and earlier versions, in Arabic too", async () => {
    const definition: QuestionnaireDefinition = {
      version: 2, isDraft: true, notice: { version: "draft", textEn: "Notice", textAr: "إشعار" },
      screens: config.screens.map((screen) => ({
        ...screen,
        questions: screen.questions.map((item) => ({ ...item, type: "", required: item.key === "allergies", options: item.options.map((option) => ({ ...option, value: option.code, adultsOnly: false })) })),
      })),
    };
    mocked.getQuestionnairePreview.mockResolvedValue(definition);
    mocked.getQuestionnaireVersion.mockResolvedValue({ ...definition, isDraft: undefined });
    await open();
    act(() => setIntelligenceLanguage("ar"));
    fireEvent.click(button("معاينة"));
    const dialog = within(await screen.findByRole("dialog"));
    expect(await dialog.findByText("إشعار")).toBeTruthy();
    expect(dialog.getByText("يظهر عندما تكون إجابة «Current routine ع»: BASIC ar")).toBeTruthy();
    fireEvent.click(dialog.getAllByRole("button", { name: "إغلاق" })[0]!);
    act(() => setIntelligenceLanguage("en"));
    fireEvent.click(await screen.findByRole("button", { name: "View version 1" }));
    await waitFor(() => expect(mocked.getQuestionnaireVersion).toHaveBeenCalledWith(1));
  });

  it("offers another try when loading fails", async () => {
    mocked.getQuestionnaireState.mockRejectedValueOnce(new ApiError("x", 500));
    renderWithPermissions(<QuestionnairePanel />, MANAGER);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Published version 1")).toBeTruthy();
  });
});
