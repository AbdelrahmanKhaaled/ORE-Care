"use client";

import type { ReactNode } from "react";
import { ChevronRightIcon } from "lucide-react";
import { SlideOver } from "@/design-system/components/modals";
import { ImagePreview } from "@/components/shared/image-url-field";
import { formatDate, formatDateTime } from "@/lib/format";
import type { CategoryItem } from "@/types/admin";
import { useAllCategories } from "../hooks/use-categories";
import { getCategoryPath } from "../utils/category-tree";
import { CategoryStatusBadge } from "./category-table";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

export function CategoryDetailSheet({ category, onClose }: { category: CategoryItem | null; onClose: () => void }) {
  const allCategories = useAllCategories();
  const all = allCategories.data ?? [];
  const path = category ? getCategoryPath(all, category) : [];
  const children = category ? all.filter((c) => c.parentId === category.id) : [];

  return (
    <SlideOver
      isOpen={Boolean(category)}
      onClose={onClose}
      title={category?.name ?? "Category"}
      description={category ? `/${category.slug}` : undefined}
    >
      {category ? (
        <div className="flex flex-col gap-6 text-xs">
          <ImagePreview src={category.imageUrl} alt={category.name} className="aspect-[16/9] w-full rounded-xl" />

          <div className="flex flex-wrap items-center gap-2">
            <CategoryStatusBadge isActive={category.isActive} />
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
              {category.productCount} {category.productCount === 1 ? "product" : "products"}
            </span>
          </div>

          <Section title="Location">
            <nav aria-label="Category path" className="flex flex-wrap items-center gap-1 text-foreground">
              <span className="text-muted-foreground">Catalog</span>
              {[...path, category.name].map((name, index, list) => (
                <span key={`${name}-${index}`} className="inline-flex items-center gap-1">
                  <ChevronRightIcon className="size-3 text-muted-foreground" aria-hidden="true" />
                  <span className={index === list.length - 1 ? "font-semibold" : undefined}>{name}</span>
                </span>
              ))}
            </nav>
          </Section>

          <Section title="Description">
            <p className="whitespace-pre-line text-foreground">{category.description || "No description."}</p>
          </Section>

          <Section title={`Sub-categories (${category.childCount})`}>
            {category.childCount === 0 ? (
              <p className="text-muted-foreground">No sub-categories.</p>
            ) : allCategories.isPending ? (
              <p className="text-muted-foreground">Loading…</p>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {children.map((child) => (
                  <li
                    key={child.id}
                    className="inline-flex rounded-full border border-border px-2.5 py-0.5 text-[11px] font-medium text-foreground"
                  >
                    {child.name}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Record">
            <dl className="grid grid-cols-2 gap-2 text-[11px]">
              <dt className="text-muted-foreground">ERP id</dt>
              <dd className="break-all font-mono text-foreground">{category.erpExternalId ?? "Local only"}</dd>
              <dt className="text-muted-foreground">ERP code</dt>
              <dd className="font-mono text-foreground">{category.erpCode ?? "—"}</dd>
              <dt className="text-muted-foreground">Name (English)</dt>
              <dd className="text-foreground">{category.nameEn ?? "—"}</dd>
              <dt className="text-muted-foreground">Name (Arabic)</dt>
              <dd dir="rtl" className="text-start text-foreground">{category.nameAr ?? "—"}</dd>
              <dt className="text-muted-foreground">Slug</dt>
              <dd className="truncate font-mono text-foreground">{category.slug}</dd>
              <dt className="text-muted-foreground">ERP updated</dt>
              <dd className="text-foreground">{formatDateTime(category.erpUpdatedAt)}</dd>
              <dt className="text-muted-foreground">Display order</dt>
              <dd className="text-foreground">{category.sortOrder}</dd>
              <dt className="text-muted-foreground">Created</dt>
              <dd className="text-foreground">{formatDate(category.createdAt)}</dd>
              <dt className="text-muted-foreground">Last updated</dt>
              <dd className="text-foreground">{formatDate(category.updatedAt)}</dd>
            </dl>
          </Section>
        </div>
      ) : null}
    </SlideOver>
  );
}
