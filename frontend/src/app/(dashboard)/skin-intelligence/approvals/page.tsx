import { Suspense } from "react";
import { ApprovalsView } from "@/features/skin-intelligence/components/catalogue-views";

/** The filters are read from the address, which is only known in the browser. */
export default function ApprovalsPage() {
  return (
    <Suspense>
      <ApprovalsView />
    </Suspense>
  );
}
