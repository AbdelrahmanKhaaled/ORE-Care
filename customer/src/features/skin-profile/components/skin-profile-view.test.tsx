import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { progressKey } from "@/features/skin-profile/lib/questionnaire";
import { useAuthStore } from "@/stores/auth.store";
import { emptySkinProfile, questionnaire, savedAnswers, skinProfile } from "@/test/skin-profile-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { SkinPrivacy } from "@/types/skin-profile";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/account/skin-profile" }));

const service = {
  getQuestionnaire: vi.fn(), searchIngredients: vi.fn(), getSkinProfile: vi.fn(), getOwnedProducts: vi.fn(), getOwnedProductSuggestions: vi.fn(),
  getSkinPrivacy: vi.fn(), submitAnswers: vi.fn(), saveOwnedProduct: vi.fn(), removeOwnedProduct: vi.fn(), setPersonalization: vi.fn(), deleteSkinData: vi.fn(),
};
vi.mock("@/services/skin-profile.service", () => service);
const catalog = { listProducts: vi.fn() };
vi.mock("@/services/catalog.service", () => catalog);

const { SkinProfileView } = await import("@/features/skin-profile/components/skin-profile-view");

const privacy = (status: SkinPrivacy["personalization"]["status"], noticeVersion: string | null = "draft-2026-12"): SkinPrivacy => ({
  personalization: { status, noticeVersion: status === "NOT_SET" ? null : noticeVersion, decidedAt: null },
  activity: "ALLOWED",
  currentNoticeVersion: "draft-2026-12",
});
const product = (id: string, name: string) => ({ id, slug: id, name, nameAr: `${name} ع`, nameEn: name, brand: "CeraVe", imageUrl: null, isAvailable: true });
const owned = (...items: [string, string][]) => ({ items: items.map(([id, name]) => ({ usage: "IN_USE", createdAt: "", updatedAt: "", product: product(id, name) })), limit: 50 });

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const pick = (name: string | RegExp, role: "radio" | "checkbox" = "radio") => fireEvent.click(screen.getByRole(role, { name }));
const step = (name: string) => screen.findByRole("heading", { level: 2, name });

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  [...Object.values(service), ...Object.values(catalog)].forEach((fn) => fn.mockReset());
  service.getQuestionnaire.mockResolvedValue(questionnaire);
  service.getSkinProfile.mockResolvedValue(skinProfile());
  service.getSkinPrivacy.mockResolvedValue(privacy("GRANTED"));
  service.getOwnedProducts.mockResolvedValue(owned());
  service.getOwnedProductSuggestions.mockResolvedValue([]);
  service.submitAnswers.mockResolvedValue(skinProfile({ version: 4 }));
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
});
afterEach(cleanup);

async function openNewQuestionnaire() {
  service.getSkinProfile.mockResolvedValue(emptySkinProfile);
  service.getSkinPrivacy.mockResolvedValue(privacy("NOT_SET"));
  const view = renderWithClient(<SkinProfileView />);
  fireEvent.click(await screen.findByRole("button", { name: "Start" }));
  await step("Your skin");
  return view;
}

/** Answers the required questions and stops on the last page. */
async function answerEverything() {
  pick("25–35");
  pick("Not sure");
  click("Continue");
  await step("Your concerns");
  pick("No specific concerns", "checkbox");
  click("Continue");
  await step("Known allergies");
  pick("No known allergies", "checkbox");
  click("Continue");
  await step("Your routine");
  click("Skip");
  await step("Budget and time");
  click("Skip");
  await step("Before you save");
}

describe("saved profile", () => {
  it("shows the answers in the words of the questionnaire, and open questions as open", async () => {
    renderWithClient(<SkinProfileView />);
    expect(screen.getByRole("status", { name: "Loading your skin profile" })).toBeTruthy();
    const skin = within(await screen.findByRole("region", { name: "Your skin" }));
    expect(skin.getByText("25–35")).toBeTruthy();
    expect(skin.getByText("Oily")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Known allergies" })).getByText("Lanolin")).toBeTruthy();
    const budget = within(screen.getByRole("region", { name: "Budget and time" }));
    expect(budget.getByText("300 SAR")).toBeTruthy();
    expect(budget.getAllByText("Not answered")).toHaveLength(2);
    expect(screen.getByText("This is general information, not medical advice.")).toBeTruthy();
  });

  it("says when an answer is no longer offered, and where the age comes from", async () => {
    service.getSkinProfile.mockResolvedValue(skinProfile({ age: { range: "AGE_25_35", source: "DATE_OF_BIRTH" }, answers: { ...savedAnswers, skinType: "st-retired" } }));
    renderWithClient(<SkinProfileView />);
    expect(await screen.findByText("This answer is no longer offered")).toBeTruthy();
    expect(screen.getByText("From the date of birth in your account")).toBeTruthy();
  });

  it("invites customers of the earlier form to answer the new questions", async () => {
    service.getSkinProfile.mockResolvedValue(
      skinProfile({ provenance: "EARLIER_FORM", questionnaireVersion: null, completion: { status: "INCOMPLETE", missing: ["allergies"] }, answers: { ...savedAnswers, allergies: null } }),
    );
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Complete my profile" }));
    expect(await step("Known allergies")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("offers another try when loading fails", async () => {
    service.getSkinProfile.mockRejectedValue(new ApiError("down", 500));
    renderWithClient(<SkinProfileView />);
    expect(await screen.findByText("Your skin profile didn't load")).toBeTruthy();
    service.getSkinProfile.mockResolvedValue(skinProfile());
    click(/try again/i);
    expect(await screen.findByRole("region", { name: "Your skin" })).toBeTruthy();
  });
});

describe("questionnaire", () => {
  it("goes through the screens and saves only what was answered, with the optional choice kept separate", async () => {
    service.setPersonalization.mockResolvedValue(privacy("DECLINED"));
    await openNewQuestionnaire();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuemax")).toBe("6");
    await answerEverything();
    expect(screen.getByText("We keep your answers in your account.")).toBeTruthy();
    // Nothing is chosen for the customer.
    expect(screen.getAllByRole("radio").every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
    pick("No, keep them on my profile only");
    click("Save my answers");
    expect(await screen.findByText("Your skin profile was saved.")).toBeTruthy();
    expect(service.submitAnswers.mock.calls[0]![0]).toEqual({
      questionnaireVersion: 1,
      expectedProfileVersion: 0,
      noticeVersion: "draft-2026-12",
      answers: { ageRange: "AGE_25_35", skinType: "NOT_SURE", concerns: ["NONE"], allergies: { selection: ["NONE"], ingredientIds: [] } },
    });
    expect(service.setPersonalization).toHaveBeenCalledWith(false, "draft-2026-12");
    expect(window.sessionStorage.length).toBe(0);
  });

  it("saves without an answer to the optional choice, and reports a choice that was not saved", async () => {
    await openNewQuestionnaire();
    await answerEverything();
    click("Save my answers");
    expect(await screen.findByText("Your skin profile was saved.")).toBeTruthy();
    expect(service.setPersonalization).not.toHaveBeenCalled();
    cleanup();

    service.setPersonalization.mockRejectedValue(new ApiError("down", 500));
    await openNewQuestionnaire();
    await answerEverything();
    pick("Yes, use them for suggestions");
    click("Save my answers");
    expect(await screen.findByText(/your choice about suggestions was not/)).toBeTruthy();
  });

  it("asks for a required answer before going on, and goes back without losing answers", async () => {
    await openNewQuestionnaire();
    pick("25–35");
    click("Continue");
    expect(screen.getByText("Please choose an answer.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Your concerns" })).toBeNull();
    pick("Oily");
    expect(screen.queryByText("Please choose an answer.")).toBeNull();
    click("Continue");
    await step("Your concerns");
    click("Back");
    await step("Your skin");
    expect((screen.getByRole("radio", { name: "Oily" }) as HTMLInputElement).checked).toBe(true);
  });

  it("continues after a reload in the same tab, and forgets discarded answers", async () => {
    const first = await openNewQuestionnaire();
    pick("25–35");
    pick("Oily");
    click("Continue");
    await step("Your concerns");
    first.unmount();
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Continue where you left off" }));
    await step("Your concerns");
    click("Discard my changes");
    expect(await screen.findByRole("button", { name: "Start" })).toBeTruthy();
    expect(window.sessionStorage.getItem(progressKey(customerUser.id, 1))).toBeNull();
  });

  it("finds an ingredient for a known allergy", async () => {
    service.searchIngredients.mockResolvedValue([{ id: "in-2", nameEn: "Parabens", nameAr: "بارابين" }]);
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit: Known allergies" }));
    await step("Known allergies");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "par" } });
    fireEvent.click(await screen.findByRole("button", { name: "Add Parabens" }));
    expect(within(screen.getByRole("list", { name: "Your ingredients" })).getAllByRole("listitem")).toHaveLength(2);
    click("Save changes");
    await waitFor(() => expect(service.submitAnswers).toHaveBeenCalled());
    expect(service.submitAnswers.mock.calls[0]![0]).toMatchObject({ expectedProfileVersion: 3, answers: { allergies: { selection: ["KNOWN"], ingredientIds: ["in-1", "in-2"] } } });
    expect(Object.keys(service.submitAnswers.mock.calls[0]![0].answers)).toEqual(["allergies"]);
  });

  it("keeps the customer's change and loads the latest version after a stale save", async () => {
    service.submitAnswers.mockRejectedValueOnce(new ApiError("stale", 409, "CONFLICT", [], { reason: "STALE_VERSION" }));
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit: Your skin" }));
    pick("Not sure");
    service.getSkinProfile.mockResolvedValue(skinProfile({ version: 9, answers: { ...savedAnswers, concerns: ["NONE"] } }));
    click("Save changes");
    expect(await screen.findByText(/changed somewhere else/)).toBeTruthy();
    expect((screen.getByRole("radio", { name: "Not sure" }) as HTMLInputElement).checked).toBe(true);
    click("Save changes");
    await waitFor(() => expect(service.submitAnswers).toHaveBeenCalledTimes(2));
    expect(service.submitAnswers.mock.calls[1]![0]).toMatchObject({ expectedProfileVersion: 9, answers: { skinType: "NOT_SURE" } });
    expect(await screen.findByText("Your skin profile was saved.")).toBeTruthy();
  });

  it("does not call the API when nothing changed", async () => {
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit: Your skin" }));
    click("Save changes");
    expect(await screen.findByText("Your skin profile was saved.")).toBeTruthy();
    expect(service.submitAnswers).not.toHaveBeenCalled();
  });
});

describe("Arabic", () => {
  it("switches the page to Arabic and right-to-left, and remembers it", async () => {
    const view = renderWithClient(<SkinProfileView />);
    await screen.findByRole("region", { name: "Your skin" });
    click("العربية");
    expect(screen.getByRole("heading", { level: 1, name: "ملف البشرة" }).closest("[dir]")!.getAttribute("dir")).toBe("rtl");
    expect(within(screen.getByRole("region", { name: "بشرتك" })).getByText("دهنية")).toBeTruthy();
    expect(screen.getByText("لانولين")).toBeTruthy();
    view.unmount();
    renderWithClient(<SkinProfileView />);
    expect(await screen.findByRole("region", { name: "بشرتك" })).toBeTruthy();
    click(/حذف بيانات بشرتي/);
    expect(within(screen.getByRole("alertdialog")).getByRole("heading").closest("[dir]")!.getAttribute("dir")).toBe("rtl");
  });
});

describe("owned products", () => {
  it("adds from past orders and from search, changes the use and removes", async () => {
    service.getOwnedProducts.mockResolvedValue(owned(["p-1", "Gel"]));
    service.getOwnedProductSuggestions.mockResolvedValue([product("p-2", "Cream")]);
    service.saveOwnedProduct.mockResolvedValue(owned(["p-1", "Gel"], ["p-2", "Cream"]));
    service.removeOwnedProduct.mockResolvedValue(owned(["p-2", "Cream"]));
    catalog.listProducts.mockResolvedValue({ items: [product("p-1", "Gel"), { ...product("p-3", "Serum"), brand: { name: "Vichy" } }], pagination: {} });
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Add Cream" }));
    await waitFor(() => expect(service.saveOwnedProduct).toHaveBeenCalledWith("p-2", "IN_USE"));
    fireEvent.click(await screen.findByRole("checkbox", { name: "I currently use Gel" }));
    await waitFor(() => expect(service.saveOwnedProduct).toHaveBeenCalledWith("p-1", "NOT_IN_USE"));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "se" } });
    fireEvent.click(await screen.findByRole("button", { name: "Add Serum" }));
    await waitFor(() => expect(service.saveOwnedProduct).toHaveBeenCalledWith("p-3", "IN_USE"));
    await waitFor(() => expect((button("Remove Gel") as HTMLButtonElement).disabled).toBe(false));
    click("Remove Gel");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Remove Gel" })).toBeNull());
  });
});

describe("privacy", () => {
  it("turns suggestions off", async () => {
    service.setPersonalization.mockResolvedValue(privacy("DECLINED"));
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn off" }));
    expect(await screen.findByText("Off. Your answers and activity are not used for suggestions.")).toBeTruthy();
    expect(service.setPersonalization).toHaveBeenCalledWith(false, "draft-2026-12");
  });

  it("says that only the answers are used while the customer is not known to be an adult", async () => {
    service.getSkinPrivacy.mockResolvedValue({ ...privacy("GRANTED"), activity: "AGE_RESTRICTED" });
    renderWithClient(<SkinProfileView />);
    expect(await screen.findByText(/^On for your answers only\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Turn off" })).toBeTruthy();
  });

  it("asks again when the notice has changed since the customer agreed", async () => {
    service.getSkinPrivacy.mockResolvedValue({ ...privacy("GRANTED"), currentNoticeVersion: "draft-2027" });
    service.setPersonalization.mockResolvedValue(privacy("GRANTED"));
    renderWithClient(<SkinProfileView />);
    expect(await screen.findByText(/^On for your answers only/)).toBeTruthy();
    click("Agree to the updated notice");
    expect(await screen.findByText(/^On\. We use your answers, and what you look at/)).toBeTruthy();
    expect(service.setPersonalization).toHaveBeenCalledWith(true, "draft-2027");
  });

  it("deletes everything only after a confirmation", async () => {
    service.deleteSkinData.mockResolvedValue(undefined);
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete my skin data" }));
    expect(service.deleteSkinData).not.toHaveBeenCalled();
    // Slow enough for the page to show its loading state in between.
    service.getSkinProfile.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(emptySkinProfile), 50)));
    click("Yes, delete it");
    expect(await screen.findByText("Your skin data was deleted.")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Start" })).toBeTruthy();
    expect(screen.queryByText("Lanolin")).toBeNull();
  });

  it("keeps the dialog open when the deletion fails", async () => {
    service.deleteSkinData.mockRejectedValue(new ApiError("down", 500));
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete my skin data" }));
    click("Yes, delete it");
    expect(await within(screen.getByRole("alertdialog")).findByText("Your skin data was not deleted. Please try again.")).toBeTruthy();
  });
});
