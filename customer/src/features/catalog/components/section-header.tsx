import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface SectionHeaderProps {
  id: string;
  title: ReactNode;
  overline?: string;
  description?: ReactNode;
  seeAllHref?: string;
  seeAllLabel?: string;
  className?: string;
}

/** "Categories · See all" row from the app Home, with a web overline and supporting line. */
export function SectionHeader({ id, title, overline, description, seeAllHref, seeAllLabel = "See all", className }: SectionHeaderProps) {
  return (
    <div className={cn("flex items-end justify-between gap-4", className)}>
      <div className="flex flex-col gap-1.5">
        {overline ? <p className="text-xs font-bold tracking-[0.16em] text-brand-600 uppercase">{overline}</p> : null}
        <h2 id={id} className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          {title}
        </h2>
        {description ? <p className="max-w-xl text-sm text-muted sm:text-[0.9375rem]">{description}</p> : null}
      </div>
      {seeAllHref ? (
        <Link
          href={seeAllHref}
          className="group inline-flex shrink-0 items-center gap-1.5 rounded-full text-sm font-semibold text-brand-600 transition-colors hover:text-brand-700"
        >
          {seeAllLabel}
          <span className="sr-only"> {typeof title === "string" ? title.toLowerCase() : ""}</span>
          <ArrowRight aria-hidden="true" className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
        </Link>
      ) : null}
    </div>
  );
}
