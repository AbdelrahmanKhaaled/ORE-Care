"use client";

import { CalendarIcon, MailIcon, MapPinIcon, PhoneIcon, ShieldAlertIcon, ShieldCheckIcon, SparklesIcon } from "lucide-react";
import { SlideOver } from "@/design-system/components/modals";
import { StatusBadge } from "@/design-system/components/badges";
import { BrandButton } from "@/design-system/components/buttons";
import { SkeletonList } from "@/components/ui/loading";
import { ApiErrorState } from "@/components/ui/errors";
import { formatDate, formatMoney, formatTime, humanizeEnum } from "@/lib/format";
import { useUserDetail, useUpdateUserStatus } from "../hooks/use-users";

interface UserDetailSheetProps {
  userId: string | null;
  onClose: () => void;
}

export function UserDetailSheet({ userId, onClose }: UserDetailSheetProps) {
  const { data: user, isPending, error, refetch, isFetching } = useUserDetail(userId);
  const updateStatusMutation = useUpdateUserStatus();

  if (!userId) return null;

  function handleToggleStatus() {
    if (!user) return;
    updateStatusMutation.mutate({ id: user.id, status: user.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" });
  }

  return (
    <SlideOver
      isOpen={Boolean(userId)}
      onClose={onClose}
      title={user ? user.fullName : "User profile"}
      description={user ? humanizeEnum(user.role) : isPending ? "Loading user details…" : undefined}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          {user?.role === "CUSTOMER" ? (
            <BrandButton
              variant={user.status === "ACTIVE" ? "dangerOutline" : "primary"}
              size="sm"
              onClick={handleToggleStatus}
              isLoading={updateStatusMutation.isPending}
              leftIcon={
                user.status === "ACTIVE" ? (
                  <ShieldAlertIcon className="size-3.5" />
                ) : (
                  <ShieldCheckIcon className="size-3.5" />
                )
              }
            >
              {user.status === "ACTIVE" ? "Suspend account" : "Activate account"}
            </BrandButton>
          ) : (
            <span />
          )}
          <BrandButton variant="outline" size="xs" onClick={onClose}>
            Close
          </BrandButton>
        </div>
      }
    >
      {isPending ? (
        <SkeletonList rows={4} />
      ) : error || !user ? (
        <ApiErrorState
          error={error}
          resource="this user"
          onRetry={() => refetch()}
          isRetrying={isFetching}
          compact
        />
      ) : (
        <div className="space-y-6 text-xs">
          <div className="flex items-center justify-between rounded-xl border border-border bg-muted/40 p-4">
            <div>
              <span className="block text-[11px] text-muted-foreground">Account status</span>
              <StatusBadge variant={user.status === "ACTIVE" ? "active" : "suspended"} className="mt-1">
                {humanizeEnum(user.status)}
              </StatusBadge>
            </div>
            <div className="text-right">
              <span className="block text-[11px] text-muted-foreground">Member since</span>
              <span className="font-medium text-foreground">{formatDate(user.createdAt)}</span>
            </div>
          </div>

          <section className="space-y-3" aria-labelledby="user-contact-heading">
            <h3 id="user-contact-heading" className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Contact
            </h3>
            <dl className="space-y-2.5 rounded-xl border border-border bg-card p-3.5">
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <PhoneIcon className="size-3.5 text-primary" aria-hidden="true" /> Phone
                </dt>
                <dd className="font-mono font-semibold text-foreground" dir="ltr">
                  {user.phoneE164}
                  {user.phoneVerifiedAt ? (
                    <span className="ms-1.5 font-sans text-[10px] font-medium text-emerald-700 dark:text-emerald-400">Verified</span>
                  ) : null}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <MailIcon className="size-3.5 text-primary" aria-hidden="true" /> Email
                </dt>
                <dd className="truncate font-medium text-foreground">{user.email ?? "Not provided"}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <CalendarIcon className="size-3.5 text-primary" aria-hidden="true" /> Last login
                </dt>
                <dd className="font-medium text-foreground">
                  {user.lastLoginAt ? `${formatDate(user.lastLoginAt)} · ${formatTime(user.lastLoginAt)}` : "Never"}
                </dd>
              </div>
            </dl>
          </section>

          <section className="space-y-3" aria-labelledby="user-activity-heading">
            <h3 id="user-activity-heading" className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Activity
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-border bg-card p-3">
                <span className="block text-[11px] text-muted-foreground">Orders placed</span>
                <span className="mt-0.5 block text-lg font-bold tabular-nums text-foreground">{user.orderCount}</span>
                <span className="text-[10px] text-muted-foreground">{user.orderStats.completedOrders} completed</span>
              </div>
              <div className="rounded-xl border border-border bg-card p-3">
                <span className="block text-[11px] text-muted-foreground">Lifetime spend</span>
                <span className="mt-0.5 block text-lg font-bold tabular-nums text-primary">
                  {formatMoney(user.orderStats.totalSpent)}
                </span>
                <span className="text-[10px] text-muted-foreground">Completed orders only</span>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-border bg-card p-3.5">
              <div className="flex items-center gap-2">
                <div className="flex size-7 items-center justify-center rounded-lg bg-[#8B5CF6]/15 text-[#6D28D9] dark:text-[#C4B5FD]">
                  <SparklesIcon className="size-4" aria-hidden="true" />
                </div>
                <div>
                  <div className="font-semibold text-foreground">Skin profile</div>
                  <div className="text-[11px] text-muted-foreground">
                    {user.hasSkinProfile ? "Completed" : "Not completed yet"}
                  </div>
                </div>
              </div>
              <StatusBadge variant={user.hasSkinProfile ? "active" : "draft"} dot={false}>
                {user.hasSkinProfile ? "Active" : "None"}
              </StatusBadge>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-3.5">
              <div className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <MapPinIcon className="size-4" aria-hidden="true" />
              </div>
              <div>
                <div className="font-semibold text-foreground">Saved addresses</div>
                <div className="text-[11px] text-muted-foreground">
                  {user.addressCount} {user.addressCount === 1 ? "address" : "addresses"} on file
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </SlideOver>
  );
}
