import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { queryKeys } from "@/lib/query-keys";
import { useAuthStore } from "@/stores/auth.store";
import { emptySkinProfile, skinOptions, skinProfile } from "@/test/skin-profile-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { SkinProfile } from "@/types/skin-profile";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/account/skin-profile" }));

const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
vi.mock("sonner", () => ({ toast }));

const skinService = {
  getSkinProfileOptions: vi.fn(),
  getSkinProfile: vi.fn(),
  createSkinProfile: vi.fn(),
  updateSkinProfile: vi.fn(),
};
vi.mock("@/services/skin-profile.service", () => skinService);

const { SkinProfileView } = await import("@/features/skin-profile/components/skin-profile-view");

const form = () => within(screen.getByRole("form"));
const button = (name: string | RegExp) => screen.getByRole("button", { name });

beforeEach(() => {
  Object.values(skinService).forEach((fn) => fn.mockReset());
  Object.values(toast).forEach((fn) => fn.mockReset());
  skinService.getSkinProfileOptions.mockResolvedValue(skinOptions);
  skinService.getSkinProfile.mockResolvedValue(skinProfile());
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
});

afterEach(cleanup);

describe("SkinProfileView states", () => {
  it("shows a loading state, then the saved profile", async () => {
    renderWithClient(<SkinProfileView />);
    expect(screen.getByRole("heading", { level: 1, name: "Skin profile" })).toBeTruthy();
    expect(screen.getByRole("status", { name: "Loading your skin profile" })).toBeTruthy();

    expect(await screen.findByRole("heading", { level: 2, name: "Combination Skin" })).toBeTruthy();
    expect(screen.getByText("Oily T-zone, drier cheeks.")).toBeTruthy();
    expect(screen.getByText("Last updated October 1, 2026")).toBeTruthy();
    expect(screen.getByText("25–35")).toBeTruthy();
    expect(screen.getByText("Natural products")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Your beauty goals" })).getAllByRole("listitem")).toHaveLength(1);
    const concerns = within(screen.getByRole("list", { name: "Your skin concerns" }));
    expect(concerns.getByText("Acne & Blemishes")).toBeTruthy();
    expect(concerns.getByText("Dark Spots")).toBeTruthy();
    expect(screen.getByRole("link", { name: "My account" }).getAttribute("href")).toBe("/account");
  });

  it("invites a customer without a profile to build one", async () => {
    skinService.getSkinProfile.mockResolvedValue(emptySkinProfile);
    renderWithClient(<SkinProfileView />);
    expect(await screen.findByRole("heading", { name: "Tell us about your skin." })).toBeTruthy();
    expect(button("Build my skin profile")).toBeTruthy();
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("offers a retry when the profile fails to load", async () => {
    skinService.getSkinProfile.mockRejectedValueOnce(new ApiError("down", 500));
    renderWithClient(<SkinProfileView />);
    expect(await screen.findByRole("heading", { name: "Your skin profile didn't load" })).toBeTruthy();
    fireEvent.click(button("Try again"));
    expect(await screen.findByRole("heading", { name: "Combination Skin" })).toBeTruthy();
  });

  it("offers a retry when the questions fail to load", async () => {
    skinService.getSkinProfileOptions.mockRejectedValueOnce(new ApiError("down", 500));
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit skin profile" }));
    expect(await screen.findByRole("heading", { name: "The skin profile questions didn't load" })).toBeTruthy();
    fireEvent.click(button("Try again"));
    expect(await screen.findByRole("heading", { level: 2, name: "Tell us about your skin" })).toBeTruthy();
  });

  it("never requests the profile for a guest", () => {
    useAuthStore.setState({ status: "anonymous", user: null, accessToken: null });
    renderWithClient(<SkinProfileView />);
    expect(skinService.getSkinProfile).not.toHaveBeenCalled();
  });
});

describe("SkinProfileView creating a profile", () => {
  it("walks through the three steps with per-step validation and creates the profile", async () => {
    skinService.getSkinProfile.mockResolvedValue(emptySkinProfile);
    const created = skinProfile({
      skinType: skinOptions.skinTypes[0]!,
      questionnaire: { ageRange: "AGE_18_25", productPreference: "PREMIUM", submittedAt: "2026-10-03T10:00:00.000Z" },
      goals: [skinOptions.goals[1]!],
      concerns: [skinOptions.concerns[2]!],
    });
    skinService.createSkinProfile.mockResolvedValue(created);
    const { client } = renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Build my skin profile" }));

    expect(await screen.findByText("Step 1 of 3")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Tell us about your skin" })).toBeTruthy();
    fireEvent.click(button("Continue"));
    expect(form().getByRole("alert").textContent).toBe("Choose the skin type that describes you best");
    fireEvent.click(form().getByRole("radio", { name: /Oily Skin/ }));
    expect(form().queryByRole("alert")).toBeNull();
    fireEvent.click(button("Continue"));

    expect(screen.getByRole("heading", { level: 2, name: "Your beauty goals" })).toBeTruthy();
    fireEvent.click(button("Continue"));
    const stepErrors = form().getAllByRole("alert").map((alert) => alert.textContent);
    expect(stepErrors).toEqual(["Choose your age range", "Choose the kind of products you prefer"]);
    fireEvent.click(form().getByRole("radio", { name: "18–25" }));
    fireEvent.click(form().getByRole("radio", { name: /Premium products/ }));
    fireEvent.click(form().getByRole("checkbox", { name: "Radiant Glow" }));
    fireEvent.click(button("Continue"));

    expect(screen.getByRole("heading", { level: 2, name: "What concerns you most?" })).toBeTruthy();
    fireEvent.click(form().getByRole("checkbox", { name: /Redness & Sensitivity/ }));
    expect(screen.getByText("Optional. 1 selected, up to 10.")).toBeTruthy();
    fireEvent.click(button("Save skin profile"));

    await waitFor(() =>
      expect(skinService.createSkinProfile).toHaveBeenCalledWith({
        skinTypeId: "st-oily",
        ageRange: "AGE_18_25",
        productPreference: "PREMIUM",
        beautyGoalIds: ["bg-glow"],
        concernIds: ["sc-red"],
      }),
    );
    expect(await screen.findByRole("heading", { level: 2, name: "Oily Skin" })).toBeTruthy();
    expect(client.getQueryData<SkinProfile>(queryKeys.customer.skinProfile())).toEqual(created);
    expect(toast.success).toHaveBeenCalledWith("Skin profile saved", expect.anything());
    expect(screen.getByText("Your skin profile was saved.")).toBeTruthy();
  });

  it("lets the customer go back without losing answers, and cancel back to the intro", async () => {
    skinService.getSkinProfile.mockResolvedValue(emptySkinProfile);
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Build my skin profile" }));
    fireEvent.click(await screen.findByRole("radio", { name: /Dry Skin/ }));
    fireEvent.click(button("Continue"));
    fireEvent.click(button("Back"));
    expect((form().getByRole("radio", { name: /Dry Skin/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(button("Cancel"));
    expect(await screen.findByRole("heading", { name: "Tell us about your skin." })).toBeTruthy();
    expect(skinService.createSkinProfile).not.toHaveBeenCalled();
  });
});

describe("SkinProfileView editing", () => {
  it("opens the right step, prefills answers and sends only what changed", async () => {
    skinService.updateSkinProfile.mockResolvedValue(
      skinProfile({ questionnaire: { ageRange: "AGE_35_PLUS", productPreference: "NATURAL", submittedAt: "2026-10-03T10:00:00.000Z" } }),
    );
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit beauty goals" }));

    expect(await screen.findByRole("heading", { level: 2, name: "Your beauty goals" })).toBeTruthy();
    expect((form().getByRole("radio", { name: "25–35" }) as HTMLInputElement).checked).toBe(true);
    expect((form().getByRole("checkbox", { name: /Deep Hydration/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(form().getByRole("radio", { name: "35+" }));
    fireEvent.click(button("Save changes"));

    await waitFor(() => expect(skinService.updateSkinProfile).toHaveBeenCalledWith({ ageRange: "AGE_35_PLUS" }));
    expect(await screen.findByText("35+")).toBeTruthy();
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("moves between steps from the step list and saves nothing when nothing changed", async () => {
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit skin profile" }));
    const steps = within(await screen.findByRole("navigation", { name: "Skin profile steps" }));
    fireEvent.click(steps.getByRole("button", { name: "Step 3: Concerns" }));
    expect(screen.getByRole("heading", { level: 2, name: "What concerns you most?" })).toBeTruthy();
    expect(steps.getByRole("button", { name: "Step 3: Concerns" }).getAttribute("aria-current")).toBe("step");

    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
    expect(skinService.updateSkinProfile).not.toHaveBeenCalled();
    expect(screen.getByText("No changes to save.")).toBeTruthy();
  });

  it("keeps the answers and shows the error when saving fails", async () => {
    skinService.updateSkinProfile.mockRejectedValue(new ApiError("down", 500));
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit skin concerns" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /Redness & Sensitivity/ }));
    fireEvent.click(button("Save changes"));

    // Shown in the form and announced through the live region.
    expect(await screen.findAllByText("We couldn't save your skin profile right now. Please try again.")).toHaveLength(2);
    expect((form().getByRole("checkbox", { name: /Redness & Sensitivity/ }) as HTMLInputElement).checked).toBe(true);
    expect(skinService.updateSkinProfile).toHaveBeenCalledWith({ concernIds: ["sc-acne", "sc-spots", "sc-red"] });
  });

  it("reloads the choices when one was retired", async () => {
    skinService.updateSkinProfile.mockRejectedValue(new ApiError("Some selected skin concerns do not exist or are inactive", 400));
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit skin concerns" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /Redness & Sensitivity/ }));
    const calls = skinService.getSkinProfileOptions.mock.calls.length;
    fireEvent.click(button("Save changes"));
    expect(await screen.findAllByText(/Some of your choices are no longer available/)).toHaveLength(2);
    await waitFor(() => expect(skinService.getSkinProfileOptions.mock.calls.length).toBeGreaterThan(calls));
  });

  it("sends one request however many times Save is pressed", async () => {
    let resolve: (profile: SkinProfile) => void = () => {};
    skinService.updateSkinProfile.mockImplementation(() => new Promise<SkinProfile>((done) => (resolve = done)));
    renderWithClient(<SkinProfileView />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit skin profile" }));
    fireEvent.click(await screen.findByRole("radio", { name: /Dry Skin/ }));
    fireEvent.click(button("Save changes"));

    const saving = await screen.findByRole("button", { name: "Saving…" });
    expect(saving.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(saving);
    fireEvent.submit(screen.getByRole("form"));
    expect(skinService.updateSkinProfile).toHaveBeenCalledTimes(1);

    resolve(skinProfile({ skinType: skinOptions.skinTypes[1]! }));
    expect(await screen.findByRole("heading", { level: 2, name: "Dry Skin" })).toBeTruthy();
  });
});
