"use client";

import { BadgeCheck, ChevronLeft, House, MapPinned, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ACCOUNT_PATH } from "@/features/account/lib/profile";
import { AddressForm } from "@/features/checkout/components/address-form";
import { useAddresses, useDeleteAddress, useSetDefaultAddress } from "@/features/checkout/hooks/use-checkout";
import { addressLine, addressRegion, isDeliverable } from "@/features/checkout/lib/checkout";
import { formatCount } from "@/lib/format";
import { notifyError, notifySuccess } from "@/lib/notify";
import { formatPhoneForDisplay } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { isApiError } from "@/types/api-error";
import type { Address } from "@/types/address";

type Editor = { mode: "closed" } | { mode: "new" } | { mode: "edit"; id: string };

/** Friendly text for delete and set-default failures (backend `users.service.ts`). */
export function addressActionError(error: unknown, action: "delete" | "default"): string {
  if (isApiError(error)) {
    if (error.status === 404) return "This address was already removed. Your list has been refreshed.";
    if (error.status === 403) return "You can't change this address.";
    if (error.status === 0) return "We couldn't reach ORÈ CARE. Check your connection and try again.";
  }
  return action === "delete" ? "We couldn't delete this address. Please try again." : "We couldn't change your default address. Please try again.";
}

/** Saved delivery addresses with add, edit, delete and set default, all through `/users/addresses`. */
export function AddressBook() {
  const addresses = useAddresses();
  const remove = useDeleteAddress();
  const makeDefault = useSetDefaultAddress();
  const [editor, setEditor] = useState<Editor>({ mode: "closed" });
  const [confirming, setConfirming] = useState<Address | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const keepRef = useRef<HTMLButtonElement>(null);

  const list = addresses.data ?? [];

  const onSaved = (address: Address, created: boolean) => {
    setEditor({ mode: "closed" });
    const message = created ? `${address.label} address added.` : `${address.label} address updated.`;
    setAnnouncement(message);
    notifySuccess(created ? "Address added" : "Address updated", addressLine(address));
  };

  const onSetDefault = (address: Address) => {
    if (makeDefault.isPending) return;
    setAnnouncement(`Making ${address.label} your default address…`);
    makeDefault.mutate(address.id, {
      onSuccess: () => {
        setAnnouncement(`${address.label} is now your default address.`);
        notifySuccess("Default address updated", `${address.label} will be chosen first at checkout.`);
      },
      onError: (error) => {
        const message = addressActionError(error, "default");
        setAnnouncement(message);
        notifyError(null, message);
      },
    });
  };

  const closeConfirm = () => {
    if (remove.isPending) return;
    setConfirming(null);
    setDeleteError(null);
  };

  const onDelete = () => {
    if (!confirming || remove.isPending) return;
    const address = confirming;
    setDeleteError(null);
    setAnnouncement(`Deleting ${address.label} address…`);
    remove.mutate(address.id, {
      onSuccess: () => {
        setConfirming(null);
        setAnnouncement(`${address.label} address deleted.`);
        notifySuccess("Address deleted", addressLine(address));
        if (editor.mode === "edit" && editor.id === address.id) setEditor({ mode: "closed" });
      },
      onError: (error) => {
        const message = addressActionError(error, "delete");
        setAnnouncement(message);
        if (isApiError(error) && error.status === 404) {
          setConfirming(null);
          notifyError(null, message);
          return;
        }
        setDeleteError(message);
      },
    });
  };

  return (
    <div className="container-page flex max-w-3xl flex-col gap-6 pt-6 pb-32 sm:gap-8 sm:pt-10 md:pb-20">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <header className="flex flex-col gap-3">
        <Link
          href={ACCOUNT_PATH}
          className="inline-flex w-fit items-center gap-1 rounded-full text-sm font-semibold text-muted hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
          My account
        </Link>
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">Delivery addresses</h1>
          <p className="text-sm text-muted">
            {addresses.data
              ? list.length > 0
                ? `${formatCount(list.length, "saved address", "saved addresses")}. Your default is chosen first at checkout.`
                : "Save where you'd like your orders delivered."
              : "Where we deliver your orders."}
          </p>
        </div>
      </header>

      {addresses.isError && !addresses.data ? (
        <ErrorState
          title="Your addresses didn't load"
          description="We couldn't load your saved addresses. Please try again."
          onRetry={() => void addresses.refetch()}
          retrying={addresses.isFetching}
        />
      ) : !addresses.data ? (
        <AddressBookSkeleton />
      ) : (
        <div className="flex flex-col gap-4">
          {list.length === 0 && editor.mode !== "new" ? (
            <div className="flex flex-col items-center gap-2 rounded-panel border border-dashed border-brand-300 bg-lavender/60 px-6 py-10 text-center">
              <MapPinned aria-hidden="true" className="size-9 text-brand-500" />
              <h2 className="text-lg font-bold text-ink">No saved addresses yet</h2>
              <p className="max-w-sm text-sm text-muted">Add an address once and choose it in a tap whenever you check out.</p>
            </div>
          ) : null}

          {list.length > 0 ? (
            <ul aria-label="Saved addresses" className="flex flex-col gap-4">
              {list.map((address) => (
                <li key={address.id}>
                  {editor.mode === "edit" && editor.id === address.id ? (
                    <AddressForm
                      address={address}
                      headingLevel="h2"
                      onSaved={(saved) => onSaved(saved, false)}
                      onCancel={() => setEditor({ mode: "closed" })}
                    />
                  ) : (
                    <AddressCard
                      address={address}
                      settingDefault={makeDefault.isPending && makeDefault.variables === address.id}
                      busy={makeDefault.isPending}
                      onEdit={() => setEditor({ mode: "edit", id: address.id })}
                      onDelete={() => setConfirming(address)}
                      onSetDefault={() => onSetDefault(address)}
                    />
                  )}
                </li>
              ))}
            </ul>
          ) : null}

          {editor.mode === "new" ? (
            <AddressForm
              address={null}
              headingLevel="h2"
              onSaved={(saved) => onSaved(saved, true)}
              onCancel={() => setEditor({ mode: "closed" })}
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditor({ mode: "new" })}
              className="flex h-14 items-center justify-center gap-2 rounded-panel border-2 border-dashed border-brand-400/70 font-semibold text-brand-700 transition-colors hover:border-brand-500 hover:bg-lavender focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            >
              <Plus aria-hidden="true" className="size-5" />
              Add new address
            </button>
          )}
        </div>
      )}

      <Modal
        open={confirming !== null}
        onClose={closeConfirm}
        role="alertdialog"
        labelledBy="delete-address-title"
        describedBy="delete-address-description"
        initialFocusRef={keepRef}
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h2 id="delete-address-title" className="text-xl font-bold tracking-tight text-ink">
              Delete this address?
            </h2>
            <p id="delete-address-description" className="text-[0.9375rem] text-muted">
              {confirming ? `${confirming.label}: ${addressLine(confirming)} will be removed from your saved addresses.` : null}
              {confirming?.isDefault && list.length > 1 ? " Another saved address will become your default." : null}
            </p>
          </div>
          {deleteError ? <Alert tone="danger">{deleteError}</Alert> : null}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button ref={keepRef} variant="secondary" onClick={closeConfirm} aria-disabled={remove.isPending || undefined}>
              Keep address
            </Button>
            <Button
              variant="danger"
              onClick={onDelete}
              aria-disabled={remove.isPending || undefined}
              aria-busy={remove.isPending || undefined}
              className="bg-danger text-white hover:brightness-110"
            >
              {remove.isPending ? <Spinner /> : null}
              {remove.isPending ? "Deleting…" : "Delete address"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

interface AddressCardProps {
  address: Address;
  settingDefault: boolean;
  busy: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onSetDefault: () => void;
}

function AddressCard({ address, settingDefault, busy, onEdit, onDelete, onSetDefault }: AddressCardProps) {
  const deliverable = isDeliverable(address);
  const headingId = `address-${address.id}-heading`;

  return (
    <article
      aria-labelledby={headingId}
      className={cn(
        "flex flex-col gap-3 rounded-panel border bg-surface p-4 shadow-soft sm:p-5",
        address.isDefault ? "border-brand-300" : "border-line",
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <h2 id={headingId} className="flex min-w-0 items-center gap-2 text-base font-bold text-ink">
          <House aria-hidden="true" className="size-5 shrink-0 text-ink-soft" />
          <span className="truncate">{address.label}</span>
        </h2>
        {address.isDefault ? (
          <Badge tone="soft" size="sm">
            Default address
          </Badge>
        ) : null}
      </header>

      <div className="flex flex-col gap-1">
        <p className="text-[0.9375rem] font-semibold break-words text-ink">{addressLine(address)}</p>
        <p className="text-sm text-muted">{addressRegion(address)}</p>
        {address.landmark ? <p className="text-sm break-words text-muted">Landmark: {address.landmark}</p> : null}
        {address.shortAddress ? <p className="text-sm break-words text-muted">Short address: {address.shortAddress}</p> : null}
        <p className="text-sm text-muted">
          {address.recipientName} · <span className="whitespace-nowrap">{formatPhoneForDisplay(address.recipientPhone)}</span>
        </p>
        {!deliverable ? <p className="text-sm font-semibold text-warning">We don&apos;t deliver to this area right now.</p> : null}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        {address.isDefault ? (
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700">
            <BadgeCheck aria-hidden="true" className="size-4.5" />
            Chosen first at checkout
          </span>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            onClick={onSetDefault}
            aria-disabled={busy || undefined}
            aria-busy={settingDefault || undefined}
            aria-label={`Set ${address.label} as default address`}
          >
            {settingDefault ? <Spinner /> : <BadgeCheck aria-hidden="true" />}
            {settingDefault ? "Saving…" : "Set as default"}
          </Button>
        )}
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`Edit ${address.label} address`}>
            <Pencil aria-hidden="true" />
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={onDelete}
            aria-label={`Delete ${address.label} address`}
            className="text-danger hover:bg-danger-soft hover:text-danger"
          >
            <Trash2 aria-hidden="true" />
            Delete
          </Button>
        </div>
      </footer>
    </article>
  );
}

export function AddressBookSkeleton() {
  return (
    <div role="status" aria-label="Loading your addresses" className="flex flex-col gap-4">
      <Skeleton className="h-44 rounded-panel" />
      <Skeleton className="h-44 rounded-panel" />
      <Skeleton className="h-14 rounded-panel" />
    </div>
  );
}

export function AddressBookPageSkeleton() {
  return (
    <div className="container-page flex max-w-3xl flex-col gap-6 pt-6 pb-32 sm:gap-8 sm:pt-10">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-64 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <AddressBookSkeleton />
    </div>
  );
}
