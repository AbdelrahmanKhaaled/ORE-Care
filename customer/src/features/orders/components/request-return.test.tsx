import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { orderDetail } from "@/test/checkout-fixtures";
import { renderWithClient } from "@/test/utils";
import { RequestReturn } from "./request-return";

const service = vi.hoisted(() => ({ requestReturn: vi.fn() }));
vi.mock("@/services/order.service", () => service);
afterEach(cleanup);
beforeEach(() => { service.requestReturn.mockReset(); service.requestReturn.mockResolvedValue(undefined); });

describe("Request Return", () => {
  it("submits a reason for an eligible delivered order and prevents a second submission", async () => {
    const order = orderDetail({ status: "DELIVERED", canRequestReturn: true });
    renderWithClient(<RequestReturn order={order} />);
    fireEvent.click(screen.getByRole("button", { name: "Request Return" }));
    fireEvent.change(screen.getByLabelText("Return reason / notes"), { target: { value: "  Damaged item  " } });
    fireEvent.click(screen.getByRole("button", { name: "Submit return request" }));
    await waitFor(() => expect(service.requestReturn).toHaveBeenCalledExactlyOnceWith(order.id, "Damaged item"));
    expect(await screen.findByText("Return request submitted.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Submit return request" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("shows return status instead of another request button", () => {
    renderWithClient(<RequestReturn order={orderDetail({ status: "DELIVERED", returnRequest: {
      id: "return-1", status: "APPROVED", reason: "Damaged", reviewNote: "Accepted", createdAt: "2026-11-04T12:00:00Z",
    } })} />);
    expect(screen.getByText("APPROVED")).toBeTruthy(); expect(screen.queryByRole("button")).toBeNull();
  });
  it("requires verified shipment eligibility and hides the action before delivery", () => {
    const { unmount } = renderWithClient(<RequestReturn order={orderDetail({ status: "DELIVERED", canRequestReturn: false })} />);
    expect(screen.getByText(/original shipment information must be verified/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull(); unmount();
    renderWithClient(<RequestReturn order={orderDetail({ status: "PENDING" })} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("displays a server rejection and permits correction", async () => {
    service.requestReturn.mockRejectedValueOnce(new Error("Return already exists"));
    renderWithClient(<RequestReturn order={orderDetail({ status: "DELIVERED", canRequestReturn: true })} />);
    fireEvent.click(screen.getByRole("button", { name: "Request Return" }));
    fireEvent.change(screen.getByLabelText("Return reason / notes"), { target: { value: "Damaged item" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit return request" }));
    expect(await screen.findByText("Return already exists")).toBeTruthy();
  });
});
