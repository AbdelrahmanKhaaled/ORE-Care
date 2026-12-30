"use client";

import * as React from "react";
import { PageHeader } from "@/components/shared/page-header";
import { cn } from "@/lib/utils";
import { LanguageToggle, LocalizedArea, useIntelligenceLanguage } from "../language";
import { GroupsPanel, IngredientsPanel, StepsPanel, TaxonomyPanel } from "./library-lists";
import { RulesPanel, TemplatesPanel } from "./library-rules";
import { INTELLIGENCE_COPY } from "@/features/skin-intelligence/copy";

const TABS = ["skin-types", "skin-concerns", "beauty-goals", "ingredients", "groups", "steps", "rules", "templates"] as const;
type Tab = (typeof TABS)[number];

export function IntelligenceLibraryView() {
  const { t, locale } = useIntelligenceLanguage();
  const copy = INTELLIGENCE_COPY[locale].library;
  const [active, setActive] = React.useState<Tab>("skin-types");
  const move = (index: number) => {
    const next = TABS[(index + TABS.length) % TABS.length];
    setActive(next);
    document.getElementById(`library-tab-${next}`)?.focus();
  };

  return (
    <LocalizedArea className="flex flex-col gap-6">
      <PageHeader title={copy.title} description={copy.description} actions={<LanguageToggle />} />
      <div role="tablist" aria-label={copy.title} className="flex gap-1 overflow-x-auto border-b border-border">
        {TABS.map((tab, index) => (
          <button
            key={tab}
            id={`library-tab-${tab}`}
            type="button"
            role="tab"
            aria-selected={active === tab}
            aria-controls="library-panel"
            tabIndex={active === tab ? 0 : -1}
            onClick={() => setActive(tab)}
            onKeyDown={(event) => {
              const forward = document.getElementById("library-panel")?.closest("[dir=rtl]") ? "ArrowLeft" : "ArrowRight";
              if (event.key === "ArrowRight" || event.key === "ArrowLeft") move(index + (event.key === forward ? 1 : -1));
            }}
            className={cn(
              "whitespace-nowrap border-b-2 px-3 py-2.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              active === tab ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {t.library.tabs[tab]}
          </button>
        ))}
      </div>
      <div id="library-panel" role="tabpanel" aria-labelledby={`library-tab-${active}`}>
        {active === "ingredients" ? (
          <IngredientsPanel />
        ) : active === "groups" ? (
          <GroupsPanel />
        ) : active === "steps" ? (
          <StepsPanel />
        ) : active === "rules" ? (
          <RulesPanel />
        ) : active === "templates" ? (
          <TemplatesPanel />
        ) : (
          <TaxonomyPanel key={active} kind={active} />
        )}
      </div>
    </LocalizedArea>
  );
}
