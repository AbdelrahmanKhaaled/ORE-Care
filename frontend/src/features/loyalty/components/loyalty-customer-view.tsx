"use client";

import Link from "next/link";
import { ArrowLeftIcon, CoinsIcon, GiftIcon, RotateCcwIcon, SearchXIcon, WalletIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PermissionLink } from "@/components/shared/permission-link";
import { ApiErrorState, EmptyState } from "@/components/ui/errors";
import { buttonVariants } from "@/design-system/components/buttons";
import { MetricCard } from "@/design-system/components/cards";
import { formatMoney } from "@/lib/format";
import { useLoyaltyCustomer } from "../hooks/use-loyalty";
import { loyaltyUserIdSchema } from "../schemas/loyalty.schema";
import { formatPoints } from "../utils/loyalty-format";
import { LoyaltyAccessGate } from "./loyalty-access-gate";
import { LoyaltyLedger } from "./loyalty-ledger";

function BackLink() {
  return (
    <Link href="/loyalty" className={buttonVariants({ variant: "outline", size: "sm" })}>
      <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
      Back to loyalty points
    </Link>
  );
}

export function LoyaltyCustomerView({ userId }: { userId: string }) {
  return (
    <LoyaltyAccessGate>
      {loyaltyUserIdSchema.safeParse(userId).success ? (
        <LoyaltyCustomer userId={userId} />
      ) : (
        <div className="flex flex-col gap-6">
          <PageHeader eyebrow="Operations · Loyalty Points" title="Customer not found" actions={<BackLink />} />
          <EmptyState
            icon={SearchXIcon}
            title="This link doesn't point to a customer"
            description="Check the address or go back to the loyalty points list."
          />
        </div>
      )}
    </LoyaltyAccessGate>
  );
}

function LoyaltyCustomer({ userId }: { userId: string }) {
  const { data, isPending, error, refetch, isFetching } = useLoyaltyCustomer(userId);
  const currency = data?.currency ?? "SAR";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Operations · Loyalty Points"
        title={data?.customer.fullName ?? "Customer points"}
        description="Points balance and full history. Points change only through orders."
        actions={<BackLink />}
      />

      {data ? (
        <p className="-mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span dir="ltr">{data.customer.phoneE164}</span>
          {data.customer.email ? <span>{data.customer.email}</span> : null}
          <PermissionLink
            permission="users.view"
            href={`/users/${data.customer.id}`}
            className="font-medium text-primary underline-offset-2 hover:underline"
            fallback={null}
          >
            Open user profile
          </PermissionLink>
        </p>
      ) : null}

      {error && !data ? (
        <ApiErrorState error={error} resource="this customer's points" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <>
          <section aria-label="Points summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Balance"
              icon={WalletIcon}
              isLoading={isPending}
              value={data ? formatPoints(data.balance) : undefined}
              hint={data ? `Worth ${formatMoney(data.balanceValue, currency)}` : undefined}
              data-testid="loyalty-customer-balance"
            />
            <MetricCard
              label="Earned"
              icon={GiftIcon}
              accent="violet"
              isLoading={isPending}
              value={data ? formatPoints(data.totals.earned) : undefined}
              hint="From delivered orders"
            />
            <MetricCard
              label="Redeemed"
              icon={CoinsIcon}
              accent="slate"
              isLoading={isPending}
              value={data ? formatPoints(data.totals.redeemed) : undefined}
              hint="Used at checkout"
            />
            <MetricCard
              label="Reversed (net)"
              icon={RotateCcwIcon}
              accent="amber"
              isLoading={isPending}
              value={data ? formatPoints(data.totals.reversed) : undefined}
              hint="Returned or taken back on cancellation"
            />
          </section>

          <section aria-labelledby="loyalty-history-heading" className="flex flex-col gap-3">
            <h2 id="loyalty-history-heading" className="text-sm font-semibold text-foreground">
              Points history
            </h2>
            <LoyaltyLedger userId={userId} />
          </section>
        </>
      )}
    </div>
  );
}
