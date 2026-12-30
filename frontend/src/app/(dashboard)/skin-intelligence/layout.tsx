import type { ReactNode } from "react";
import { SectionNav } from "@/features/skin-intelligence/components/section-nav";

export default function SkinIntelligenceLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-6">
      <SectionNav />
      {children}
    </div>
  );
}
