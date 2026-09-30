"use client";

import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { buttonVariants } from "@/design-system/components/buttons";
import { useCategoryDetail } from "../hooks/use-categories";
import { CategoryForm } from "./category-form";

function BackLink() {
  return (
    <Link href="/categories" className={buttonVariants({ variant: "outline", size: "sm" })}>
      <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
      Back to categories
    </Link>
  );
}

export function CategoryCreateView() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog · Categories"
        title="Add category"
        description="Create a category and optionally place it under a parent category."
        actions={<BackLink />}
      />
      <CategoryForm />
    </div>
  );
}

export function CategoryEditView({ id }: { id: string }) {
  const { data: category, isPending, error, refetch, isFetching } = useCategoryDetail(id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog · Categories"
        title={category ? `Edit ${category.name}` : "Edit category"}
        description="Update details, image, hierarchy and visibility."
        actions={<BackLink />}
      />
      {isPending ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]" aria-busy="true">
          <div className="flex flex-col gap-6">
            <SkeletonCard className="h-72" />
            <SkeletonCard className="h-44" />
          </div>
          <div className="flex flex-col gap-6">
            <SkeletonCard className="h-44" />
            <SkeletonCard className="h-44" />
          </div>
        </div>
      ) : error ? (
        <ApiErrorState error={error} resource="category" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <CategoryForm key={category.updatedAt} category={category} />
      )}
    </div>
  );
}
