"use client";

import * as React from "react";

const COLLAPSE_AT = 140;

export function ReviewComment({ comment }: { comment: string | null }) {
  const [expanded, setExpanded] = React.useState(false);

  if (!comment) {
    return <span className="italic text-muted-foreground/70">Rating only</span>;
  }

  const isLong = comment.length > COLLAPSE_AT;

  return (
    <div className="flex flex-col items-start gap-1">
      <p className={isLong && !expanded ? "line-clamp-2" : "whitespace-pre-line"}>{comment}</p>
      {isLong ? (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="text-[11px] font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {expanded ? "Show less" : "Read more"}
        </button>
      ) : null}
    </div>
  );
}
