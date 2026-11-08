import type { z } from "zod";
import type { bannerFormSchema } from "../schemas/banner.schema";

export type BannerFormValues = z.infer<typeof bannerFormSchema>;

export type BannerHighlightFormValue = BannerFormValues["highlights"][number];
