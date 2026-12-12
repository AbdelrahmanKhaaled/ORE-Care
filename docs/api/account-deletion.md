# Account deletion workflow

A customer who asks to delete their account is deleted **at once only when nothing is in flight**. If orders are still
being fulfilled, the account is left untouched and a *deletion request* is recorded; the customer can follow it and
withdraw it, and an administrator decides it from the dashboard.

Base path `/api/v1` (also `/api`). All responses use the standard envelope (`success`, `message`, `data`; errors:
`error.code`, `error.details`).

## Which orders block deletion

Server-side only (the client never sends order ids):

| Blocks | Rule |
|---|---|
| Yes | `PENDING`, `CONFIRMED`, `PREPARING`, `READY_FOR_PICKUP`, `OUT_FOR_DELIVERY` — the set the app already calls *current orders* (`CURRENT_ORDER_STATUSES`) |
| Yes | `DELIVERED` order whose return request is still open (`PENDING`, `APPROVED`, `RETURN_IN_PROGRESS`, `RETURNED`, `REFUND_PENDING`) |
| No | `DELIVERED`, `PICKED_UP`, `CANCELLED` (final); returns that are `REJECTED`, `REFUNDED`, `COMPLETED` |

> **Business decision needed.** The repository had no written rule for which orders block deletion (the previous
> `DELETE /users/me` ignored orders). The set above reuses the existing "current order" definition; counting open
> returns is an added assumption. Change `CURRENT_ORDER_STATUSES` / `OPEN_RETURN_STATUSES`
> (`account-deletion.repository.ts`) if policy differs.

Each evaluation stores `blockingOrders` (`[{ id, orderNumber, status }]`, at most 50), `blockingOrderCount` (true total)
and `lastEvaluatedAt`. The check is repeated **inside the deletion transaction**, after the account row is locked.

## Customer endpoints (Bearer customer token; the user is always the token owner)

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/users/me/account-deletion` | Request deletion |
| `GET` | `/users/me/account-deletion` | Status of the latest request (re-evaluates open requests) |
| `POST` | `/users/me/account-deletion/cancel` | Withdraw the open request. Optional body `{ "reason": "<=500 chars" }` |
| `DELETE` | `/users/me` , `/auth/me` | Unchanged for the app: same logic as `POST` (200 `{deleted:true,deletedAt}` or 202 when blocked) |

`POST` / `DELETE`:

* **200** `{ "deleted": true, "deletedAt": "…" }` — no blockers: anonymized exactly as before (sessions, refresh tokens,
  device tokens, biometric keys and personal data removed; order/payment/loyalty/coupon records kept) and a `COMPLETED`
  request is recorded.
* **202** — blocked; account untouched:

```json
{ "success": true,
  "message": "Account deletion is pending: finish or wait for your active orders, then the request can be processed",
  "data": { "deleted": false, "id": "0198…", "status": "BLOCKED_BY_ACTIVE_ORDERS", "blockingOrderCount": 2,
            "blockingOrders": [ { "id": "…", "orderNumber": "ORE-…", "status": "PENDING" } ],
            "lastEvaluatedAt": "…", "requestedAt": "…", "resolvedAt": null, "resolutionReason": null, "cancellable": true } }
```

A customer has at most one open request; repeating the call returns it (no new row).

`GET` returns the same object without `deleted` (never administrator ids or the IP). **404** when the customer never
asked. `cancel`: **200** with `status: CANCELLED`; **404** nothing to cancel; **409**
`ACCOUNT_DELETION_NOT_CANCELLABLE` (`error.details.status` = current status) when already resolved.
Administrator accounts get **403**.

## Administrator endpoints

Behind the existing admin auth (`ADMIN` or `SUPER_ADMIN`) plus existing permissions — **no new permission was created**:

| Method | Path | Permission |
|---|---|---|
| `GET` | `/admin/account-deletion-requests?status=&page=&limit=` | `USERS_VIEW` |
| `GET` | `/admin/account-deletion-requests/:id` | `USERS_VIEW` |
| `POST` | `/admin/account-deletion-requests/:id/approve` body `{ "note"?: string }` | `USERS_DELETE` ("Remove user accounts") |
| `POST` | `/admin/account-deletion-requests/:id/reject` body `{ "reason": string }` (required, ≤500) | `USERS_DELETE` |

`SUPER_ADMIN` bypasses permissions as everywhere else. List: `{ items, pagination: { page, limit, total, totalPages } }`,
`limit` ≤ 100, `status` is any status below; invalid values → **422**. Items add `userId`, `customer`
(`id, fullName, phoneE164, email, accountDeleted`), `requestedIp`, `approvedAt`, `approvedBy`, `resolvedBy`, `updatedAt`.
Open rows are re-evaluated when listed or opened, so the blocking count is never stale.

`approve` re-checks the orders and then deletes the account and completes the request **in one transaction**.
409 with `error.details.reason`:
`ACCOUNT_DELETION_BLOCKED_BY_ACTIVE_ORDERS` (blockers exist) or `ACCOUNT_DELETION_INVALID_TRANSITION`
(not `PENDING`, e.g. cancelled/rejected/already approved).

## State machine

```
(none) ──no blockers──────────────▶ COMPLETED            (immediate deletion, recorded)
(none) ──blockers─────────────────▶ BLOCKED_BY_ACTIVE_ORDERS
BLOCKED_BY_ACTIVE_ORDERS ⇄ PENDING   re-evaluation (orders finished / new blocking orders)
BLOCKED | PENDING | APPROVED ─────▶ CANCELLED            customer withdraws
BLOCKED | PENDING ────────────────▶ REJECTED             administrator, reason required
PENDING ──approve─────────────────▶ (APPROVED →) COMPLETED   atomically with the anonymization
```

`CANCELLED`, `REJECTED`, `COMPLETED` are final. `APPROVED` never rests (approval and completion are one transaction) but
is kept open-capable for safety. Only `PENDING`/`BLOCKED`/`APPROVED` hold `open_user_id` (unique), which is what limits a
customer to one open request; the database CHECK `chk_account_deletion_open_flag` keeps the two in step.

> **Business decision needed.** After the last blocking order finishes the request becomes `PENDING` and waits for an
> administrator's approval (it is not deleted automatically). A fresh request without blockers is deleted immediately,
> as the app already did.

## Concurrency

* Two simultaneous requests → one row (`open_user_id` unique; the loser reads the winner's row, a normal 202).
* Cancel / approve / reject are single conditional updates on the current status, so exactly one wins; the loser gets 409.
* Approve runs the order check and the completion inside the deletion transaction: a blocking order that appears
  meanwhile rolls everything back (409). Concurrent approvals: one 200, others 409.
* Known residual: an order *inserted* for the account in the instant between the in-transaction check and the commit is
  not blocked by this workflow (the order-creation module was out of scope).

## Audit and notifications

Audit (`module: USERS`, `entityType: ACCOUNT_DELETION_REQUEST`): `ACCOUNT_DELETION_REQUESTED`, `…_REEVALUATED`,
`…_CANCELLED`, `…_APPROVED`, `…_REJECTED`, `…_COMPLETED`. IP is `req.ip`.

Notifications are **not** sent: the account's notifications are removed on deletion, and the notification templates have
no entries for these events. If wanted later, add templates (AR/EN via `preferredLanguage`) for: request recorded
(blocked), request now pending review, rejected (with reason). Approval/completion cannot notify the in-app inbox (deleted).
