"use client";

import type { ReactNode } from "react";
import {
  BadgeCheckIcon,
  IdCardIcon,
  MessageSquareTextIcon,
  ShieldIcon,
  ShoppingBagIcon,
  SparklesIcon,
} from "lucide-react";
import { Can } from "@/components/shared/can";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { RatingBadge, StatusBadge } from "@/design-system/components/badges";
import { formatDate, formatMoney, formatTime, humanizeEnum } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { UserDetail } from "@/types/admin";
import { AGE_RANGE_LABEL, GENDER_LABEL, PREFERENCE_LABEL, formatRating } from "../utils/user-format";
import { RoleBadge, UserStatusBadge } from "./user-badges";
import { UserStatusAction } from "./user-status-action";

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 truncate text-xs font-medium text-foreground sm:text-right">{children}</dd>
    </div>
  );
}

function Stat({ label, value, hint, accent }: { label: string; value: ReactNode; hint?: string; accent?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-border/70 bg-muted/20 p-3">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span className={cn("truncate text-lg font-bold tabular-nums", accent ? "text-primary" : "text-foreground")}>
        {value}
      </span>
      {hint ? <span className="truncate text-[10px] text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

function dateTime(value: string | null, fallback = "Never"): string {
  return value ? `${formatDate(value)} · ${formatTime(value)}` : fallback;
}

export function UserProfileCard({ user }: { user: UserDetail }) {
  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading icon={IdCardIcon} title="Profile information" description="Contact details shared at sign-up" />
      <dl className="flex flex-col gap-3">
        <InfoRow label="Full name">{user.fullName}</InfoRow>
        <InfoRow label="Email">{user.email ?? <span className="italic text-muted-foreground">Not provided</span>}</InfoRow>
        <InfoRow label="Phone">
          <span className="inline-flex items-center gap-1.5">
            <span className="font-mono" dir="ltr">
              {user.phoneE164}
            </span>
            {user.phoneVerifiedAt ? (
              <BadgeCheckIcon className="size-3.5 text-emerald-600" aria-label="Verified" />
            ) : (
              <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">Unverified</span>
            )}
          </span>
        </InfoRow>
        <InfoRow label="Gender">
          {user.profile?.gender ? (GENDER_LABEL[user.profile.gender] ?? humanizeEnum(user.profile.gender)) : "—"}
        </InfoRow>
        <InfoRow label="Date of birth">{formatDate(user.profile?.dateOfBirth)}</InfoRow>
        <InfoRow label="Saved addresses">
          {user.addressCount} {user.addressCount === 1 ? "address" : "addresses"}
        </InfoRow>
      </dl>
    </SurfaceCard>
  );
}

export function UserAccountCard({ user }: { user: UserDetail }) {
  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading icon={ShieldIcon} tone="violet" title="Account" description="Role, access and sign-in activity" />
      <dl className="flex flex-col gap-3">
        <InfoRow label="Role">
          <RoleBadge role={user.role} />
        </InfoRow>
        <InfoRow label="Account status">
          <UserStatusBadge status={user.status} />
        </InfoRow>
        <InfoRow label="Registered">{dateTime(user.createdAt)}</InfoRow>
        <InfoRow label="Last sign-in">{dateTime(user.lastLoginAt)}</InfoRow>
        <InfoRow label="Phone verified">{dateTime(user.phoneVerifiedAt, "Not yet")}</InfoRow>
      </dl>
      <Can permission="users.update">
        <div className="border-t border-border/60 pt-3">
          <UserStatusAction user={user} />
        </div>
      </Can>
    </SurfaceCard>
  );
}

export function UserOrdersCard({ user }: { user: UserDetail }) {
  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading icon={ShoppingBagIcon} title="Orders" description="Purchase history on the storefront" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Orders placed" value={user.orderCount.toLocaleString()} />
        <Stat label="Completed" value={user.orderStats.completedOrders.toLocaleString()} hint="Delivered or picked up" />
        <Stat
          label="Lifetime spend"
          value={formatMoney(user.orderStats.totalSpent)}
          hint="Completed orders only"
          accent
        />
      </div>
    </SurfaceCard>
  );
}

export function UserSkinProfileCard({ user }: { user: UserDetail }) {
  const skin = user.skinProfile;

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading
        icon={SparklesIcon}
        tone="violet"
        title="Skin profile"
        description={skin ? `Updated ${formatDate(skin.updatedAt)}` : "From the skin questionnaire"}
        action={
          <StatusBadge variant={skin ? "active" : "draft"} dot={false}>
            {skin ? "Completed" : "Not completed"}
          </StatusBadge>
        }
      />
      {skin ? (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat label="Skin type" value={<span className="text-sm">{skin.skinType}</span>} />
            <Stat label="Age range" value={<span className="text-sm">{AGE_RANGE_LABEL[skin.ageRange]}</span>} />
            <Stat label="Preference" value={<span className="text-sm">{PREFERENCE_LABEL[skin.productPreference]}</span>} />
          </div>
          <ChipGroup label="Concerns" items={skin.concerns} tone="rose" />
          <ChipGroup label="Beauty goals" items={skin.goals} tone="violet" />
          {skin.latestAnalysis ? (
            <p className="rounded-lg bg-[#8B5CF6]/10 px-3 py-2 text-[11px] text-foreground/85">
              <span className="font-semibold">AI analysis: </span>
              {humanizeEnum(skin.latestAnalysis.status)}
              {skin.latestAnalysis.headlineGoal ? ` · Focus on ${skin.latestAnalysis.headlineGoal}` : ""}
              {skin.latestAnalysis.completedAt ? ` · ${formatDate(skin.latestAnalysis.completedAt)}` : ""}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {user.role === "CUSTOMER"
            ? "This customer hasn't completed the skin questionnaire yet."
            : "Skin profiles are only collected from customers."}
        </p>
      )}
    </SurfaceCard>
  );
}

function ChipGroup({ label, items, tone }: { label: string; items: string[]; tone: "rose" | "violet" }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-semibold text-muted-foreground">{label}</span>
      {items.length === 0 ? (
        <span className="text-xs text-muted-foreground">None selected</span>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {items.map((item) => (
            <li
              key={item}
              className={cn(
                "rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                tone === "rose"
                  ? "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                  : "border-[#8B5CF6]/30 bg-[#8B5CF6]/10 text-[#6D28D9] dark:text-[#C4B5FD]"
              )}
            >
              {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function UserReviewsCard({ user }: { user: UserDetail }) {
  const stats = user.reviewStats;
  const total = stats.productReviews + stats.orderReviews;

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading
        icon={MessageSquareTextIcon}
        tone="amber"
        title="Reviews"
        description={total === 0 ? "No reviews written yet" : `${total.toLocaleString()} reviews written`}
      />
      <div className="grid grid-cols-2 gap-3">
        <Stat
          label="Product reviews"
          value={
            <span className="flex items-center gap-2">
              {stats.productReviews.toLocaleString()}
              {stats.averageProductRating !== null ? <RatingBadge rating={stats.averageProductRating} /> : null}
            </span>
          }
          hint={stats.hiddenProductReviews > 0 ? `${stats.hiddenProductReviews} hidden by moderators` : "All published"}
        />
        <Stat
          label="Order reviews"
          value={
            <span className="flex items-center gap-2">
              {stats.orderReviews.toLocaleString()}
              {stats.averageOrderRating !== null ? <RatingBadge rating={stats.averageOrderRating} /> : null}
            </span>
          }
          hint={`Average ${formatRating(stats.averageOrderRating)} / 5`}
        />
      </div>
    </SurfaceCard>
  );
}
