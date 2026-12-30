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
import { useMutation } from "@tanstack/react-query";
import { Can, useCan } from "@/components/shared/can";
import { BrandButton } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { RatingBadge, StatusBadge } from "@/design-system/components/badges";
import { formatDate, formatMoney, formatTime, humanizeEnum } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getUserSkinProfile } from "@/services/api/users.api";
import type { UserDetail, UserSkinProfile } from "@/types/admin";
import { isApiError } from "@/types/api-error";
import { AGE_RANGE_LABEL, GENDER_LABEL, formatRating } from "../utils/user-format";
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

const NO_ANSWER = { NOT_ANSWERED: "Not answered", UNKNOWN: "Not sure", NONE: "None", NO_PREFERENCE: "No preference", SELECTED: "—" };

/** Opened on purpose only: the answers include allergies, and every opening is recorded. Nothing here can be edited. */
export function UserSkinProfileCard({ user }: { user: UserDetail }) {
  const canView = useCan("skin_profiles.view");
  // Not cached, so the answers are gone when the page is left.
  const reveal = useMutation({ mutationFn: () => getUserSkinProfile(user.id), gcTime: 0 });
  const skin = reveal.data;

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading
        icon={SparklesIcon}
        tone="violet"
        title="Skin profile"
        description={skin ? `Updated ${formatDate(skin.updatedAt)}` : "What the customer told us about their skin"}
        action={
          <StatusBadge variant={user.hasSkinProfile ? "active" : "draft"} dot={false}>
            {user.hasSkinProfile ? "Started" : "Not started"}
          </StatusBadge>
        }
      />
      {!user.hasSkinProfile ? (
        <p className="text-xs text-muted-foreground">
          {user.role === "CUSTOMER" ? "This customer hasn't answered the skin questionnaire yet." : "Skin profiles are only collected from customers."}
        </p>
      ) : !canView ? (
        <p className="text-xs text-muted-foreground">You need the &ldquo;View skin profiles&rdquo; permission to see the answers.</p>
      ) : skin ? (
        <SkinAnswers skin={skin} />
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="text-xs text-muted-foreground">These are personal answers, including allergies. Opening them is recorded in the audit log.</p>
          <BrandButton variant="outline" size="sm" isLoading={reveal.isPending} onClick={() => reveal.mutate()}>
            Show answers
          </BrandButton>
          {reveal.isError ? (
            <p role="alert" className="text-xs font-medium text-destructive">
              {isApiError(reveal.error) && reveal.error.status === 404
                ? "This customer no longer has a skin profile."
                : isApiError(reveal.error) && reveal.error.status === 403
                  ? "You don't have permission to see these answers."
                  : "The answers could not be opened. Please try again."}
            </p>
          ) : null}
        </div>
      )}
    </SurfaceCard>
  );
}

function SkinAnswers({ skin }: { skin: UserSkinProfile }) {
  const { profile, age } = skin;
  const text = (value: string | null) => (value ? humanizeEnum(value) : "Not answered");
  const names = (items: Array<{ nameEn: string }>) => items.map((item) => item.nameEn);
  const { preferences } = profile;
  return (
    <div className="flex flex-col gap-4">
      {profile.completion.status === "INCOMPLETE" ? <p className="text-xs text-muted-foreground">Some questions are not answered yet.</p> : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Skin type" value={<span className="text-sm">{profile.skinType.value?.nameEn ?? NO_ANSWER[profile.skinType.status]}</span>} />
        <Stat
          label="Age range"
          value={<span className="text-sm">{age.range ? AGE_RANGE_LABEL[age.range] : "Not answered"}</span>}
          hint={age.source === "DATE_OF_BIRTH" ? "From the date of birth" : undefined}
        />
        <Stat label="Sensitivity" value={<span className="text-sm">{profile.sensitivity.value ? humanizeEnum(profile.sensitivity.value) : NO_ANSWER[profile.sensitivity.status]}</span>} />
      </div>
      <ChipGroup
        label="Allergies the customer told us about"
        items={[...names(profile.allergies.ingredients), ...(profile.allergies.hasUnlisted ? ["An ingredient that is not in the list"] : [])]}
        empty={NO_ANSWER[profile.allergies.status]}
        tone="rose"
      />
      <ChipGroup label="Concerns" items={names(profile.concerns.values)} empty={NO_ANSWER[profile.concerns.status]} tone="rose" />
      <ChipGroup label="Goals" items={names(profile.goals.values)} empty={NO_ANSWER[profile.goals.status]} tone="violet" />
      <dl className="flex flex-col gap-2">
        <InfoRow label="Current routine">{text(preferences.currentRoutine)}</InfoRow>
        <InfoRow label="Preferred routine">{text(preferences.routineComplexity)}</InfoRow>
        <InfoRow label="Textures">{preferences.textures?.map(humanizeEnum).join(", ") ?? "Not answered"}</InfoRow>
        <InfoRow label="Fragrance">{text(preferences.fragrance)}</InfoRow>
        <InfoRow label="Kind of products">{text(preferences.productPreference)}</InfoRow>
      </dl>
    </div>
  );
}

function ChipGroup({ label, items, empty, tone }: { label: string; items: string[]; empty: string; tone: "rose" | "violet" }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-semibold text-muted-foreground">{label}</span>
      {items.length === 0 ? (
        <span className="text-xs text-muted-foreground">{empty}</span>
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
