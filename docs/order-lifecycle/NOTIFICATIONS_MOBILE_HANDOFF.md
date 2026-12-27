# Notifications and mobile handoff (Flutter)

The Flutter source is **not in this repository**: nothing here was implemented or verified on a device. This document lists
every backend change the app should adopt. All changes are additive; existing fields and endpoints keep their contracts.

## Architecture (backend)

1. A status change and its **ORDER_NOTIFICATION outbox job** are committed in one transaction.
2. Right after the commit the notification is stored (`notifications`, id = UUIDv5 of the event key → idempotent) and published
   live over Socket.IO (`notification:new`, `order:status`).
3. Each stored notification gets a **PUSH_DELIVERY job** (FCM `sendEachForMulticast`, high priority, sound, to every registered
   device of the user). Transient failure of all devices → retried with backoff (6 attempts, then dead-letter visible to admins).
   Unregistered tokens are deleted. Partial success is never retried (no duplicate pushes).
4. If the process dies between commit and send, the worker's outbox job recreates the notification (or finds it) — nothing is lost.
5. The **inbox (`GET /notifications`) and tracking API are authoritative**; push is best effort (OS permissions, Doze, iOS limits).

## Device-token lifecycle (unchanged)

`POST /api/v1/notifications/device-token { token, platform: "android"|"ios" }` after login and on every FCM `onTokenRefresh`;
`DELETE /api/v1/notifications/device-token { token }` on logout. Multiple devices per user are supported. Every push carries
`data.targetUserId`: drop a push whose `targetUserId` is not the signed-in user (shared device).

## Push payload

`notification: { title, body }` (already localized to the user's `preferredLanguage`, ar/en) and `data` (strings):

```json
{ "type": "ORDER_STATUS", "notificationId": "8b6c…", "orderId": "01a2…", "orderNumber": "ORE-20261226-1A2B3C4D",
  "status": "PREPARING", "event": "ORDER_PREPARING", "deepLink": "/orders/01a2…", "targetUserId": "…",
  "expectedDeliveryDate": "2026-12-29", "note": "Packed with care" }
```
`event` values: `ORDER_CREATED`, `ORDER_CONFIRMED`, `ORDER_PREPARING`, `ORDER_OUT_FOR_DELIVERY`, `ORDER_DELIVERED`,
`ORDER_READY_FOR_PICKUP`, `ORDER_PICKED_UP`, `ORDER_CANCELLED`, **`ORDER_EXPECTED_DELIVERY`**, **`ORDER_DELIVERY_POSTPONED`**,
**`ORDER_COMPLETED`**; after-sales: `REFUND_REQUEST_*`, **`EXCHANGE_REQUEST_RECEIVED|APPROVED|REJECTED`**, **`EXCHANGE_COMPLETED`**,
**`CANCELLATION_REQUEST_RECEIVED|APPROVED|REJECTED`**, **`RETURN_ITEMS_INSPECTED`** (these also carry `refundRequestId`, `requestType`).
`note` (optional) is the customer-visible admin note of that step; `expectedDeliveryDate` only when the carrier returned one.

Example texts: ar "تم تأكيد طلبك رقم ORE-… وجارٍ تجهيزه. موعد التوصيل المتوقع: الثلاثاء، 29 ديسمبر 2026." /
en "Your order ORE-… has been confirmed and is being prepared. Expected delivery: Tuesday, 29 December 2026."

## App handling

* **Foreground**: FCM `onMessage` → show an in-app banner; if the order screen for `orderId` is open, refetch
  `GET /orders/:id/tracking`. With Socket.IO connected, `order:status { orderId, status, notificationId }` triggers the same refetch.
* **Background / terminated**: the OS shows the notification (notification payload). On tap (`onMessageOpenedApp` /
  `getInitialMessage`): navigate to `deepLink` (`/orders/{orderId}`), then `PATCH /notifications/{notificationId}/read`.
* **Reconnection / missed events**: on app resume and socket reconnect, refetch `GET /notifications/unread-count`,
  `GET /notifications?page=1` and the open order's tracking. Never rely on having received every push.

## New / changed endpoints for the app

| Endpoint | Change |
|---|---|
| `GET /orders/:id` | **added**: `statusLabel {en,ar}`, `timeline[]`, `expectedDeliveryDate`, `tracking`, `completion`, `canConfirmReceipt`; `shipment` adds `normalizedStatus`, `handedOverAt`, `deliveredAt`, `expectedDeliveryDate`. For customers `shipment.cost`, `lastError`, `erpStatus.lastError` are now always `null` (keys kept). `canCancel` is false after the carrier handover. `statusHistory[]` unchanged. |
| `GET /orders/:id/tracking` | **new** (owner only) |
| `POST /orders/:id/received` | now also completes a DELIVERED order inside the 24-hour window; idempotent (200 when already completed); 409 `RECEIPT_NOT_APPLICABLE` for pickup |
| `POST /orders/:id/cancel` | may return 409 `ORDER_HANDED_TO_CARRIER` |
| `GET /orders/:id/after-sales/eligibility`, `POST/GET /orders/:id/after-sales/requests`, `POST/GET /orders/:id/after-sales/evidence` | **new** (AFTER_SALES_API.md) |
| `POST /orders/:id/refund-requests` | same contract; requests may come back `underReview: true`; response adds `requestType`, `underReview`, `policyVersion`, `policyMessage`, `lines`, `evidence`, `priceDifference` |

### Tracking response
```json
{ "orderId": "…", "orderNumber": "ORE-…", "status": "DELIVERED", "fulfillmentType": "DELIVERY",
  "statusLabel": { "en": "Delivered", "ar": "تم التوصيل" },
  "timeline": [
    { "type": "STATUS_CHANGED", "status": "PENDING", "fromStatus": null, "label": { "en": "Order placed", "ar": "تم استلام الطلب" }, "note": null, "occurredAt": "…" },
    { "type": "STATUS_CHANGED", "status": "CONFIRMED", "fromStatus": "PENDING", "label": { "en": "Order confirmed", "ar": "تم تأكيد الطلب" }, "note": "Packed with care", "occurredAt": "…" },
    { "type": "STATUS_CHANGED", "status": "PREPARING", "fromStatus": "CONFIRMED", "label": { "en": "Being prepared", "ar": "جارٍ التجهيز" }, "note": null, "occurredAt": "…" },
    { "type": "EXPECTED_DELIVERY_UPDATED", "status": "PREPARING", "fromStatus": "PREPARING", "label": { "en": "Expected delivery date", "ar": "موعد التوصيل المتوقع" }, "note": null, "occurredAt": "…", "expectedDeliveryDate": "2026-12-29" },
    { "type": "STATUS_CHANGED", "status": "DELIVERED", "fromStatus": "OUT_FOR_DELIVERY", "label": { "en": "Delivered", "ar": "تم التوصيل" }, "note": null, "occurredAt": "…" } ],
  "tracking": { "carrier": "LOGESTECHS", "status": "DELIVERED", "rawStatus": null, "trackingNumber": "LGT7001", "trackingUrl": null,
    "expectedDelivery": { "date": "2026-12-29", "kind": "DATE" }, "expectedDeliveryRaw": null, "handedOverAt": "…", "deliveredAt": "…", "lastEventAt": "…", "exception": null },
  "expectedDeliveryDate": "2026-12-29",
  "completion": { "state": "AWAITING_CONFIRMATION", "receivedAt": "…", "receiptConfirmedAt": null, "autoCompleteDueAt": "…", "completedAt": null, "source": null },
  "canConfirmReceipt": true, "canCancel": false, "pickup": null }
```
`completion.state`: `NOT_RECEIVED`, `AWAITING_CONFIRMATION` (show "Confirm receipt" + "completes automatically at …"),
`COMPLETED` (`source`: CUSTOMER_CONFIRMATION, AUTO_TIMEOUT, PICKUP_COLLECTION), `DELIVERED_LEGACY` (delivered before this release).
Display dates in Asia/Riyadh; `expectedDeliveryDate` is a calendar date (do not shift it by time zone).

### Status notes
The admin note of a step is in the timeline entry's `note`, in the notification body ("Note from ORE Care: …" / "ملاحظة من ORE Care: …")
and in push `data.note`. Internal notes never reach the app.

### Localized policy messages
Every eligibility action carries `message { en, ar }`; error responses of `POST /after-sales/requests` carry
`error.details.messages { en, ar }`. Show the message matching the app language; do not build policy text in the app.
