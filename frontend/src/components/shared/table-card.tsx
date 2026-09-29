import type { ReactNode } from "react";

import { DataCard } from "@/components/shared/data-card";

export function TableCard({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <DataCard title={title} description={description}>
      {children}
    </DataCard>
  );
}
