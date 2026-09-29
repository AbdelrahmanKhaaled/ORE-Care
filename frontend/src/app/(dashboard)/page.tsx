import { BoxesIcon, ClipboardListIcon, ShoppingBagIcon, UsersIcon, InboxIcon } from "lucide-react";

import { ChartCard } from "@/components/shared/chart-card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatsCard } from "@/components/shared/stats-card";
import { TableCard } from "@/components/shared/table-card";

export default function DashboardPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Dashboard"
        description="A quiet overview of the studio. Figures connect in the next phase."
      />
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatsCard label="Orders" icon={ShoppingBagIcon} hint="Waiting for the orders module" />
        <StatsCard label="Revenue" icon={ClipboardListIcon} hint="Waiting for analytics" />
        <StatsCard label="Customers" icon={UsersIcon} hint="Waiting for the users module" />
        <StatsCard label="Low stock" icon={BoxesIcon} hint="Waiting for inventory" />
      </section>
      <section className="grid gap-4 xl:grid-cols-5">
        <div className="xl:col-span-3">
          <ChartCard />
        </div>
        <div className="xl:col-span-2">
          <TableCard title="Recent orders" description="The order list will live here.">
            <EmptyState
              icon={InboxIcon}
              title="No orders on this screen yet"
              description="The shell is ready. Order rows are part of the next phase."
            />
          </TableCard>
        </div>
      </section>
    </div>
  );
}
