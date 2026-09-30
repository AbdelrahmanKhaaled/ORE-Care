"use client";

import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { buttonVariants } from "@/design-system/components/buttons";
import { useBrandDetail } from "../hooks/use-brands";
import { BrandForm } from "./brand-form";

function BackLink() {
  return (
    <Link href="/brands" className={buttonVariants({ variant: "outline", size: "sm" })}>
      <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
      Back to brands
    </Link>
  );
}

export function BrandCreateView() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog · Brands"
        title="Add brand"
        description="Create a brand with its logo, banner and story."
        actions={<BackLink />}
      />
      <BrandForm />
    </div>
  );
}

export function BrandEditView({ id }: { id: string }) {
  const { data: brand, isPending, error, refetch, isFetching } = useBrandDetail(id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog · Brands"
        title={brand ? `Edit ${brand.name}` : "Edit brand"}
        description="Update brand details, imagery and visibility."
        actions={<BackLink />}
      />
      {isPending ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]" aria-busy="true">
          <div className="flex flex-col gap-6">
            <SkeletonCard className="h-80" />
            <SkeletonCard className="h-56" />
          </div>
          <div className="flex flex-col gap-6">
            <SkeletonCard className="h-44" />
            <SkeletonCard className="h-48" />
          </div>
        </div>
      ) : error ? (
        <ApiErrorState error={error} resource="brand" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <BrandForm key={brand.updatedAt} brand={brand} />
      )}
    </div>
  );
}
