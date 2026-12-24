import { cn } from "@/lib/utils";

/** Applied to right-to-left blocks: Arabic web font before the Latin one. */
export const RTL_FONT = "[font-family:var(--font-sans-rtl)]";

const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

/** True when the first letter of user-written text is Arabic / Hebrew (the text then reads right-to-left). */
export function startsRtl(text: string): boolean {
  const first = text.match(/\p{L}/u);
  return Boolean(first && RTL_LETTER.test(first[0]));
}

interface LabelledUserTextProps {
  label: string;
  text: string;
  testId?: string;
  className?: string;
  labelClassName?: string;
}

/**
 * "Label: user text" where the user text may be Arabic. The site is LTR-only, so right-to-left user content gets its own block
 * (aligned to the right, wrapping and punctuation resolved per block with dir="auto"); left-to-right text keeps the inline layout.
 * Line breaks written by the user are preserved.
 */
export function LabelledUserText({ label, text, testId, className, labelClassName }: LabelledUserTextProps) {
  const rtl = startsRtl(text);
  return (
    <p dir="auto" data-testid={testId} className={cn("text-sm break-words whitespace-pre-line [overflow-wrap:anywhere]", className)}>
      <span className={cn(labelClassName, rtl && "block")}>{label}{rtl ? "" : " "}</span>
      <bdi dir="auto" className={cn(rtl && ["block", RTL_FONT])}>{text}</bdi>
    </p>
  );
}
