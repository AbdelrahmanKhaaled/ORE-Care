import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderWithPermissions } from "@/test/render-with-permissions";
import * as api from "@/services/api/users.api";
import type { UserDetail, UserSkinProfile } from "@/types/admin";
import { ApiError } from "@/types/api-error";
import { UserSkinProfileCard } from "./user-profile-cards";

vi.mock("@/services/api/permissions.api", () => ({ getMyPermissions: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("@/services/api/users.api");
const mocked = vi.mocked(api);

const user = { id: "u-1", role: "CUSTOMER", hasSkinProfile: true } as UserDetail;
const answers: UserSkinProfile = {
  age: { range: "AGE_25_35", source: "DATE_OF_BIRTH" },
  profile: {
    provenance: "QUESTIONNAIRE",
    completion: { status: "COMPLETE" },
    skinType: { status: "UNKNOWN", value: null },
    sensitivity: { status: "SELECTED", value: "HIGH" },
    concerns: { status: "NONE", values: [] },
    goals: { status: "NOT_ANSWERED", values: [] },
    allergies: { status: "SELECTED", ingredients: [{ nameEn: "Lanolin", nameAr: null }], hasUnlisted: true },
    preferences: { currentRoutine: "BASIC", routineComplexity: null, textures: ["GEL"], fragrance: null, productPreference: null },
  },
  submittedAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
};
const ORDINARY = { fullAccess: false, codes: new Set(["USERS_VIEW", "USERS_UPDATE"]) };
const ALLOWED = { fullAccess: false, codes: new Set(["USERS_VIEW", "SKIN_PROFILES_VIEW"]) };

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("UserSkinProfileCard", () => {
  it("shows nothing to an admin who only manages customers", () => {
    renderWithPermissions(<UserSkinProfileCard user={user} />, ORDINARY);
    expect(screen.getByText(/You need the/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(mocked.getUserSkinProfile).not.toHaveBeenCalled();
  });

  it("opens the answers only on request, unknowns as unknown, and without any editing", async () => {
    mocked.getUserSkinProfile.mockResolvedValue(answers);
    renderWithPermissions(<UserSkinProfileCard user={user} />, ALLOWED);
    expect(screen.getByText(/recorded in the audit log/)).toBeTruthy();
    expect(mocked.getUserSkinProfile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Show answers" }));
    expect(await screen.findByText("Lanolin")).toBeTruthy();
    expect(screen.getByText("Not sure")).toBeTruthy();
    expect(screen.getByText("An ingredient that is not in the list")).toBeTruthy();
    expect(screen.getByText("From the date of birth")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("explains a failure without showing answers", async () => {
    mocked.getUserSkinProfile.mockRejectedValue(new ApiError("audit unavailable", 503));
    renderWithPermissions(<UserSkinProfileCard user={user} />, ALLOWED);
    fireEvent.click(screen.getByRole("button", { name: "Show answers" }));
    expect((await screen.findByRole("alert")).textContent).toContain("could not be opened");
  });

  it("says when there is no profile", () => {
    renderWithPermissions(<UserSkinProfileCard user={{ ...user, hasSkinProfile: false }} />, ALLOWED);
    expect(screen.getByText(/hasn't answered/)).toBeTruthy();
  });
});
