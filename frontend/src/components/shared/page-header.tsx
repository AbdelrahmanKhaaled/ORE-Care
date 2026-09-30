import type { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
}: {
  title: ReactNode;
  description?: string;
  /** Small violet label above the title, e.g. the nav group. */
  eyebrow?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        {eyebrow ? (
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#6D28D9] dark:text-[#C4B5FD]">
            {eyebrow}
          </span>
        ) : null}
        <h1 className="text-2xl font-bold tracking-tight text-foreground lg:text-[1.75rem]">{title}</h1>
        {description ? <p className="max-w-2xl text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
