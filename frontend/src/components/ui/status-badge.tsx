type StatusTone = "success" | "danger" | "pending" | "neutral";

const toneClasses: Record<StatusTone, string> = {
  success: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  danger: "bg-rose-50 text-rose-700 ring-rose-600/20",
  pending: "bg-amber-50 text-amber-700 ring-amber-600/20",
  neutral: "bg-stone-100 text-stone-600 ring-stone-500/20",
};

const dotClasses: Record<StatusTone, string> = {
  success: "bg-emerald-500",
  danger: "bg-rose-500",
  pending: "bg-amber-500 animate-pulse",
  neutral: "bg-stone-400",
};

interface StatusBadgeProps {
  tone: StatusTone;
  children: React.ReactNode;
}

export function StatusBadge({ tone, children }: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${toneClasses[tone]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotClasses[tone]}`} aria-hidden />
      {children}
    </span>
  );
}
