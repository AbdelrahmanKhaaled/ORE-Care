import type { ReactNode } from "react";

interface AuthCardProps {
  eyebrow?: string;
  title: string;
  description: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/** Heading block plus the form card shared by sign-in, sign-up and verification. */
export function AuthCard({ eyebrow, title, description, children, footer }: AuthCardProps) {
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3 text-center lg:text-left">
        {eyebrow ? (
          <p className="text-xs font-bold tracking-[0.18em] text-brand-600 uppercase">{eyebrow}</p>
        ) : null}
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-[2.125rem]">{title}</h1>
        <p className="text-[0.9375rem] leading-relaxed text-muted">{description}</p>
      </div>
      <div className="rounded-panel border border-line bg-surface p-6 shadow-soft sm:p-8">{children}</div>
      {footer ? <div className="text-center text-sm text-muted">{footer}</div> : null}
    </div>
  );
}
