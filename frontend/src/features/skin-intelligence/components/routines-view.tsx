"use client";

import { RoutinePanel } from "@/features/skin-routine/components/routine-panel";
import { Page, useIntelligenceCopy } from "./shared";

export function RoutinesView() {
  const { copy } = useIntelligenceCopy();
  return <Page title={copy.nav.routines} description={copy.routine.manage}><RoutinePanel /></Page>;
}
