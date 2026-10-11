"use client";

import { Check, ChevronRight } from "lucide-react";
import Link from "next/link";

import { NOTIFICATION_ICONS, notificationIconKey } from "@/features/notifications/components/notification-icon";
import { NOTIFICATION_TYPE_LABELS, notificationHref, relativeTime } from "@/features/notifications/lib/notifications";
import { formatOrderDateTime } from "@/features/orders/lib/orders";
import { cn } from "@/lib/utils";
import type { CustomerNotification } from "@/types/notification";

export function notificationItemId(id: string) {
  return `notification-${id}`;
}

interface NotificationItemProps {
  notification: CustomerNotification;
  now: Date;
  /** Opening an unread notification marks it read on the way. */
  onOpen: (notification: CustomerNotification) => void;
  onMarkRead: (notification: CustomerNotification) => void;
  marking: boolean;
}

/** One notification card from the app: type icon, bold title, message, time and the unread dot. */
export function NotificationItem({ notification, now, onOpen, onMarkRead, marking }: NotificationItemProps) {
  const { id, title, message, createdAt, isRead, type } = notification;
  const href = notificationHref(notification);
  const Icon = NOTIFICATION_ICONS[notificationIconKey(notification)];
  const titleId = `${notificationItemId(id)}-title`;
  const unreadLabel = isRead ? null : (
    <>
      <span className="sr-only">Unread:</span>{" "}
    </>
  );

  return (
    <article
      id={notificationItemId(id)}
      tabIndex={-1}
      aria-labelledby={titleId}
      className={cn(
        "relative flex items-start gap-3.5 rounded-card border p-4 transition-[box-shadow,border-color,background-color] outline-none sm:gap-4 sm:p-5",
        "has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-brand-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
        isRead ? "border-line bg-surface" : "border-brand-200 bg-brand-50/70 shadow-soft",
        href && "hover:border-brand-300 hover:shadow-lift",
      )}
    >
      <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-sm bg-lavender text-brand-600 sm:size-12">
        <Icon className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-[0.6875rem] font-bold tracking-[0.12em] text-brand-600 uppercase">{NOTIFICATION_TYPE_LABELS[type] ?? "Update"}</p>
        <h3 id={titleId} className={cn("text-[0.9375rem] leading-snug break-words text-ink", isRead ? "font-semibold" : "font-bold")}>
          {href ? (
            <Link
              href={href}
              onClick={() => onOpen(notification)}
              className="outline-none after:absolute after:inset-0 after:rounded-card after:content-['']"
            >
              {unreadLabel}
              {title}
            </Link>
          ) : (
            <>
              {unreadLabel}
              {title}
            </>
          )}
        </h3>
        <p className="text-sm leading-relaxed break-words text-muted">{message}</p>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <time dateTime={createdAt} title={formatOrderDateTime(createdAt)} className="text-[0.8125rem] font-medium text-ink-soft">
            {relativeTime(createdAt, now)}
          </time>
          {isRead ? null : (
            <button
              type="button"
              onClick={() => onMarkRead(notification)}
              disabled={marking}
              aria-label={`Mark “${title}” as read`}
              className="relative z-10 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.8125rem] font-semibold text-brand-700 transition-colors hover:bg-lavender focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:opacity-60"
            >
              <Check aria-hidden="true" className="size-3.5" />
              Mark as read
            </button>
          )}
        </div>
      </div>
      <div aria-hidden="true" className="flex shrink-0 flex-col items-center gap-3 self-stretch">
        {isRead ? <span className="size-2.5" /> : <span className="mt-1.5 size-2.5 rounded-full bg-brand-600 ring-4 ring-brand-100" />}
        {href ? <ChevronRight className="my-auto size-4 text-brand-600" /> : null}
      </div>
    </article>
  );
}
