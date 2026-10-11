import type { Metadata } from "next";

import { AddressBook, AddressBookPageSkeleton } from "@/features/account/components/address-book";
import { RequireAuth } from "@/features/auth/components/route-guards";

export const metadata: Metadata = {
  title: "Delivery addresses",
  robots: { index: false },
};

export default function AddressesPage() {
  return (
    <RequireAuth fallback={<AddressBookPageSkeleton />}>
      <AddressBook />
    </RequireAuth>
  );
}
