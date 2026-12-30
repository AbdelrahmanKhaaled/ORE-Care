# ORÈ CARE — Notifications Module API Specification

**Document Version:** 1.0.0  
**Status:** Implemented (infrastructure + mock delivery)  
**Date:** 2026-09-28  
**Base Path:** `/api/notifications` (also mounted under `/api/v1/notifications`)  
**Security:** Bearer JWT access token required on all endpoints  

---

## 1. Overview

This module provides in-app notifications for customers, plus an internal service that other modules can call to notify users.

Not included in this phase: Firebase FCM, email, SMS, or any external service. Delivery is simulated by `MockNotificationProvider`.

### Data model (existing schema)

```prisma
model Notification {
  id        String
  userId    String
  type      NotificationType   // ORDER_STATUS | PROMOTION | ROUTINE | SYSTEM
  title     String  @db.VarChar(150)
  body      String  @db.VarChar(500)
  data      Json?              // client payload, e.g. { "orderId": "..." }
  readAt    DateTime?          // null = unread
  createdAt DateTime
}
```

The schema has no boolean "read" column. `isRead` is derived from `readAt !== null`.

---

## 2. Notification Flow

```
Other module (e.g. Orders)
   └─ notificationsModule.service.notify({ userId, type, title, message, data? })
        1. Validate the payload (UUID user, known type, title ≤ 150, message ≤ 500)
        2. INSERT Notification (unread)          <- source of truth for the in-app inbox
        3. For each configured provider: provider.send(notification)
             - run in parallel (Promise.allSettled)
             - failures are logged and never fail notify()
        4. Return the stored notification

Customer app
   ├─ GET   /api/notifications               (inbox, paginated, filters)
   ├─ GET   /api/notifications/unread-count  (badge)
   ├─ PATCH /api/notifications/:id/read
   └─ PATCH /api/notifications/read-all
```

No existing module calls `notify()` yet. Wiring order-status or promotion events belongs to future phases.

---

## 3. Provider Architecture (`notification.provider.ts`)

```ts
interface NotificationProvider {
  readonly name: string;
  send(notification: OutgoingNotification): Promise<NotificationDeliveryResult>;
}

interface OutgoingNotification { id; userId; type; title; message; data }
interface NotificationDeliveryResult { provider: string; delivered: boolean; externalId?: string }
```

- **Default.** `MockNotificationProvider` logs at debug level and returns `{ provider: 'mock', delivered: true, externalId: 'mock-<id>' }`. It makes no network calls.
- **Adding channels.** Implement the interface (for example `FcmPushProvider` or `EmailProvider`) and pass one or more providers to the module:

```ts
createNotificationsModule({
  database: prisma,
  providers: [new FcmPushProvider(...), new EmailProvider(...)],
});
```

The service, routes and storage do not change.

---

## 4. Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/notifications` | User's notifications, newest first |
| `GET` | `/api/notifications/unread-count` | Unread count |
| `PATCH` | `/api/notifications/:id/read` | Mark one as read (idempotent) |
| `PATCH` | `/api/notifications/read-all` | Mark all unread as read |

### `GET /api/notifications`

| Query | Type | Default | Notes |
|---|---|---|---|
| `page` | int | 1 | ≥ 1 |
| `limit` | int | 20 | 1–100 |
| `unread` | `true` \| `false` | — | `true` = unread only, `false` = read only |
| `type` | enum | — | `ORDER_STATUS`, `PROMOTION`, `ROUTINE`, `SYSTEM` |

```json
{
  "success": true,
  "message": "Notifications retrieved successfully",
  "data": {
    "items": [
      {
        "id": "01923f70-0000-7000-8000-000000000001",
        "type": "ORDER_STATUS",
        "title": "Order delivered",
        "message": "Your order ORE-1001 has been delivered.",
        "data": { "orderNumber": "ORE-1001" },
        "isRead": false,
        "readAt": null,
        "createdAt": "2026-09-28T12:00:00.000Z"
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
  }
}
```

The DB column `body` is returned as `message`. `userId` is never returned.

`ROUTINE` is a reminder the customer turned on for their [skin routine](skin-routine.md). Its `data` is `{ "event": "ROUTINE_REMINDER", "routineId", "period" }`. The text names no product and nothing about the customer's skin.

### `GET /api/notifications/unread-count`

```json
{ "success": true, "message": "Unread count retrieved successfully", "data": { "unreadCount": 3 } }
```

### `PATCH /api/notifications/:id/read`

The response is `200` with the updated notification. If the notification is already read, it is returned unchanged and the original `readAt` is kept.

### `PATCH /api/notifications/read-all`

```json
{ "success": true, "message": "All notifications marked as read", "data": { "updatedCount": 2 } }
```

---

### Language of notification text

Every order-status notification (CONFIRMED … CANCELLED) ends with the customer-facing admin note of that transition when one was entered (`Note from ORE Care: …` / `ملاحظة من ORE Care: …`) and carries it as `data.note` (absent without a note). Refund-request notifications (`REFUND_REQUEST_*`, see [refund-requests.md](refund-requests.md)) do the same and put the request status in `data.refundStatus` (never `data.status`).

Order notification titles and bodies are stored and pushed in the recipient's `preferredLanguage` (`PATCH /users/me`): Arabic for `"ar"`, English for `"en"` and for any missing, null or unsupported value. All texts live in `backend/src/modules/notifications/notification-templates.ts`. Only the title and body are translated; `data` is identical in both languages. INBUCO order.confirmed / order.cancelled notifications use the same mechanism.

### FCM `data` payload (push)

Every value is a string. An order status push carries:

```json
{
  "orderId": "…",
  "orderNumber": "ORE-20261209-ABCD1234",
  "status": "CONFIRMED",
  "deepLink": "/orders/…",
  "notificationId": "…",
  "type": "ORDER_STATUS",
  "targetUserId": "…"
}
```

`targetUserId` (BG-17) is the user id of the recipient and is set on **every push sent to specific users**: each user's devices receive their own id, and it always overrides any value a caller put in `data`. The app should not display a push whose `targetUserId` is not the signed-in user. A broadcast to every device, or a send to explicit device tokens, has no individual recipient, so it carries no `targetUserId`.

---

## 5. Security

- Every route requires the `authenticate` middleware. The user id always comes from the token, and none is accepted from the request.
- Queries are always scoped to the user. Another user's notification returns `404`, so its existence is not disclosed.
- Internal fields such as `userId` are not exposed.

---

## 6. Errors

| Status | Code | When |
|---|---|---|
| 401 | `UNAUTHORIZED` | Missing or invalid token |
| 404 | `NOT_FOUND` | Notification missing or owned by another user |
| 422 | `VALIDATION_ERROR` | Invalid UUID, pagination, `unread` or `type` |
