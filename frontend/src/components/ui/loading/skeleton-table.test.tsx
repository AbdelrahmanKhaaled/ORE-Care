import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SkeletonTableRows } from "./skeleton-table";

afterEach(cleanup);

describe("SkeletonTableRows", () => {
  it("marks the first load of a table as busy for assistive technology", () => {
    render(
      <table>
        <SkeletonTableRows cols={3} rows={2} />
      </table>
    );

    const placeholder = screen.getByRole("rowgroup", { name: "Loading rows" });
    expect(placeholder.getAttribute("aria-busy")).toBe("true");
    expect(placeholder.hasAttribute("aria-hidden")).toBe(false);
    expect(placeholder.querySelectorAll("tr")).toHaveLength(2);
  });
});
