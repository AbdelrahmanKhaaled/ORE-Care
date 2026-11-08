import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { HeroSlider } from "@/features/home/components/hero-slider";
import { DEFAULT_HOME_BANNER } from "@/features/home/lib/home-banners";
import type { HomeBanner } from "@/types/banner";

beforeAll(() => {
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
});

afterEach(cleanup);

function banner(overrides: Partial<HomeBanner>): HomeBanner {
  return {
    id: "b1",
    subheading: null,
    heading: null,
    description: null,
    imageUrl: null,
    highlights: [],
    ctaLabel: null,
    ctaUrl: null,
    secondaryCtaLabel: null,
    secondaryCtaUrl: null,
    ...overrides,
  };
}

const slideGroups = () => screen.getAllByRole("group", { hidden: true });
const visibleSlide = () => slideGroups().find((slide) => slide.getAttribute("aria-hidden") !== "true");

describe("HeroSlider", () => {
  it("renders the default slide with its highlighted heading line and both calls to action, without controls", () => {
    render(<HeroSlider slides={[DEFAULT_HOME_BANNER]} />);

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("Your PersonalAI Beauty Assistant");
    expect(heading.lastElementChild?.className).toContain("text-brand-600");
    expect(screen.getByRole("link", { name: /Start Your Beauty Journey/ }).getAttribute("href")).toBe("/account/skin-analysis");
    expect(screen.getByRole("link", { name: "Take a Skin Quiz" })).toBeTruthy();
    expect(screen.getByText("AI Skin Analysis")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next slide" })).toBeNull();
  });

  it("shows only the fields a banner has and opens external links in a new tab", () => {
    render(
      <HeroSlider
        slides={[banner({ subheading: "Limited edition", ctaLabel: "Shop the drop", ctaUrl: "https://shop.example.com/drop" })]}
      />,
    );

    expect(screen.getByText("Limited edition")).toBeTruthy();
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
    const cta = screen.getByRole("link", { name: /Shop the drop/ });
    expect(cta.getAttribute("target")).toBe("_blank");
    expect(cta.getAttribute("rel")).toContain("noopener");
  });

  it("moves between slides with the arrows, the progress bars and the keyboard", () => {
    const slides = [
      banner({ id: "a", heading: "First slide" }),
      banner({ id: "b", heading: "Second slide" }),
      banner({ id: "c", heading: "Third slide" }),
    ];
    render(<HeroSlider slides={slides} />);

    expect(visibleSlide()?.textContent).toContain("First slide");
    expect(screen.getByText("/ 03", { exact: false })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Next slide" }));
    expect(visibleSlide()?.textContent).toContain("Second slide");

    fireEvent.click(screen.getByRole("button", { name: "Show slide 3" }));
    expect(visibleSlide()?.textContent).toContain("Third slide");
    expect(screen.getByRole("button", { name: "Show slide 3" }).getAttribute("aria-current")).toBe("true");

    fireEvent.keyDown(visibleSlide()!, { key: "ArrowRight" });
    expect(visibleSlide()?.textContent).toContain("First slide");

    fireEvent.click(screen.getByRole("button", { name: "Previous slide" }));
    expect(visibleSlide()?.textContent).toContain("Third slide");
  });

  it("advances when a slide's progress bar finishes and supports swiping", () => {
    render(<HeroSlider slides={[banner({ id: "a", heading: "One" }), banner({ id: "b", heading: "Two" })]} />);

    const bar = screen.getByRole("button", { name: "Show slide 1" }).querySelector(".animate-hero-progress");
    expect(bar).toBeTruthy();
    // jsdom has no AnimationEvent, so React listens for the prefixed name and the animation name is attached by hand.
    act(() => {
      bar!.dispatchEvent(Object.assign(new Event("webkitAnimationEnd", { bubbles: true }), { animationName: "hero-progress" }));
    });
    expect(visibleSlide()?.textContent).toContain("Two");

    const track = visibleSlide()!.parentElement!;
    fireEvent.touchStart(track, { touches: [{ clientX: 300 }] });
    fireEvent.touchEnd(track, { changedTouches: [{ clientX: 120 }] });
    expect(visibleSlide()?.textContent).toContain("One");
  });
});
