"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  EyeIcon,
  EyeOffIcon,
  GalleryHorizontalEndIcon,
  InfoIcon,
  PencilIcon,
  PlusIcon,
  RotateCwIcon,
  Trash2Icon,
} from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Can, useCan } from "@/components/shared/can";
import { ApiErrorState, EmptyState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { StatusBadge } from "@/design-system/components/badges";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { SurfaceCard } from "@/design-system/components/cards";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { BannerItem } from "@/types/admin";
import { useDeleteBanner, useReorderBanners, useToggleBanner } from "../hooks/use-banner-mutations";
import { useBanners } from "../hooks/use-banners";
import { BANNER_STATUS_META, bannerTitle } from "../utils/banner-form";
import { BannerPreview } from "./banner-preview";

function CreateBannerLink() {
  return (
    <Can permission="banners.create">
      <Link href="/banners/create" className={buttonVariants({ variant: "primary", size: "sm" })}>
        <PlusIcon className="size-3.5" aria-hidden="true" />
        Add banner
      </Link>
    </Can>
  );
}

function scheduleLabel(banner: BannerItem): string {
  if (!banner.startsAt && !banner.endsAt) return "Always on";
  if (!banner.endsAt) return `From ${formatDate(banner.startsAt)}`;
  if (!banner.startsAt) return `Until ${formatDate(banner.endsAt)}`;
  return `${formatDate(banner.startsAt)} – ${formatDate(banner.endsAt)}`;
}

function BannerRow({
  banner,
  position,
  total,
  canUpdate,
  busy,
  onMove,
  onToggle,
  onDelete,
}: {
  banner: BannerItem;
  position: number;
  total: number;
  canUpdate: boolean;
  busy: boolean;
  onMove: (direction: -1 | 1) => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const status = BANNER_STATUS_META[banner.status];
  const title = bannerTitle(banner);

  return (
    <li>
      <SurfaceCard
        className={cn(
          "flex flex-col gap-4 p-4 sm:p-4 lg:flex-row lg:items-center",
          banner.status !== "LIVE" && "bg-muted/30",
        )}
      >
        <div className="flex items-center gap-3 lg:w-12 lg:flex-col lg:gap-1">
          <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary/10 font-mono text-xs font-bold text-primary">
            {String(position + 1).padStart(2, "0")}
          </span>
          {canUpdate ? (
            <div className="flex gap-1 lg:flex-col">
              <BrandButton variant="ghost" size="iconSm" onClick={() => onMove(-1)} disabled={busy || position === 0} title={`Move "${title}" up`}>
                <ArrowUpIcon className="size-3.5" aria-hidden="true" />
              </BrandButton>
              <BrandButton
                variant="ghost"
                size="iconSm"
                onClick={() => onMove(1)}
                disabled={busy || position === total - 1}
                title={`Move "${title}" down`}
              >
                <ArrowDownIcon className="size-3.5" aria-hidden="true" />
              </BrandButton>
            </div>
          ) : null}
        </div>

        <BannerPreview
          compact
          className="w-full shrink-0 lg:w-72"
          data={{
            subheading: banner.subheading ?? "",
            heading: banner.heading ?? "",
            description: banner.description ?? "",
            imageUrl: banner.imageUrl ?? "",
            highlights: [],
            ctaLabel: banner.ctaLabel ?? "",
            secondaryCtaLabel: banner.secondaryCtaLabel ?? "",
          }}
        />

        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-sm font-semibold text-foreground">{title}</h2>
            <StatusBadge variant={status.variant}>{status.label}</StatusBadge>
          </div>
          {banner.description ? <p className="line-clamp-2 text-xs text-muted-foreground">{banner.description}</p> : null}
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            <span>{scheduleLabel(banner)}</span>
            {banner.highlights.length ? <span>{banner.highlights.length} highlights</span> : null}
            {banner.ctaLabel ? <span>Button: {banner.ctaLabel}</span> : null}
          </p>
        </div>

        <div className="flex items-center gap-1.5 self-end lg:self-center">
          {canUpdate ? (
            <BrandButton
              variant="outline"
              size="iconSm"
              onClick={onToggle}
              disabled={busy}
              title={banner.isActive ? `Hide "${title}"` : `Show "${title}"`}
            >
              {banner.isActive ? <EyeOffIcon className="size-3.5" aria-hidden="true" /> : <EyeIcon className="size-3.5" aria-hidden="true" />}
            </BrandButton>
          ) : null}
          {canUpdate ? (
            <Link
              href={`/banners/${banner.id}`}
              className={buttonVariants({ variant: "outline", size: "iconSm" })}
              aria-label={`Edit "${title}"`}
              title={`Edit "${title}"`}
            >
              <PencilIcon className="size-3.5" aria-hidden="true" />
            </Link>
          ) : null}
          <Can permission="banners.delete">
            <BrandButton variant="dangerOutline" size="iconSm" onClick={onDelete} title={`Delete "${title}"`}>
              <Trash2Icon className="size-3.5" aria-hidden="true" />
            </BrandButton>
          </Can>
        </div>
      </SurfaceCard>
    </li>
  );
}

export function BannersView() {
  const { data, isPending, error, refetch, isFetching } = useBanners();
  const reorder = useReorderBanners();
  const toggle = useToggleBanner();
  const deleteMutation = useDeleteBanner();
  const canUpdate = useCan("banners.update");
  const [deleting, setDeleting] = React.useState<BannerItem | null>(null);

  const banners = data ?? [];
  const liveCount = banners.filter((banner) => banner.status === "LIVE").length;

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= banners.length) return;
    const ordered = [...banners];
    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
    reorder.mutate(ordered);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Storefront"
        title="Home Banners"
        description="The slides that rotate at the top of the home page, in the order shown here."
        actions={
          <>
            <BrandButton
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              isLoading={isFetching && !isPending}
              leftIcon={<RotateCwIcon className="size-3.5" />}
            >
              Refresh
            </BrandButton>
            <CreateBannerLink />
          </>
        }
      />

      <div className="flex items-start gap-2.5 rounded-xl border border-primary/20 bg-primary/[0.04] px-4 py-3 text-xs text-foreground">
        <InfoIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <p>
          {banners.length === 0
            ? "No banners yet, so the home page shows the default ORÈ CARE slide. Add a banner to replace it."
            : `${liveCount} of ${banners.length} ${banners.length === 1 ? "banner is" : "banners are"} live. Live banners change automatically every few seconds; changes reach the site within a minute.`}
        </p>
      </div>

      {error && !data ? (
        <ApiErrorState error={error} resource="banners" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading banners">
          {Array.from({ length: 3 }, (_, index) => (
            <SkeletonCard key={index} className="h-28" />
          ))}
        </div>
      ) : banners.length === 0 ? (
        <SurfaceCard>
          <EmptyState
            icon={GalleryHorizontalEndIcon}
            title="No banners yet"
            description="Create slides with a heading, image, highlights and buttons. Every field is optional."
            action={<CreateBannerLink />}
          />
        </SurfaceCard>
      ) : (
        <ol className="flex flex-col gap-3" aria-label="Banners in slide order">
          {banners.map((banner, index) => (
            <BannerRow
              key={banner.id}
              banner={banner}
              position={index}
              total={banners.length}
              canUpdate={canUpdate}
              busy={reorder.isPending || toggle.isPending}
              onMove={(direction) => move(index, direction)}
              onToggle={() => toggle.mutate({ id: banner.id, isActive: !banner.isActive })}
              onDelete={() => setDeleting(banner)}
            />
          ))}
        </ol>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete banner"
        description={`"${deleting ? bannerTitle(deleting) : "This banner"}" will be removed from the home page slider. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        pending={deleteMutation.isPending}
        onConfirm={() => {
          if (!deleting) return;
          deleteMutation.mutate(deleting.id, { onSettled: () => setDeleting(null) });
        }}
      />
    </div>
  );
}
