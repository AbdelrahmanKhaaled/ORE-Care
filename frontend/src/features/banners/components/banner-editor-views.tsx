"use client";

import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { buttonVariants } from "@/design-system/components/buttons";
import { useBannerDetail } from "../hooks/use-banners";
import { bannerTitle } from "../utils/banner-form";
import { BannerForm } from "./banner-form";

function BackLink() {
  return (
    <Link href="/banners" className={buttonVariants({ variant: "outline", size: "sm" })}>
      <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
      Back to banners
    </Link>
  );
}

export function BannerCreateView() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Storefront · Home Banners"
        title="Add banner"
        description="Create a new slide for the home page slider."
        actions={<BackLink />}
      />
      <BannerForm />
    </div>
  );
}

export function BannerEditView({ id }: { id: string }) {
  const { data: banner, isPending, error, refetch, isFetching } = useBannerDetail(id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Storefront · Home Banners"
        title={banner ? `Edit "${bannerTitle(banner)}"` : "Edit banner"}
        description="Update the slide's text, image, buttons and schedule."
        actions={<BackLink />}
      />
      {isPending ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]" aria-busy="true">
          <div className="flex flex-col gap-6">
            <SkeletonCard className="h-72" />
            <SkeletonCard className="h-44" />
          </div>
          <div className="flex flex-col gap-6">
            <SkeletonCard className="h-64" />
            <SkeletonCard className="h-48" />
          </div>
        </div>
      ) : error ? (
        <ApiErrorState error={error} resource="banner" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <BannerForm key={banner.updatedAt} banner={banner} />
      )}
    </div>
  );
}
