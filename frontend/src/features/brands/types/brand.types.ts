export type BrandStatusFilter = "" | "active" | "inactive";

export interface BrandFilterValues {
  search: string;
  status: BrandStatusFilter;
}
