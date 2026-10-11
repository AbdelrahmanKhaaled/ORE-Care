"use client";

import Link from "next/link";
import { ArrowLeftIcon, RotateCwIcon, SearchXIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState, EmptyState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { formatDate } from "@/lib/format";
import { useAuthStore } from "@/stores/auth.store";
import { PermissionsSection } from "@/features/permissions/components/permissions-section";
import { useUserDetail } from "../hooks/use-users";
import { userIdSchema } from "../schemas/user.schema";
import { ROLE_LABEL } from "../utils/user-format";
import { RoleBadge, UserAvatar, UserStatusBadge, YouBadge } from "./user-badges";
import {
  UserAccountCard,
  UserOrdersCard,
  UserProfileCard,
  UserReviewsCard,
  UserSkinProfileCard,
} from "./user-profile-cards";
import { UsersAccessGate } from "./users-access-gate";

function BackLink() {
  return (
    <Link href="/users" className={buttonVariants({ variant: "outline", size: "sm" })}>
      <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
      Back to users
    </Link>
  );
}

export function UserDetailView({ id }: { id: string }) {
  return (
    <UsersAccessGate>
      {userIdSchema.safeParse(id).success ? (
        <UserDetail id={id} />
      ) : (
        <div className="flex flex-col gap-6">
          <PageHeader eyebrow="Operations · Users" title="User not found" actions={<BackLink />} />
          <EmptyState
            icon={SearchXIcon}
            title="This link doesn't point to a user"
            description="Check the address or go back to the users list."
          />
        </div>
      )}
    </UsersAccessGate>
  );
}

function UserDetail({ id }: { id: string }) {
  const { data: user, isPending, error, refetch, isFetching } = useUserDetail(id);
  const currentUserId = useAuthStore((state) => state.user?.id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Operations · Users"
        title={
          user ? (
            <span className="flex min-w-0 items-center gap-3">
              <UserAvatar name={user.fullName} avatarUrl={user.profile?.avatarUrl} size="lg" />
              <span className="flex min-w-0 flex-col gap-1">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate">{user.fullName}</span>
                  {user.id === currentUserId ? <YouBadge /> : null}
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <RoleBadge role={user.role} />
                  <UserStatusBadge status={user.status} />
                </span>
              </span>
            </span>
          ) : (
            "User profile"
          )
        }
        description={user ? `${ROLE_LABEL[user.role]} since ${formatDate(user.createdAt)}` : undefined}
        actions={
          <>
            <BackLink />
            {user ? (
              <BrandButton
                variant="outline"
                size="sm"
                onClick={() => refetch()}
                isLoading={isFetching && !isPending}
                leftIcon={<RotateCwIcon className="size-3.5" />}
              >
                Refresh
              </BrandButton>
            ) : null}
          </>
        }
      />

      {isPending ? (
        <div className="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]" aria-busy="true" aria-label="Loading user">
          <div className="flex flex-col gap-6">
            <SkeletonCard className="h-64" />
            <SkeletonCard className="h-60" />
          </div>
          <div className="flex flex-col gap-6">
            <SkeletonCard className="h-36" />
            <SkeletonCard className="h-56" />
            <SkeletonCard className="h-36" />
          </div>
        </div>
      ) : error && !user ? (
        <ApiErrorState error={error} resource="this user" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : user ? (
        <div className="grid gap-6 animate-in fade-in slide-in-from-bottom-2 duration-300 xl:grid-cols-[360px_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-6">
            <UserProfileCard user={user} />
            <UserAccountCard user={user} />
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            <UserOrdersCard user={user} />
            <UserSkinProfileCard user={user} />
            <UserReviewsCard user={user} />
          </div>
          {user.role !== "CUSTOMER" ? (
            <div className="min-w-0 xl:col-span-2">
              <PermissionsSection user={user} />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
