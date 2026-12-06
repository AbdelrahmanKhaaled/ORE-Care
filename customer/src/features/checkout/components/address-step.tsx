"use client";

import { House, MapPinned, Pencil, Plus } from "lucide-react";
import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { AddressForm } from "@/features/checkout/components/address-form";
import { useAddresses } from "@/features/checkout/hooks/use-checkout";
import { addressLine, addressRegion, isDeliverable } from "@/features/checkout/lib/checkout";
import { formatPhoneForDisplay } from "@/lib/phone";
import { cn } from "@/lib/utils";
import type { Address } from "@/types/address";

type Editor = { mode: "closed" } | { mode: "new" } | { mode: "edit"; address: Address };

interface AddressStepProps {
  selectedId: string | null;
  onSelect: (addressId: string) => void;
  /** Shown above the list, e.g. when the chosen address stopped being deliverable. */
  notice?: string | null;
}

/** Saved addresses as radio cards, plus inline add and edit. */
export function AddressStep({ selectedId, onSelect, notice }: AddressStepProps) {
  const addresses = useAddresses();
  const [editor, setEditor] = useState<Editor>({ mode: "closed" });

  if (addresses.isError && !addresses.data) {
    return (
      <ErrorState
        title="Your addresses didn't load"
        description="We couldn't load your saved addresses. Please try again."
        onRetry={() => void addresses.refetch()}
        retrying={addresses.isFetching}
        className="py-6"
      />
    );
  }

  if (!addresses.data) {
    return (
      <div role="status" aria-label="Loading your addresses" className="flex flex-col gap-3">
        <Skeleton className="h-36 rounded-panel" />
        <Skeleton className="h-16 rounded-panel" />
      </div>
    );
  }

  const list = addresses.data;
  const onSaved = (address: Address) => {
    setEditor({ mode: "closed" });
    if (isDeliverable(address)) onSelect(address.id);
  };

  return (
    <div className="flex flex-col gap-4">
      {notice ? <Alert tone="warning">{notice}</Alert> : null}

      {list.length === 0 && editor.mode === "closed" ? (
        <div className="flex flex-col items-center gap-2 rounded-panel border border-dashed border-brand-300 bg-lavender/60 px-6 py-8 text-center">
          <MapPinned aria-hidden="true" className="size-8 text-brand-500" />
          <p className="font-semibold text-ink">No saved addresses yet</p>
          <p className="text-sm text-muted">Add where you&apos;d like your order delivered.</p>
        </div>
      ) : null}

      {list.length > 0 ? (
        <fieldset className="flex flex-col gap-3">
          <legend className="sr-only">Choose a delivery address</legend>
          {list.map((address) =>
            editor.mode === "edit" && editor.address.id === address.id ? (
              <AddressForm key={address.id} address={address} onSaved={onSaved} onCancel={() => setEditor({ mode: "closed" })} />
            ) : (
              <AddressOption
                key={address.id}
                address={address}
                selected={address.id === selectedId}
                onSelect={() => onSelect(address.id)}
                onEdit={() => setEditor({ mode: "edit", address })}
              />
            ),
          )}
        </fieldset>
      ) : null}

      {editor.mode === "new" ? (
        <AddressForm address={null} onSaved={onSaved} onCancel={list.length > 0 ? () => setEditor({ mode: "closed" }) : undefined} />
      ) : editor.mode === "closed" ? (
        <button
          type="button"
          onClick={() => setEditor({ mode: "new" })}
          className="flex h-14 items-center justify-center gap-2 rounded-panel border-2 border-dashed border-brand-400/70 font-semibold text-brand-700 transition-colors hover:border-brand-500 hover:bg-lavender focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          <Plus aria-hidden="true" className="size-5" />
          Add new address
        </button>
      ) : null}
    </div>
  );
}

interface AddressOptionProps {
  address: Address;
  selected: boolean;
  onSelect: () => void;
  onEdit: () => void;
}

function AddressOption({ address, selected, onSelect, onEdit }: AddressOptionProps) {
  const deliverable = isDeliverable(address);
  const inputId = `address-option-${address.id}`;

  return (
    <div
      className={cn(
        "relative flex flex-col gap-3 rounded-panel border bg-surface p-4 shadow-soft transition-colors has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-brand-500 sm:p-5",
        selected ? "border-brand-500 bg-brand-50/60" : "border-line hover:border-brand-200",
        !deliverable && "opacity-70",
      )}
    >
      <label htmlFor={inputId} className={cn("flex items-start gap-3", deliverable ? "cursor-pointer" : "cursor-not-allowed")}>
        <input
          id={inputId}
          type="radio"
          name="delivery-address"
          value={address.id}
          checked={selected}
          disabled={!deliverable}
          onChange={onSelect}
          className="mt-1 size-5 shrink-0 cursor-pointer accent-brand-600 disabled:cursor-not-allowed"
        />
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="flex flex-wrap items-center gap-2">
            <House aria-hidden="true" className="size-4.5 text-ink-soft" />
            <span className="font-bold text-ink">{address.label}</span>
            {address.isDefault ? (
              <Badge tone="soft" size="sm">
                Default
              </Badge>
            ) : null}
          </span>
          <span className="text-[0.9375rem] font-semibold break-words text-ink">{addressLine(address)}</span>
          <span className="text-sm text-muted">{addressRegion(address)}</span>
          {address.landmark ? <span className="text-sm text-muted">Landmark: {address.landmark}</span> : null}
          {address.shortAddress ? <span className="text-sm text-muted">Short address: {address.shortAddress}</span> : null}
          <span className="text-sm text-muted">
            {address.recipientName} · <span className="whitespace-nowrap">{formatPhoneForDisplay(address.recipientPhone)}</span>
          </span>
          {!deliverable ? (
            <span className="text-sm font-semibold text-warning">We don&apos;t deliver to this area right now.</span>
          ) : null}
        </span>
      </label>
      <div className="flex justify-end border-t border-line pt-2">
        <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`Edit ${address.label} address`}>
          <Pencil aria-hidden="true" />
          Edit
        </Button>
      </div>
    </div>
  );
}
