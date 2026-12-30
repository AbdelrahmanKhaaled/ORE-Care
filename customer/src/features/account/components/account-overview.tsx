"use client";

import {
  Bell,
  ChevronRight,
  Gift,
  Heart,
  ListChecks,
  LogOut,
  Mail,
  MapPin,
  Package,
  Phone,
  ScanFace,
  Sparkles,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";

import { Avatar } from "@/components/layout/account-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, cardVariants } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ProfileDetails } from "@/features/account/components/profile-details";
import { useProfile } from "@/features/account/hooks/use-profile";
import { ADDRESSES_PATH, WISHLIST_PATH } from "@/features/account/lib/profile";
import { useLogout } from "@/features/auth/hooks/use-logout";
import { LOYALTY_PATH } from "@/features/loyalty/lib/loyalty";
import { useUnreadNotificationCount } from "@/features/notifications/hooks/use-notifications";
import { NOTIFICATIONS_PATH } from "@/features/notifications/lib/notifications";
import { ORDERS_PATH } from "@/features/orders/lib/orders";
import { useFeatures } from "@/features/recommendations/hooks/use-recommendations";
import { RECOMMENDATIONS_PATH } from "@/features/recommendations/lib/recommendations";
import { SKIN_ANALYSIS_PATH } from "@/features/skin-analysis/lib/skin-analysis";
import { SKIN_PROFILE_PATH } from "@/features/skin-profile/lib/skin-profile";
import { ROUTINE_PATH } from "@/features/skin-routine/lib/routine";
import { firstNameOf, formatCount, formatMemberSince } from "@/lib/format";
import { formatPhoneForDisplay } from "@/lib/phone";
import { cn } from "@/lib/utils";
import type { Features } from "@/types/recommendations";

interface Shortcut {
  icon: LucideIcon;
  title: string;
  description: string;
  /** Absent until the area ships in a later phase; shown as "Soon". */
  href?: string;
  /** Shown only once this feature has been released to customers. */
  feature?: keyof Features;
}

/** Account areas from the app's Profile screen. */
const SHORTCUTS: Shortcut[] = [
  { icon: Package, title: "My orders", description: "Track current orders and rate delivered ones", href: ORDERS_PATH },
  { icon: Gift, title: "Loyalty points", description: "Your points balance and history", href: LOYALTY_PATH },
  { icon: Heart, title: "Wishlist", description: "Products you've saved for later", href: WISHLIST_PATH },
  { icon: MapPin, title: "Addresses", description: "Your saved delivery addresses", href: ADDRESSES_PATH },
  { icon: Sparkles, title: "Skin Profile", description: "Your skin type, goals and concerns", href: SKIN_PROFILE_PATH },
  { icon: ScanFace, title: "Skin Analysis", description: "A summary of your answers and matching products", href: SKIN_ANALYSIS_PATH },
  { icon: ListChecks, title: "My Skin Routine", description: "Morning and evening steps from your answers", href: ROUTINE_PATH, feature: "skinRoutine" },
  { icon: WandSparkles, title: "Suggestions for you", description: "Products picked for you, and your viewing history", href: RECOMMENDATIONS_PATH, feature: "personalizedRecommendations" },
  { icon: Bell, title: "Notifications", description: "Order updates and beauty offers", href: NOTIFICATIONS_PATH },
];

export function AccountOverview() {
  const profile = useProfile();
  const unreadNotifications = useUnreadNotificationCount();
  const { logout, pending } = useLogout();
  const features = useFeatures();

  if (profile.isPending) return <AccountOverviewSkeleton />;

  if (profile.isError) {
    return <ErrorState description="We couldn't load your account details." onRetry={() => void profile.refetch()} retrying={profile.isFetching} />;
  }

  const { fullName, phoneE164, email, createdAt } = profile.data;
  const firstName = firstNameOf(fullName);
  const memberSince = formatMemberSince(createdAt);

  return (
    <div className="flex flex-col gap-8">
      <section className="relative overflow-hidden rounded-hero bg-brand-gradient-deep p-7 text-white shadow-glow sm:p-10">
        <span aria-hidden="true" className="absolute -top-20 -right-16 size-72 rounded-full bg-white/10 blur-2xl" />
        <span aria-hidden="true" className="absolute -bottom-24 left-1/3 size-64 rounded-full bg-violet-accent/40 blur-3xl" />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-5">
            <Avatar name={fullName} className="size-16 bg-white/20 bg-none text-xl ring-white/40 backdrop-blur-md" />
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-white/75">Welcome{firstName ? " back" : ""}</p>
              <h1 className="font-display text-4xl leading-none font-semibold sm:text-5xl">
                {firstName ? `Hi, ${firstName}` : "Hi there"}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-white/80">
                <span className="inline-flex items-center gap-1.5">
                  <Phone aria-hidden="true" className="size-3.5" />
                  {formatPhoneForDisplay(phoneE164)}
                </span>
                {email ? (
                  <span className="inline-flex min-w-0 items-center gap-1.5 break-all">
                    <Mail aria-hidden="true" className="size-3.5 shrink-0" />
                    {email}
                  </span>
                ) : null}
                {memberSince ? <span>Member since {memberSince}</span> : null}
              </p>
            </div>
          </div>
          <Button variant="light" onClick={() => void logout()} loading={pending} className="self-start sm:self-center">
            {pending ? null : <LogOut aria-hidden="true" />}
            Sign out
          </Button>
        </div>
      </section>

      <div className="grid items-start gap-8 lg:grid-cols-12">
        <div className="lg:col-span-5 xl:col-span-4">
          <ProfileDetails profile={profile.data} />
        </div>
        <section aria-labelledby="account-areas" className="flex flex-col gap-4 lg:col-span-7 xl:col-span-8">
          <div>
            <h2 id="account-areas" className="text-xl font-bold tracking-tight text-ink">
              Your ORÈ space
            </h2>
            <p className="text-sm text-muted">Everything about your orders, skin and preferences, in one place.</p>
          </div>
          <ul className="grid gap-4 sm:grid-cols-2">
            {SHORTCUTS.filter(({ feature }) => !feature || features.data?.[feature]).map(({ icon: Icon, title, description, href }) => {
              const unread = href === NOTIFICATIONS_PATH ? (unreadNotifications.data ?? 0) : 0;
              const body = (
                <>
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-sm bg-lavender text-brand-600">
                    <Icon aria-hidden="true" className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="font-bold text-ink">{title}</p>
                      {unread > 0 ? (
                        <Badge size="sm" tone="brand" className="tabular-nums">
                          {formatCount(unread, "unread", "unread")}
                        </Badge>
                      ) : null}
                      {href ? null : (
                        <Badge size="sm" tone="soft">
                          Soon
                        </Badge>
                      )}
                    </div>
                    <p className="text-[0.8125rem] text-muted">{description}</p>
                  </div>
                  <ChevronRight aria-hidden="true" className={href ? "size-4 text-brand-600" : "size-4 text-subtle"} />
                </>
              );
              return (
                <li key={title}>
                  {href ? (
                    <Link
                      href={href}
                      className={cn(
                        cardVariants({ padding: "sm", interactive: true }),
                        "flex h-full items-center gap-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
                      )}
                    >
                      {body}
                    </Link>
                  ) : (
                    <Card padding="sm" className="flex h-full items-center gap-4 opacity-90" aria-disabled="true">
                      {body}
                    </Card>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}

export function AccountOverviewSkeleton() {
  return (
    <div className="flex flex-col gap-8" role="status" aria-label="Loading your account">
      <Skeleton className="h-52 rounded-hero" />
      <div className="grid items-start gap-8 lg:grid-cols-12">
        <Skeleton className="h-80 rounded-panel lg:col-span-5 xl:col-span-4" />
        <div className="flex flex-col gap-4 lg:col-span-7 xl:col-span-8">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-72 max-w-full" />
          <div className="grid gap-4 sm:grid-cols-2">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className="h-20 rounded-card" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
