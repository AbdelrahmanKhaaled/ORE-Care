import type { BrandInput } from "@/services/api/catalog.api";
import type { BrandItem } from "@/types/admin";
import type { BrandFormValues } from "../types/brand.types";

export function emptyBrandForm(): BrandFormValues {
  return {
    name: "",
    slug: "",
    tagline: "",
    description: "",
    logoUrl: "",
    bannerUrl: "",
    isActive: true,
    sortOrder: "0",
  };
}

export function brandToFormValues(brand: BrandItem): BrandFormValues {
  return {
    name: brand.name,
    slug: brand.slug,
    tagline: brand.tagline ?? "",
    description: brand.description ?? "",
    logoUrl: brand.logoUrl ?? "",
    bannerUrl: brand.bannerUrl ?? "",
    isActive: brand.isActive,
    sortOrder: String(brand.sortOrder),
  };
}

export function toBrandPayload(values: BrandFormValues): BrandInput {
  return {
    name: values.name.trim(),
    ...(values.slug.trim() ? { slug: values.slug.trim() } : {}),
    tagline: values.tagline.trim() || null,
    description: values.description.trim() || null,
    logoUrl: values.logoUrl.trim() || null,
    bannerUrl: values.bannerUrl.trim() || null,
    isActive: values.isActive,
    sortOrder: Number(values.sortOrder),
  };
}
