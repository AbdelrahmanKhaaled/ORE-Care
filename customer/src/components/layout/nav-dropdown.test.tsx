import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { NavDropdown } from "@/components/layout/nav-dropdown";
import { AI_BEAUTY_LINKS } from "@/config/navigation";

afterEach(cleanup);

describe("NavDropdown", () => {
  it("toggles with a click, lists its links and closes on Escape", () => {
    render(<NavDropdown label="AI Beauty" links={AI_BEAUTY_LINKS} />);
    const trigger = screen.getByRole("button", { name: "AI Beauty" });
    const panel = document.getElementById(trigger.getAttribute("aria-controls") ?? "")!;
    expect(panel.hidden).toBe(true);

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("link", { name: /AI Skin Analysis/ }).getAttribute("href")).toBe("/account/skin-analysis");
    expect(screen.getByRole("link", { name: /Skin Quiz/ }).getAttribute("href")).toBe("/account/skin-profile");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });
});
