"use client";

import { Bell, BellRing, CheckCheck, ChevronLeft, ChevronRight, Package } from "lucide-react";
import Link from "next/link";
import { type KeyboardEvent, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ACCOUNT_PATH } from "@/features/account/lib/profile";
import { CONTINUE_SHOPPING_HREF } from "@/features/cart/components/order-summary";
import { NotificationItem, notificationItemId } from "@/features/notifications/components/notification-item";
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
  useUnreadNotificationCount,
} from "@/features/notifications/hooks/use-notifications";
import { groupByDay, notificationActionError } from "@/features/notifications/lib/notifications";
import { ORDERS_PATH } from "@/features/orders/lib/orders";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CustomerNotification, NotificationFilter } from "@/types/notification";

const FILTERS: { value: NotificationFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
];

const HEADING_ID = "notifications-title";

function focusById(id: string) {
  requestAnimationFrame(() => document.getElementById(id)?.focus());
}

/** `/account/notifications`: the app's Notifications screen, grouped by day, newest first. */
export function NotificationsView() {
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const [page, setPage] = useState(1);
  const [announcement, setAnnouncement] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const tabRefs = useRef<Record<NotificationFilter, HTMLButtonElement | null>>({ all: null, unread: null });

  const notifications = useNotifications(filter, page);
  const unread = useUnreadNotificationCount();
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();

  const data = notifications.data;
  const switching = notifications.isPlaceholderData;
  const unreadCount = unread.data ?? data?.items.filter((item) => !item.isRead).length ?? 0;
  const totalPages = data?.pagination.totalPages ?? 1;

  // Marking the last unread items read can empty a later page of the unread list.
  if (data && !switching && data.items.length === 0 && page > 1) {
    setPage(Math.max(1, Math.min(totalPages, page - 1)));
  }

  const select = (next: NotificationFilter, focus = false) => {
    if (focus) tabRefs.current[next]?.focus();
    if (next === filter) return;
    setFilter(next);
    setPage(1);
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = FILTERS.findIndex((item) => item.value === filter);
    const keys: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: FILTERS.length - 1 };
    const target = keys[event.key];
    if (target === undefined) return;
    event.preventDefault();
    select(FILTERS[(target + FILTERS.length) % FILTERS.length]!.value, true);
  };

  const fail = (error: unknown) => {
    const message = notificationActionError(error);
    setProblem(message);
    setAnnouncement(message);
  };

  const onMarkRead = (notification: CustomerNotification) => {
    setProblem(null);
    focusById(notificationItemId(notification.id));
    markRead.mutate(notification.id, {
      onSuccess: () => setAnnouncement(`“${notification.title}” marked as read.`),
      onError: fail,
    });
  };

  const onOpen = (notification: CustomerNotification) => {
    if (!notification.isRead) markRead.mutate(notification.id);
  };

  const onMarkAll = () => {
    if (markAll.isPending) return;
    setProblem(null);
    focusById(HEADING_ID);
    markAll.mutate(undefined, {
      onSuccess: () => setAnnouncement("All notifications marked as read."),
      onError: fail,
    });
  };

  const now = new Date(notifications.dataUpdatedAt || 0);

  let body;
  if (!data) {
    body = notifications.isError ? (
      <ErrorState
        title="Your notifications didn't load"
        description="We couldn't load your notifications right now. Please try again."
        onRetry={() => void notifications.refetch()}
        retrying={notifications.isFetching}
      />
    ) : (
      <NotificationsSkeleton />
    );
  } else if (data.items.length === 0 && !switching) {
    body =
      filter === "unread" ? (
        <EmptyState
          icon={CheckCheck}
          title="You're all caught up"
          description="You've read every notification."
          action={
            <Button variant="secondary" size="lg" onClick={() => select("all")}>
              Show all notifications
            </Button>
          }
        />
      ) : (
        <EmptyState
          icon={Bell}
          title="No notifications yet"
          description="Order updates, offers and reminders from ORÈ CARE will appear here."
          action={
            <ButtonLink href={CONTINUE_SHOPPING_HREF} size="lg">
              Start shopping
            </ButtonLink>
          }
        />
      );
  } else {
    body = (
      <div className={cn("flex flex-col gap-7 transition-opacity", switching && "opacity-60")}>
        {groupByDay(data.items, now).map((group) => {
          const groupId = `notifications-${group.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
          return (
            <section key={group.label} aria-labelledby={groupId} className="flex flex-col gap-3">
              <h2 id={groupId} className="text-base font-bold tracking-tight text-ink">
                {group.label}
              </h2>
              <ul className="flex flex-col gap-3">
                {group.items.map((item) => (
                  <li key={item.id}>
                    <NotificationItem
                      notification={item}
                      now={now}
                      onOpen={onOpen}
                      onMarkRead={onMarkRead}
                      marking={markRead.isPending && markRead.variables === item.id}
                    />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        {totalPages > 1 ? (
          <nav aria-label="Notification pages" className="flex items-center justify-between gap-3 pt-1">
            <Button variant="secondary" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1 || switching}>
              <ChevronLeft aria-hidden="true" />
              Previous
            </Button>
            <span className="text-sm font-medium text-muted">
              Page {page} of {totalPages}
            </span>
            <Button variant="secondary" onClick={() => setPage((value) => value + 1)} disabled={page >= totalPages || switching}>
              Next
              <ChevronRight aria-hidden="true" />
            </Button>
          </nav>
        ) : null}
      </div>
    );
  }

  return (
    <div className="container-page flex flex-col gap-6 pt-6 pb-32 sm:gap-8 sm:pt-10 md:pb-20">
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
          <h1 id={HEADING_ID} tabIndex={-1} className="text-2xl font-bold tracking-tight text-ink outline-none sm:text-3xl">
            Notifications
          </h1>
          <p className="text-sm text-muted">Order updates, offers and reminders, newest first.</p>
        </div>
      </header>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label="Notifications" className="flex gap-2">
              {FILTERS.map(({ value, label }) => {
                const selected = value === filter;
                return (
                  <button
                    key={value}
                    ref={(node) => {
                      tabRefs.current[value] = node;
                    }}
                    type="button"
                    role="tab"
                    id={`notifications-tab-${value}`}
                    aria-selected={selected}
                    aria-controls="notifications-panel"
                    tabIndex={selected ? 0 : -1}
                    onClick={() => select(value)}
                    onKeyDown={onTabKeyDown}
                    className={cn(
                      "inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
                      selected ? "bg-brand-600 text-white shadow-glow" : "bg-lavender text-brand-700 hover:bg-lavender-strong",
                    )}
                  >
                    {label}
                    {value === "unread" && unreadCount > 0 ? (
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[0.6875rem] font-bold tabular-nums",
                          selected ? "bg-white/25 text-white" : "bg-brand-600 text-white",
                        )}
                      >
                        {unreadCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            {unreadCount > 0 ? (
              <Button variant="link" onClick={onMarkAll} aria-disabled={markAll.isPending || undefined} className="underline">
                <CheckCheck aria-hidden="true" />
                Mark all as read
              </Button>
            ) : null}
          </div>

          {problem ? (
            <Alert tone="danger" title="Your notifications weren't updated">
              {problem}
            </Alert>
          ) : null}

          <section
            id="notifications-panel"
            role="tabpanel"
            aria-labelledby={`notifications-tab-${filter}`}
            aria-busy={!data || switching || undefined}
            className="flex flex-col"
          >
            {body}
          </section>
        </div>

        <aside aria-label="Notification summary" className="flex flex-col gap-4 max-lg:hidden lg:sticky lg:top-28">
          <div className="relative isolate flex flex-col gap-4 overflow-hidden rounded-panel bg-brand-gradient-deep p-6 text-white shadow-glow">
            <span aria-hidden="true" className="absolute -top-16 -right-14 -z-10 size-48 rounded-full bg-white/10 blur-2xl" />
            <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-white/20 ring-2 ring-white/40 backdrop-blur-md">
              <BellRing className="size-6" />
            </span>
            <div className="flex flex-col gap-1">
              <p className="font-display text-3xl leading-tight font-semibold">
                {unread.data === undefined ? "Your updates" : unreadCount > 0 ? formatCount(unreadCount, "unread update") : "All caught up"}
              </p>
              <p className="text-sm text-white/80">We&apos;ll let you know here when your order moves or something new is waiting for you.</p>
            </div>
          </div>
          <Link
            href={ORDERS_PATH}
            className="flex items-center gap-3 rounded-card border border-line bg-surface p-4 shadow-soft transition-[box-shadow,border-color] hover:border-brand-200 hover:shadow-lift focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          >
            <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-sm bg-lavender text-brand-600">
              <Package className="size-5" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-bold text-ink">My orders</span>
              <span className="text-[0.8125rem] text-muted">Track every order step by step</span>
            </span>
            <ChevronRight aria-hidden="true" className="size-4 text-brand-600" />
          </Link>
        </aside>
      </div>
    </div>
  );
}

function NotificationsSkeleton() {
  return (
    <div role="status" aria-label="Loading your notifications" className="flex flex-col gap-3">
      <Skeleton className="mb-1 h-5 w-20" />
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton key={index} className="h-32 rounded-card" />
      ))}
    </div>
  );
}

export function NotificationsPageSkeleton() {
  return (
    <div className="container-page flex flex-col gap-6 pt-6 pb-32 sm:gap-8 sm:pt-10">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <NotificationsSkeleton />
    </div>
  );
}
