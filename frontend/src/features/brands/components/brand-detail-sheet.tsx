"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { PencilIcon } from "lucide-react";
import { SlideOver } from "@/design-system/components/modals";
import { buttonVariants } from "@/design-system/components/buttons";
import { Can } from "@/components/shared/can";
import { ImagePreview } from "@/components/shared/image-url-field";
import { formatDate } from "@/lib/format";
import type { BrandItem } from "@/types/admin";
import { BrandStatusBadge } from "./brand-table";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

export function BrandDetailSheet({ brand, onClose }: { brand: BrandItem | null; onClose: () => void }) {
  return (
    <SlideOver
      isOpen={Boolean(brand)}
      onClose={onClose}
      title={brand?.name ?? "Brand"}
      description={brand ? `/${brand.slug}` : undefined}
      footer={
        brand ? (
          <Can permission="brands.update">
            <Link href={`/brands/${brand.id}`} className={buttonVariants({ variant: "primary", size: "sm" })}>
              <PencilIcon className="size-3.5" aria-hidden="true" />
              Edit brand
            </Link>
          </Can>
        ) : undefined
      }
    >
      {brand ? (
        <div className="flex flex-col gap-6 text-xs">
          <div className="overflow-hidden rounded-xl border border-border">
            <ImagePreview
              src={brand.bannerUrl}
              alt={`${brand.name} banner`}
              className="aspect-[3/1] w-full rounded-none border-0"
            />
            <div className="flex items-center gap-3 px-4 pb-4">
              <ImagePreview
                src={brand.logoUrl}
                alt={`${brand.name} logo`}
                fit="contain"
                className="-mt-6 size-14 rounded-xl border-2 border-card bg-white shadow-sm dark:bg-card"
              />
              <div className="min-w-0 pt-2">
                <p className="truncate font-serif text-sm font-semibold text-foreground">{brand.name}</p>
                {brand.tagline ? <p className="truncate text-[11px] italic text-muted-foreground">{brand.tagline}</p> : null}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <BrandStatusBadge isActive={brand.isActive} />
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
              {brand.productCount} {brand.productCount === 1 ? "product" : "products"}
            </span>
          </div>

          <Section title="Description">
            <p className="whitespace-pre-line text-foreground">{brand.description || "No description."}</p>
          </Section>

          <Section title="Record">
            <dl className="grid grid-cols-2 gap-2 text-[11px]">
              <dt className="text-muted-foreground">Display order</dt>
              <dd className="text-foreground">{brand.sortOrder}</dd>
              <dt className="text-muted-foreground">Created</dt>
              <dd className="text-foreground">{formatDate(brand.createdAt)}</dd>
              <dt className="text-muted-foreground">Last updated</dt>
              <dd className="text-foreground">{formatDate(brand.updatedAt)}</dd>
            </dl>
          </Section>
        </div>
      ) : null}
    </SlideOver>
  );
}
