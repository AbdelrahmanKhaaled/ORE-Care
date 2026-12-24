"use client";

import { ModalDialog } from "@/design-system/components/modals";
import { BrandButton } from "@/design-system/components/buttons";
import { APP_DIRECTION, APP_LOCALE } from "@/lib/constants";

export const ERP_GATE_COPY = {
  ar: {
    title: "الطلب بانتظار موافقة نظام ERP",
    body: "لم تتم الموافقة على هذا الطلب بعد من خلال نظام INBUCO ERP. يمكنك تغيير حالة الطلب إلى قيد التجهيز بعد استلام الموافقة.",
    button: "حسنًا",
  },
  en: {
    title: "Awaiting ERP Approval",
    body: "This order has not yet been approved in INBUCO ERP. You can move the order to Preparing once ERP approval has been received.",
    button: "OK",
  },
} as const;

type ErpGateLocale = keyof typeof ERP_GATE_COPY;

/**
 * Shown instead of calling the API when a CONFIRMED order is moved to Preparing before INBUCO ERP approved it.
 * Follows the dashboard's language convention: a single language, the app locale (`APP_LOCALE`, currently `en`/`ltr`).
 * Arabic is kept in the message table so it renders (rtl) as soon as the dashboard gains an Arabic locale.
 */
export function ErpApprovalRequiredDialog({
  onClose,
  locale = APP_LOCALE,
  direction = APP_DIRECTION,
}: {
  onClose: () => void;
  locale?: ErpGateLocale;
  direction?: "ltr" | "rtl";
}) {
  const copy = ERP_GATE_COPY[locale];
  const dir = locale === "ar" ? "rtl" : direction;
  return (
    <ModalDialog
      isOpen
      onClose={onClose}
      title={copy.title}
      footer={
        <BrandButton size="sm" onClick={onClose}>
          {copy.button}
        </BrandButton>
      }
    >
      <p dir={dir} lang={locale} className="text-sm leading-relaxed text-foreground/80">
        {copy.body}
      </p>
    </ModalDialog>
  );
}
