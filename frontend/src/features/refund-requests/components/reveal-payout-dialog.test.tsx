import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/types/api-error";

const reveal = vi.fn();
vi.mock("@/services/api/refund-requests.api", () => ({ revealPayoutDestination: (...a: unknown[]) => reveal(...a) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { RevealPayoutDialog } from "./reveal-payout-dialog";

afterEach(() => { cleanup(); reveal.mockReset(); });

describe("RevealPayoutDialog", () => {
  it("does not fetch anything until the operator confirms, then shows the destination once", async () => {
    reveal.mockResolvedValue({ payoutMethod: "IBAN", destination: "SA0380000000608010167519", payoutMask: "•••• 7519" });
    render(<RevealPayoutDialog requestId="r1" onClose={() => undefined} />);
    expect(reveal).not.toHaveBeenCalled();
    expect(screen.queryByText("SA0380000000608010167519")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Reveal and audit/ }));
    expect(await screen.findByText("SA0380000000608010167519")).toBeTruthy();
    expect(reveal).toHaveBeenCalledWith("r1");
  });

  it("explains a missing permission without showing anything", async () => {
    reveal.mockRejectedValue(new ApiError("Forbidden", 403, "FORBIDDEN"));
    render(<RevealPayoutDialog requestId="r1" onClose={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: /Reveal and audit/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/not authorised/);
  });

  it("tells the operator not to pay when the integrity check failed", async () => {
    reveal.mockRejectedValue(new ApiError("x", 500, "INTERNAL_ERROR", [], { reason: "PAYOUT_DECRYPTION_FAILED" }));
    render(<RevealPayoutDialog requestId="r1" onClose={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: /Reveal and audit/ }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Do not pay/));
  });
});
