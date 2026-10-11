import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const notify = { notifyInfo: vi.fn() };
vi.mock("@/lib/notify", () => notify);

const { NewsletterForm } = await import("@/components/layout/newsletter-form");

afterEach(cleanup);

describe("NewsletterForm", () => {
  it("validates the email and consent, then says sign-up opens soon", () => {
    render(<NewsletterForm />);
    const submit = () => fireEvent.submit(screen.getByRole("form", { name: "Join our newsletter" }));

    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "not-an-email" } });
    submit();
    expect(screen.getByRole("alert").textContent).toBe("Enter a valid email address");

    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "sara@example.com" } });
    submit();
    expect(screen.getByRole("alert").textContent).toBe("Please agree to receive emails first");
    expect(notify.notifyInfo).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("checkbox"));
    submit();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(notify.notifyInfo).toHaveBeenCalledWith("Newsletter sign-up opens soon", expect.any(String));
  });
});
