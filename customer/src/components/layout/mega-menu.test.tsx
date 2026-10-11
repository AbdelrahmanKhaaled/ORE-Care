import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { categories } from "@/test/catalog-fixtures";
import { renderWithClient } from "@/test/utils";

const catalog = { listCategories: vi.fn() };
vi.mock("@/services/catalog.service", () => catalog);

const { MegaMenu } = await import("@/components/layout/mega-menu");

beforeEach(() => {
  catalog.listCategories.mockReset();
  catalog.listCategories.mockResolvedValue(categories);
});

afterEach(cleanup);

function panel() {
  const trigger = screen.getByRole("button", { name: "Shop" });
  return { trigger, panel: document.getElementById(trigger.getAttribute("aria-controls") ?? "")! };
}

describe("MegaMenu", () => {
  it("toggles with a click and closes on Escape, returning focus to the trigger", () => {
    renderWithClient(<MegaMenu />);
    const { trigger, panel: content } = panel();
    expect(content.hidden).toBe(true);

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(content.hidden).toBe(false);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(content.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it("stays open when a mouse hover is followed by a click", () => {
    renderWithClient(<MegaMenu />);
    const { trigger, panel: content } = panel();

    fireEvent.pointerEnter(trigger.parentElement!, { pointerType: "mouse" });
    fireEvent.click(trigger);
    expect(content.hidden).toBe(false);
  });

  it("lists live categories and marks upcoming destinations as not yet available", async () => {
    renderWithClient(<MegaMenu />);
    fireEvent.click(panel().trigger);

    expect((await screen.findByRole("link", { name: "Serums" })).getAttribute("href")).toBe("/categories/serums");
    expect(screen.getByRole("link", { name: "All categories" }).getAttribute("href")).toBe("/categories");
    expect(screen.getByRole("link", { name: "All brands" }).getAttribute("href")).toBe("/brands");
    const upcoming = Array.from(document.querySelectorAll('[aria-disabled="true"]'), (node) => node.textContent);
    expect(upcoming).toContain("Beauty dealsSoon");
    expect(screen.queryByRole("link", { name: /Beauty deals/ })).toBeNull();
  });
});
