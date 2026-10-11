"use client";

import "./globals.css";

/** Last-resort boundary for root layout failures; it renders its own document. */
export default function GlobalError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en">
      <body className="bg-splash flex min-h-svh items-center justify-center px-6 font-sans text-ink">
        <div className="flex max-w-md flex-col items-center gap-4 text-center">
          <p className="text-brand-gradient font-display text-4xl font-semibold tracking-wide">ORÈ CARE</p>
          <h1 className="text-2xl font-bold">We hit a snag</h1>
          <p className="text-muted">The store couldn&apos;t load. Please try again in a moment.</p>
          <button
            type="button"
            onClick={retry}
            className="bg-brand-gradient h-11 rounded-full px-6 font-semibold text-white shadow-glow"
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
