import Link from "next/link";
import type { ReactNode } from "react";

import type { NavLink } from "@/config/navigation";
import { cn } from "@/lib/utils";

interface NavItemProps {
  link: NavLink;
  className?: string;
  children?: ReactNode;
  onNavigate?: () => void;
}

/** Ready destinations are links; upcoming ones stay visible with a "Soon" tag but are not focusable. */
export function NavItem({ link, className, children, onNavigate }: NavItemProps) {
  const content = children ?? link.label;

  if (!link.ready) {
    return (
      <span aria-disabled="true" className={cn("cursor-default opacity-60", className)}>
        {content}
        <span className="ml-2 rounded-full bg-lavender-strong px-2 py-0.5 text-[0.625rem] font-bold tracking-wide text-brand-700 uppercase">
          Soon
        </span>
      </span>
    );
  }

  return (
    <Link href={link.href} className={className} onClick={onNavigate}>
      {content}
    </Link>
  );
}
