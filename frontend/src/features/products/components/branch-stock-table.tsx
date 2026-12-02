"use client";

import type { BranchStock } from "@/types/admin";

/** INBUCO stock per ERP branch. */
export function BranchStockTable({ branches }: { branches: BranchStock[] }) {
  if (branches.length === 0) {
    return <p className="mt-4 text-xs text-muted-foreground">No branch stock has been synchronised for this product.</p>;
  }
  return (
    <div className="mt-4 overflow-hidden rounded-lg border border-border">
      <table className="w-full text-left text-[11px]" aria-label="Stock per branch">
        <thead className="bg-muted/50 text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 font-semibold">Branch</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">ERP available</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {branches.map((branch) => (
            <tr key={branch.branchId}>
              <td className="px-3 py-2 text-foreground">{branch.name}</td>
              <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">{branch.erpAvailable.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
