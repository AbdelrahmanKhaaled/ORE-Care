"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { CoverageCard } from "@/features/skin-routine/components/coverage-card";
import { cn } from "@/lib/utils";
import { ProductWorkList, WorkFilterBar, type WorkFilters } from "./product-work-list";
import { PAGE_PATHS } from "./section-nav";
import { Page, Panel, useIntelligenceCopy } from "./shared";

const FILTER_KEYS = [
  "search", "categoryId", "brandId", "careClass", "skinTypeId", "routineStepId", "reviewStatus", "completeness", "missingField", "excludedBecause", "routineEligibility", "recommendationEligibility",
] as const satisfies ReadonlyArray<keyof WorkFilters>;

/** The filters are part of the address, so a list can be linked to, shared and reached with the back button. */
function useFilters(path: string, keep: string[] = []) {
  const params = useSearchParams();
  const router = useRouter();
  const filters = Object.fromEntries(FILTER_KEYS.flatMap((key) => (params.get(key) ? [[key, params.get(key)!]] : []))) as WorkFilters;
  const set = (next: WorkFilters) => {
    const address = new URLSearchParams();
    for (const key of keep) if (params.get(key)) address.set(key, params.get(key)!);
    for (const key of FILTER_KEYS) if (next[key]) address.set(key, next[key]);
    const text = address.toString();
    router.replace(text ? `${path}?${text}` : path, { scroll: false });
  };
  return { params, filters, set };
}
/** Everything but the search text, which is typed letter by letter: a new list starts on its first page. */
const listKey = (filters: WorkFilters) => JSON.stringify({ ...filters, search: undefined });

export function ReadinessView() {
  const { copy } = useIntelligenceCopy();
  const { filters, set } = useFilters(PAGE_PATHS.readiness);
  return (
    <Page title={copy.readiness.title} description={copy.readiness.description}>
      <CoverageCard />
      <Panel title={copy.readiness.listTitle} hint={copy.readiness.notMedical}>
        <WorkFilterBar value={filters} onChange={set} />
        <ProductWorkList key={listKey(filters)} filters={filters} emptyText={copy.readiness.empty} />
      </Panel>
    </Page>
  );
}

const QUEUES = {
  waiting: { reviewStatus: "PENDING_REVIEW" }, revision: { reviewStatus: "NEEDS_REVISION" }, outdated: { withdrawnBy: "ANY" }, erp: { withdrawnBy: "ERP_IDENTITY" }, shared: { withdrawnBy: "SHARED_DATA" }, start: { completeness: "NOT_STARTED" },
  ingredients: { missingField: "INGREDIENTS" }, routines: { careClass: "FACE_SKINCARE", excludedBecause: "NOT_APPROVED" }, personal: { excludedBecause: "NOT_APPROVED_SKINCARE" },
} as const satisfies Record<string, WorkFilters>;
type Queue = keyof typeof QUEUES;

export function ApprovalsView() {
  const { copy } = useIntelligenceCopy();
  const text = copy.approvals;
  const { params, filters, set } = useFilters(PAGE_PATHS.approvals, ["queue"]);
  const router = useRouter();
  const wanted = params.get("queue");
  const queue: Queue = wanted !== null && Object.hasOwn(QUEUES, wanted) ? (wanted as Queue) : "waiting";
  // The queue decides; the other filters narrow it down.
  const applied: WorkFilters = { ...filters, ...QUEUES[queue] };
  return (
    <Page title={text.title} description={text.description}>
      <div role="group" aria-label={text.title} className="flex flex-wrap gap-1.5">
        {(Object.keys(QUEUES) as Queue[]).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === queue}
            onClick={() => router.replace(`${PAGE_PATHS.approvals}?queue=${key}`, { scroll: false })}
            className={cn("rounded-lg border px-3 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", key === queue ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground")}
          >
            {text.queues[key]}
          </button>
        ))}
      </div>
      <Panel title={text.queues[queue]} hint={text.hints[queue]}>
        <WorkFilterBar value={applied} fixed={Object.keys(QUEUES[queue]) as Array<keyof WorkFilters>} onChange={set} />
        <ProductWorkList key={queue + listKey(filters)} filters={applied} emptyText={text.empty} />
      </Panel>
    </Page>
  );
}
