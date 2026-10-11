import type { ReactNode } from "react";

import type { PhoneCountryCode } from "@/lib/phone";
import { cn } from "@/lib/utils";

/** Zig-zag edge for the Qatar and Bahrain hoists: `teeth` points between x=`inner` and x=`outer`. */
function serratedHoist(teeth: number, inner: number, outer: number): string {
  const step = 20 / (teeth * 2);
  const points = [`0,0`, `${inner},0`];
  for (let tooth = 0; tooth < teeth; tooth += 1) {
    points.push(`${outer},${(tooth * 2 + 1) * step}`, `${inner},${(tooth * 2 + 2) * step}`);
  }
  points.push("0,20");
  return points.join(" ");
}

/** Simplified national flags; real flag colours, not brand tokens. */
const FLAGS: Record<PhoneCountryCode, ReactNode> = {
  EG: (
    <>
      <rect width="30" height="20" fill="#000" />
      <rect width="30" height="13.34" fill="#fff" />
      <rect width="30" height="6.67" fill="#ce1126" />
      <circle cx="15" cy="10" r="2.2" fill="#c09300" />
    </>
  ),
  SA: (
    <>
      <rect width="30" height="20" fill="#006c35" />
      <rect x="8" y="6" width="14" height="3.6" rx="1" fill="#fff" opacity="0.85" />
      <rect x="7" y="12.6" width="16" height="1.4" rx="0.7" fill="#fff" />
    </>
  ),
  AE: (
    <>
      <rect width="30" height="20" fill="#000" />
      <rect width="30" height="13.34" fill="#fff" />
      <rect width="30" height="6.67" fill="#00732f" />
      <rect width="8" height="20" fill="#ff0000" />
    </>
  ),
  KW: (
    <>
      <rect width="30" height="20" fill="#ce1126" />
      <rect width="30" height="13.34" fill="#fff" />
      <rect width="30" height="6.67" fill="#007a3d" />
      <polygon points="0,0 8,6.67 8,13.33 0,20" fill="#000" />
    </>
  ),
  QA: (
    <>
      <rect width="30" height="20" fill="#8a1538" />
      <polygon points={serratedHoist(9, 8, 12)} fill="#fff" />
    </>
  ),
  BH: (
    <>
      <rect width="30" height="20" fill="#ce1126" />
      <polygon points={serratedHoist(5, 7, 11)} fill="#fff" />
    </>
  ),
  OM: (
    <>
      <rect width="30" height="20" fill="#db161b" />
      <rect x="9" width="21" height="6.67" fill="#fff" />
      <rect x="9" y="13.33" width="21" height="6.67" fill="#008000" />
    </>
  ),
};

/** Inline flag: emoji flags render as letters on Windows. */
export function CountryFlag({ code, className }: { code: PhoneCountryCode; className?: string }) {
  return (
    <svg
      viewBox="0 0 30 20"
      aria-hidden="true"
      className={cn("h-3.5 w-5 shrink-0 overflow-hidden rounded-[3px] shadow-[0_0_0_1px_rgb(31_29_43/0.08)]", className)}
    >
      {FLAGS[code]}
    </svg>
  );
}
