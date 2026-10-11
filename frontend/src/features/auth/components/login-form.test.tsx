import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { LoginForm } from "./login-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/services/auth.service", () => ({ loginAdmin: vi.fn() }));

afterEach(cleanup);

describe("<LoginForm>", () => {
  it("posts instead of using GET, so credentials never land in the URL", () => {
    const { container } = render(<LoginForm />);
    expect(container.querySelector("form")?.getAttribute("method")).toBe("post");
  });

  it("disables submit in the server HTML and enables it once hydrated", () => {
    const html = renderToString(<LoginForm />);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled/);

    render(<LoginForm />);
    expect((screen.getByRole("button", { name: "Sign in" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
