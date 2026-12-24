"use client";

import * as React from "react";
import { CopyIcon, EyeIcon } from "lucide-react";
import { toast } from "sonner";
import { BrandButton } from "@/design-system/components/buttons";
import { ModalDialog } from "@/design-system/components/modals";
import { isApiError, apiErrorReason } from "@/types/api-error";
import { revealPayoutDestination, type PayoutDestination } from "@/services/api/refund-requests.api";

/**
 * Shows the customer's IBAN / e-wallet to an authorised payout operator. The destination is fetched only after an explicit
 * confirmation (the server audits every access), is kept in component state only (never in the query cache) and disappears
 * when the dialog closes.
 */
export function RevealPayoutDialog({ requestId, onClose }: { requestId: string; onClose: () => void }) {
  const [value, setValue] = React.useState<PayoutDestination | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function reveal() {
    setPending(true);
    setError(null);
    try {
      setValue(await revealPayoutDestination(requestId));
    } catch (err) {
      const reason = apiErrorReason(err);
      if (isApiError(err) && err.status === 403) setError("You are not authorised to reveal payout destinations. Ask a super admin for the “Reveal Refund Payout Destination” permission.");
      else if (reason === "PAYOUT_DECRYPTION_FAILED") setError("The stored destination failed its integrity check. Do not pay; contact engineering.");
      else if (reason === "PAYOUT_ENCRYPTION_NOT_CONFIGURED") setError("Payout encryption is not configured on the server.");
      else if (isApiError(err) && err.status === 409) setError("There is no payout destination to reveal in this state.");
      else setError("The destination could not be revealed right now (the access could not be audited or the server failed). Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <ModalDialog
      isOpen
      onClose={onClose}
      title="Payout destination"
      description="Sensitive customer financial data"
      footer={
        <>
          <BrandButton variant="outline" size="sm" onClick={onClose}>Close</BrandButton>
          {value ? null : (
            <BrandButton size="sm" onClick={reveal} isLoading={pending}>
              <EyeIcon className="size-3.5" aria-hidden="true" /> Reveal and audit
            </BrandButton>
          )}
        </>
      }
    >
      {value ? (
        <div className="flex flex-col gap-2" data-testid="revealed-destination">
          <p className="text-xs text-muted-foreground">{value.payoutMethod === "IBAN" ? "IBAN" : "E-wallet"} — pay exactly this destination, then close this window.</p>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
            <code dir="ltr" className="break-all text-sm font-semibold">{value.destination}</code>
            <BrandButton
              size="sm"
              variant="outline"
              aria-label="Copy destination"
              onClick={() => {
                void navigator.clipboard?.writeText(value.destination).then(() => toast.success("Copied"));
              }}
            >
              <CopyIcon className="size-3.5" aria-hidden="true" />
            </BrandButton>
          </div>
        </div>
      ) : (
        <p className="text-xs leading-relaxed text-foreground/80">
          Revealing the full IBAN / e-wallet is recorded in the audit log with your name and the time. Only do this to make the transfer.
        </p>
      )}
      {error ? <p role="alert" className="mt-2 text-xs text-destructive">{error}</p> : null}
    </ModalDialog>
  );
}
