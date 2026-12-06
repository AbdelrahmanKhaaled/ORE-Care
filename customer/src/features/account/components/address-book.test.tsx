import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { address, deliveryCities, workAddress } from "@/test/checkout-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { Address } from "@/types/address";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/account/addresses" }));

const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
vi.mock("sonner", () => ({ toast }));

const addressService = {
  getAddresses: vi.fn(),
  createAddress: vi.fn(),
  updateAddress: vi.fn(),
  deleteAddress: vi.fn(),
  setDefaultAddress: vi.fn(),
  getDeliveryAreas: vi.fn(),
};
vi.mock("@/services/address.service", () => addressService);

const { AddressBook, addressActionError } = await import("@/features/account/components/address-book");

const card = (label: string) => within(screen.getByRole("article", { name: label }));
const dialog = () => within(screen.getByRole("alertdialog"));

let saved: Address[];

beforeEach(() => {
  Object.values(addressService).forEach((fn) => fn.mockReset());
  Object.values(toast).forEach((fn) => fn.mockReset());
  saved = [address(), workAddress()];
  addressService.getAddresses.mockImplementation(async () => saved);
  addressService.getDeliveryAreas.mockResolvedValue(deliveryCities);
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
});

afterEach(cleanup);

describe("AddressBook list", () => {
  it("lists saved addresses with the default first and its delivery area", async () => {
    renderWithClient(<AddressBook />);
    expect(screen.getByRole("heading", { level: 1, name: "Delivery addresses" })).toBeTruthy();
    expect(screen.getByRole("status", { name: "Loading your addresses" })).toBeTruthy();

    await screen.findByRole("article", { name: "Home" });
    const home = card("Home");
    expect(home.getByText("Default address")).toBeTruthy();
    expect(home.getByText("Nasr City, Cairo")).toBeTruthy();
    expect(home.getByText("Chosen first at checkout")).toBeTruthy();
    expect(home.queryByRole("button", { name: /as default address/ })).toBeNull();

    const work = card("Work");
    expect(work.queryByText("Default address")).toBeNull();
    expect(work.getByText("Maadi, Cairo")).toBeTruthy();
    expect(work.getByRole("button", { name: "Set Work as default address" })).toBeTruthy();
    expect(screen.getByText(/^2 saved addresses\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "My account" }).getAttribute("href")).toBe("/account");
  });

  it("warns about an address outside the delivery areas", async () => {
    saved = [address({ area: { id: "area-far", name: "New Capital", cityId: "city-cairo", cityName: "Cairo", isDeliverable: false } })];
    renderWithClient(<AddressBook />);
    expect(await screen.findByText("We don't deliver to this area right now.")).toBeTruthy();
  });

  it("shows an empty state, and a retry when loading fails", async () => {
    addressService.getAddresses.mockRejectedValueOnce(new ApiError("down", 500));
    renderWithClient(<AddressBook />);
    expect(await screen.findByRole("heading", { name: "Your addresses didn't load" })).toBeTruthy();
    saved = [];
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "No saved addresses yet" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add new address" })).toBeTruthy();
  });
});

describe("AddressBook add and edit", () => {
  it("adds an address through the checkout address form and refreshes the list", async () => {
    saved = [];
    const created = address({ id: "addr-new", isDefault: true });
    addressService.createAddress.mockImplementation(async () => {
      saved = [created];
      return created;
    });
    renderWithClient(<AddressBook />);
    fireEvent.click(await screen.findByRole("button", { name: "Add new address" }));
    const form = within(await screen.findByRole("form", { name: "Add a new address" }));
    expect(screen.getByRole("heading", { level: 2, name: "Add a new address" })).toBeTruthy();
    await form.findByLabelText("City");

    fireEvent.click(form.getByRole("button", { name: "Save address" }));
    expect(await form.findByText("Enter the street (at least 2 characters)")).toBeTruthy();
    expect(addressService.createAddress).not.toHaveBeenCalled();

    fireEvent.change(form.getByLabelText("City"), { target: { value: "Cairo" } });
    fireEvent.change(form.getByLabelText("Area"), { target: { value: "Nasr City" } });
    fireEvent.change(form.getByLabelText("Street address"), { target: { value: "Abbas El Akkad" } });
    fireEvent.change(form.getByLabelText("Building"), { target: { value: "15" } });
    fireEvent.change(form.getByLabelText("Short Address (SPL)"), { target: { value: "abcd1234" } });
    fireEvent.click(form.getByRole("button", { name: "Save address" }));

    await waitFor(() =>
      expect(addressService.createAddress).toHaveBeenCalledWith(
        expect.objectContaining({ cityName: "Cairo", areaName: "Nasr City", street: "Abbas El Akkad" }),
      ),
    );
    expect(await screen.findByRole("article", { name: "Home" })).toBeTruthy();
    expect(screen.queryByRole("form")).toBeNull();
    expect(toast.success).toHaveBeenCalledWith("Address added", expect.anything());
  });

  it("edits an address in place and keeps the default box locked on the default address", async () => {
    addressService.updateAddress.mockImplementation(async (id: string, input: Partial<Address>) => {
      saved = saved.map((item) => (item.id === id ? { ...item, ...input } : item));
      return saved.find((item) => item.id === id);
    });
    renderWithClient(<AddressBook />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit Home address" }));
    const form = within(await screen.findByRole("form", { name: "Edit address" }));
    await form.findByLabelText("City");
    const defaultBox = form.getByLabelText("This is your default address") as HTMLInputElement;
    expect(defaultBox.checked).toBe(true);
    expect(defaultBox.disabled).toBe(true);

    fireEvent.change(form.getByLabelText("Building"), { target: { value: "22" } });
    fireEvent.click(form.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(addressService.updateAddress).toHaveBeenCalledWith("addr-1", expect.objectContaining({ building: "22", isDefault: true })),
    );
    expect(await card("Home").findByText("Abbas El Akkad, Building 22, Floor 3, Apt 7")).toBeTruthy();
    expect(toast.success).toHaveBeenCalledWith("Address updated", expect.anything());
  });
});

describe("AddressBook default and delete", () => {
  it("makes another address the default once, then shows the server's order", async () => {
    let resolve: () => void = () => {};
    addressService.setDefaultAddress.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = () => {
            saved = [workAddress({ isDefault: true }), address({ isDefault: false })];
            done(saved[0]);
          };
        }),
    );
    renderWithClient(<AddressBook />);
    fireEvent.click(await screen.findByRole("button", { name: "Set Work as default address" }));
    const pending = card("Work").getByRole("button", { name: "Set Work as default address" });
    await waitFor(() => expect(pending.getAttribute("aria-busy")).toBe("true"));
    fireEvent.click(pending);
    expect(addressService.setDefaultAddress).toHaveBeenCalledTimes(1);
    expect(addressService.setDefaultAddress).toHaveBeenCalledWith("addr-2");

    resolve();
    await waitFor(() => expect(card("Work").getByText("Default address")).toBeTruthy());
    expect(card("Home").getByRole("button", { name: "Set Home as default address" })).toBeTruthy();
    expect(toast.success).toHaveBeenCalledWith("Default address updated", expect.anything());
  });

  it("confirms before deleting, deletes once, and notes the default moves", async () => {
    let resolve: () => void = () => {};
    addressService.deleteAddress.mockImplementation(
      () =>
        new Promise<void>((done) => {
          resolve = () => {
            saved = [workAddress({ isDefault: true })];
            done();
          };
        }),
    );
    renderWithClient(<AddressBook />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete Home address" }));
    expect(dialog().getByRole("heading", { name: "Delete this address?" })).toBeTruthy();
    expect(dialog().getByText(/Another saved address will become your default\./)).toBeTruthy();
    expect(addressService.deleteAddress).not.toHaveBeenCalled();

    fireEvent.click(dialog().getByRole("button", { name: "Delete address" }));
    const deleting = await dialog().findByRole("button", { name: "Deleting…" });
    fireEvent.click(deleting);
    expect(addressService.deleteAddress).toHaveBeenCalledTimes(1);
    expect(addressService.deleteAddress).toHaveBeenCalledWith("addr-1");

    resolve();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(screen.queryByRole("article", { name: "Home" })).toBeNull());
    expect(card("Work").getByText("Default address")).toBeTruthy();
    expect(toast.success).toHaveBeenCalledWith("Address deleted", expect.anything());
  });

  it("keeps the address when the customer backs out", async () => {
    renderWithClient(<AddressBook />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete Work address" }));
    expect(dialog().queryByText(/become your default/)).toBeNull();
    fireEvent.click(dialog().getByRole("button", { name: "Keep address" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(addressService.deleteAddress).not.toHaveBeenCalled();
  });

  it("refreshes the list when the address was already removed elsewhere", async () => {
    addressService.deleteAddress.mockImplementation(async () => {
      saved = [address()];
      throw new ApiError("Address not found", 404, "NOT_FOUND");
    });
    renderWithClient(<AddressBook />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete Work address" }));
    fireEvent.click(dialog().getByRole("button", { name: "Delete address" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(screen.queryByRole("article", { name: "Work" })).toBeNull());
    expect(toast.error).toHaveBeenCalledWith("This address was already removed. Your list has been refreshed.");
  });

  it("keeps the dialog open with an error when deleting fails", async () => {
    addressService.deleteAddress.mockRejectedValue(new ApiError("down", 500));
    renderWithClient(<AddressBook />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete Work address" }));
    fireEvent.click(dialog().getByRole("button", { name: "Delete address" }));
    expect(await dialog().findByText("We couldn't delete this address. Please try again.")).toBeTruthy();
    expect(card("Work")).toBeTruthy();
  });
});

describe("addressActionError", () => {
  it("explains each failure", () => {
    expect(addressActionError(new ApiError("x", 403), "delete")).toBe("You can't change this address.");
    expect(addressActionError(new ApiError("x", 0), "default")).toContain("couldn't reach");
    expect(addressActionError(new Error("x"), "default")).toBe("We couldn't change your default address. Please try again.");
  });
});
