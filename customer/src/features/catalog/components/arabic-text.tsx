import type { ElementType, ReactNode } from "react";

import { cn } from "@/lib/utils";

interface ArabicTextProps {
  children: ReactNode;
  as?: ElementType;
  className?: string;
}

/** Secondary Arabic text from INBUCO: marked `lang="ar"` and `dir="rtl"` so it shapes and reads correctly. */
export function ArabicText({ children, as: Tag = "p", className }: ArabicTextProps) {
  return (
    <Tag lang="ar" dir="rtl" className={cn("text-start", className)}>
      {children}
    </Tag>
  );
}
