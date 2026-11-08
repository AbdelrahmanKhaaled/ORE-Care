import { describe, expect, it } from "vitest";
import type { BannerItem } from "@/types/admin";
import { bannerFormSchema } from "../schemas/banner.schema";
import { bannerTitle, bannerToFormValues, emptyBannerForm, toBannerPayload } from "./banner-form";

const banner: BannerItem = {
  id: "b1",
  subheading: "Beauty powered by AI",
  heading: "Your Personal\nAI Beauty Assistant",
  description: null,
  imageUrl: "https://api.example.com/uploads/images/hero.png",
  highlights: [{ title: "AI Skin Analysis", text: null, icon: "scan-face" }],
  ctaLabel: "Start",
  ctaUrl: "/account/skin-analysis",
  secondaryCtaLabel: null,
  secondaryCtaUrl: null,
  placement: "HOME_CAROUSEL",
  sortOrder: 0,
  startsAt: null,
  endsAt: null,
  isActive: true,
  status: "LIVE",
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
};

describe("banner form", () => {
  it("round-trips a banner and sends empty fields as null", () => {
    const values = bannerToFormValues(banner);
    expect(values.highlights).toEqual([{ title: "AI Skin Analysis", text: "", icon: "scan-face" }]);

    const payload = toBannerPayload({ ...values, heading: "Your Personal\r\nAI Beauty Assistant  " });
    expect(payload).toMatchObject({
      heading: "Your Personal\nAI Beauty Assistant",
      description: null,
      secondaryCtaLabel: null,
      highlights: [{ title: "AI Skin Analysis", text: null, icon: "scan-face" }],
      startsAt: null,
    });
  });

  it("requires some content, complete buttons, safe links and a valid schedule", () => {
    const issues = (values: Partial<ReturnType<typeof emptyBannerForm>>) => {
      const result = bannerFormSchema.safeParse({ ...emptyBannerForm(), ...values });
      return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
    };

    expect(issues({})).toEqual(["heading"]);
    expect(issues({ imageUrl: "https://cdn.example.com/a.png" })).toEqual([]);
    expect(issues({ heading: "Hi", ctaLabel: "Shop" })).toEqual(["ctaUrl"]);
    expect(issues({ heading: "Hi", ctaLabel: "Shop", ctaUrl: "javascript:alert(1)" })).toEqual(["ctaUrl"]);
    expect(issues({ heading: "Hi", ctaLabel: "Shop", ctaUrl: "/#offers" })).toEqual([]);
    expect(issues({ heading: "Hi", startsAt: "2026-10-10T10:00", endsAt: "2026-10-01T10:00" })).toEqual(["endsAt"]);
    expect(issues({ heading: "Hi", highlights: [{ title: " ", text: "", icon: "" }] })).toEqual(["highlights.0.title"]);
  });

  it("names a banner by its heading, then its subheading", () => {
    expect(bannerTitle(banner)).toBe("Your Personal AI Beauty Assistant");
    expect(bannerTitle({ heading: null, subheading: "Sale" })).toBe("Sale");
    expect(bannerTitle({ heading: null, subheading: null })).toBe("Untitled banner");
  });
});
