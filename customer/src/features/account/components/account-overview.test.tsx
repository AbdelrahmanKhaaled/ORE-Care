import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { queryKeys } from "@/lib/query-keys";
import { useAuthStore } from "@/stores/auth.store";
import { customerProfile } from "@/test/account-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { CustomerProfile } from "@/types/auth";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/account" }));

const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
vi.mock("sonner", () => ({ toast }));

const usersService = { getMyProfile: vi.fn(), updateMyProfile: vi.fn() };
vi.mock("@/services/users.service", () => usersService);

const notificationsService = { getUnreadNotificationCount: vi.fn() };
vi.mock("@/services/notifications.service", () => notificationsService);

const getFeatures = vi.fn();
vi.mock("@/services/recommendations.service", () => ({ getFeatures }));

const { AccountOverview } = await import("@/features/account/components/account-overview");

const details = () => within(screen.getByRole("region", { name: "Personal details" }));
const form = () => within(screen.getByRole("form", { name: "Edit personal details" }));

async function openEditor() {
  renderWithClient(<AccountOverview />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit profile" }));
  return form();
}

beforeEach(() => {
  Object.values(usersService).forEach((fn) => fn.mockReset());
  Object.values(toast).forEach((fn) => fn.mockReset());
  usersService.getMyProfile.mockResolvedValue(customerProfile({ email: "nour@example.com" }));
  notificationsService.getUnreadNotificationCount.mockReset().mockResolvedValue(0);
  getFeatures.mockReset().mockResolvedValue({ skinRoutine: true, personalizedRecommendations: true });
  useAuthStore.setState({ status: "authenticated", user: { ...customerUser, email: "nour@example.com" }, accessToken: "token" });
});

afterEach(cleanup);

describe("AccountOverview", () => {
  it("shows the customer's name, phone and email without internal account data", async () => {
    renderWithClient(<AccountOverview />);
    expect(await screen.findByRole("heading", { level: 1, name: "Hi, Nour" })).toBeTruthy();
    const view = details();
    expect(view.getByText("Nour Hassan")).toBeTruthy();
    expect(view.getByText("nour@example.com")).toBeTruthy();
    expect(view.getAllByText("Not added")).toHaveLength(2);
    expect(screen.queryByText("user-1")).toBeNull();
    expect(screen.queryByText("CUSTOMER")).toBeNull();
  });

  it("links to every account area", async () => {
    renderWithClient(<AccountOverview />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByRole("link", { name: /My orders/ }).getAttribute("href")).toBe("/orders");
    expect(screen.getByRole("link", { name: /Wishlist/ }).getAttribute("href")).toBe("/wishlist");
    expect(screen.getByRole("link", { name: /Addresses/ }).getAttribute("href")).toBe("/account/addresses");
    expect(screen.getByRole("link", { name: /Skin Profile/ }).getAttribute("href")).toBe("/account/skin-profile");
    expect(screen.getByRole("link", { name: /Skin Analysis/ }).getAttribute("href")).toBe("/account/skin-analysis");
    expect((await screen.findByRole("link", { name: /My Skin Routine/ })).getAttribute("href")).toBe("/account/routine");
    expect(screen.getByRole("link", { name: /Suggestions for you/ }).getAttribute("href")).toBe("/account/recommendations");
    expect(screen.getByRole("link", { name: /Notifications/ }).getAttribute("href")).toBe("/account/notifications");
    expect(screen.queryByText("Soon")).toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  it("leaves out what has not been released", async () => {
    getFeatures.mockResolvedValue({ skinRoutine: false, personalizedRecommendations: false });
    renderWithClient(<AccountOverview />);
    await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(getFeatures).toHaveBeenCalled());
    expect(screen.queryByRole("link", { name: /My Skin Routine|Suggestions for you/ })).toBeNull();
    expect(screen.getByRole("link", { name: /Skin Profile/ })).toBeTruthy();
  });

  it("shows the unread notification count on the notifications shortcut", async () => {
    notificationsService.getUnreadNotificationCount.mockResolvedValue(3);
    renderWithClient(<AccountOverview />);
    const link = await screen.findByRole("link", { name: /Notifications 3 unread/ });
    expect(link.getAttribute("href")).toBe("/account/notifications");
  });

  it("shows no count when everything is read", async () => {
    renderWithClient(<AccountOverview />);
    await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(notificationsService.getUnreadNotificationCount).toHaveBeenCalled());
    expect(screen.queryByText(/unread/)).toBeNull();
  });

  it("offers a retry when the profile fails to load", async () => {
    usersService.getMyProfile.mockRejectedValueOnce(new ApiError("down", 500));
    renderWithClient(<AccountOverview />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Hi, Nour" })).toBeTruthy();
  });
});

describe("ProfileDetails editing", () => {
  it("prefills the editable fields and keeps the sign-in phone read-only", async () => {
    const edit = await openEditor();
    expect((edit.getByLabelText("Full name") as HTMLInputElement).value).toBe("Nour Hassan");
    expect((edit.getByLabelText("Email (optional)") as HTMLInputElement).value).toBe("nour@example.com");
    const phone = edit.getByLabelText("Mobile number") as HTMLInputElement;
    expect(phone.disabled).toBe(true);
    expect(phone.readOnly).toBe(true);
    expect(phone.value.replace(/\D/g, "")).toContain("1000000011");
  });

  it("shows inline errors and does not call the backend for invalid input", async () => {
    const edit = await openEditor();
    fireEvent.change(edit.getByLabelText("Full name"), { target: { value: "N" } });
    fireEvent.change(edit.getByLabelText("Email (optional)"), { target: { value: "nour@" } });
    fireEvent.click(edit.getByRole("button", { name: "Save changes" }));

    expect(await edit.findByText("Enter a valid email address, e.g. name@example.com")).toBeTruthy();
    expect(edit.getByLabelText("Full name").getAttribute("aria-invalid")).toBe("true");
    expect(edit.getByLabelText("Email (optional)").getAttribute("aria-invalid")).toBe("true");
    expect(usersService.updateMyProfile).not.toHaveBeenCalled();
  });

  it("closes without a request when nothing changed", async () => {
    const edit = await openEditor();
    fireEvent.click(edit.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Edit personal details" })).toBeNull());
    expect(usersService.updateMyProfile).not.toHaveBeenCalled();
    expect(screen.getByText("No changes to save.")).toBeTruthy();
  });

  it("saves only changed fields once, then refreshes the profile, header name and view", async () => {
    let resolve: (profile: CustomerProfile) => void = () => {};
    usersService.updateMyProfile.mockImplementation(() => new Promise<CustomerProfile>((done) => (resolve = done)));
    renderWithClient(<AccountOverview />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit profile" }));
    const edit = form();

    fireEvent.change(edit.getByLabelText("Full name"), { target: { value: "  Nour Ali  " } });
    fireEvent.change(edit.getByLabelText("Gender (optional)"), { target: { value: "FEMALE" } });
    fireEvent.change(edit.getByLabelText("Date of birth (optional)"), { target: { value: "1995-04-12" } });
    fireEvent.click(edit.getByRole("button", { name: "Save changes" }));

    const saving = await edit.findByRole("button", { name: "Saving…" });
    expect(saving.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(saving);
    expect(usersService.updateMyProfile).toHaveBeenCalledTimes(1);
    expect(usersService.updateMyProfile).toHaveBeenCalledWith({ fullName: "Nour Ali", gender: "FEMALE", dateOfBirth: "1995-04-12" });

    resolve(customerProfile({ fullName: "Nour Ali", email: "nour@example.com", gender: "FEMALE", dateOfBirth: "1995-04-12" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Edit personal details" })).toBeNull());
    expect(details().getByText("Nour Ali")).toBeTruthy();
    expect(details().getByText("Female")).toBeTruthy();
    expect(details().getByText("April 12, 1995")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Hi, Nour" })).toBeTruthy();
    expect(useAuthStore.getState().user?.fullName).toBe("Nour Ali");
    expect(toast.success).toHaveBeenCalledWith("Profile updated", { description: "Your details were saved." });
  });

  it("clears an email by sending null", async () => {
    usersService.updateMyProfile.mockResolvedValue(customerProfile({ email: null }));
    const edit = await openEditor();
    fireEvent.change(edit.getByLabelText("Email (optional)"), { target: { value: "" } });
    fireEvent.click(edit.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(usersService.updateMyProfile).toHaveBeenCalledWith({ email: null }));
  });

  it("shows a taken email under the email field and keeps the form open", async () => {
    usersService.updateMyProfile.mockRejectedValue(new ApiError("Email already in use", 409, "CONFLICT"));
    const { client } = renderWithClient(<AccountOverview />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit profile" }));
    const edit = form();
    fireEvent.change(edit.getByLabelText("Email (optional)"), { target: { value: "taken@example.com" } });
    fireEvent.click(edit.getByRole("button", { name: "Save changes" }));

    expect(await edit.findAllByText("This email is already used by another account.")).toHaveLength(2);
    expect(edit.getByLabelText("Email (optional)").getAttribute("aria-invalid")).toBe("true");
    expect(client.getQueryData<CustomerProfile>(queryKeys.customer.profile())?.email).toBe("nour@example.com");
    expect(useAuthStore.getState().user?.email).toBe("nour@example.com");
  });

  it("cancels back to the saved details", async () => {
    const edit = await openEditor();
    fireEvent.change(edit.getByLabelText("Full name"), { target: { value: "Someone Else" } });
    fireEvent.click(edit.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form", { name: "Edit personal details" })).toBeNull();
    expect(details().getByText("Nour Hassan")).toBeTruthy();
  });
});
