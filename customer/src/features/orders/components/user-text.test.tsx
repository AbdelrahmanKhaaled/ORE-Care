import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

afterEach(cleanup);

import { LabelledUserText, startsRtl } from "./user-text";

describe("startsRtl", () => {
  it("detects Arabic/Hebrew by the first letter and ignores leading digits, punctuation and spaces", () => {
    expect(startsRtl("مرحبا بكم")).toBe(true);
    expect(startsRtl("  (١٢) شارع العليا")).toBe(true);
    expect(startsRtl("שלום")).toBe(true);
    expect(startsRtl("Hello مرحبا")).toBe(false);
    expect(startsRtl("12345")).toBe(false);
  });
});

describe("LabelledUserText", () => {
  it("keeps English notes inline and preserves line breaks", () => {
    render(<LabelledUserText label="Note:" text={"Line one\nLine two"} testId="t" />);
    const p = screen.getByTestId("t");
    expect(p.getAttribute("dir")).toBe("auto");
    expect(p.className).toContain("whitespace-pre-line");
    expect(p.querySelector("bdi")!.className).not.toContain("block");
    expect(p.textContent).toBe("Note: Line one\nLine two");
  });

  it("puts Arabic text in its own right-aligned block, direction resolved per block", () => {
    render(<LabelledUserText label="Note:" text={"مرحبا\nشكرا"} testId="t" />);
    const bdi = screen.getByTestId("t").querySelector("bdi")!;
    expect(bdi.getAttribute("dir")).toBe("auto");
    expect(bdi.className).toContain("block");
    expect(bdi.textContent).toBe("مرحبا\nشكرا");
  });
});
