import { Suspense } from "react";
import { ReadinessView } from "@/features/skin-intelligence/components/catalogue-views";

/** The filters are read from the address, which is only known in the browser. */
export default function ReadinessPage() {
  return (
    <Suspense>
      <ReadinessView />
    </Suspense>
  );
}
