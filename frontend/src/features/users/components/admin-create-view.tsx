"use client";

import Link from "next/link";
import { ArrowLeftIcon, ShieldAlertIcon } from "lucide-react";
import { Can } from "@/components/shared/can";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/ui/errors";
import { buttonVariants } from "@/design-system/components/buttons";
import { AdminForm } from "./admin-form";

function BackToAdmins() {
  return (
    <Link href="/users?tab=admins" className={buttonVariants({ variant: "outline", size: "sm" })}>
      <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
      Back to admins
    </Link>
  );
}

export function AdminCreateView() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Operations · Users"
        title="Add admin"
        description="Create a dashboard account and choose what it can do."
        actions={<BackToAdmins />}
      />
      <Can
        permission="users.manage_admins"
        fallback={
          <EmptyState
            icon={ShieldAlertIcon}
            title="Only super admins can add admins"
            description="Ask a super admin to create this account for you."
          />
        }
      >
        <AdminForm />
      </Can>
    </div>
  );
}
