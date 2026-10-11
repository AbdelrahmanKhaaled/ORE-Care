# Loyalty Points

Customers earn points on delivered orders and spend them as a discount at checkout. Points belong to one
customer account and never expire. There are no tiers or membership levels, no minimum redemption,
and no manual adjustments.

Base currency: **SAR**. Every amount below is in SAR. The backend computes all of it in integer halalas
(1 SAR = 100 halalas, called "cents" in the code), so no floating point is involved.

## Rates

| Rule       | Rate                         | Constant (`loyalty.calculator.ts`) |
| ---------- | ---------------------------- | ---------------------------------- |
| Earning    | 100 SAR of products = 20 points, i.e. 1 point per 5 SAR | `EARN_POINTS_PER_100 = 20`, `EARN_CENTS_PER_POINT = 500` |
| Redemption | 10 points = 1 SAR, i.e. 1 point = 0.10 SAR | `POINT_VALUE_CENTS = 10` |

## Formulas

```
eligible   = subtotal − order discount          (products after product discounts; never < 0)
earned     = floor(eligible_cents / 500)
payable    = subtotal − order discount + delivery fee
max_points = min(balance, floor(payable_cents / 10))
discount   = points_used × 0.10
total      = payable − discount                 (COD payment amount = total)
```

- **Product discounts** are already in the line prices: `subtotal` is the sum of the variant prices actually
  charged, not compare-at prices. The order-level `discountAmount` is subtracted on top of that.
- **Shipping never earns points**: the delivery fee is not part of `eligible`.
- **Points paid with points still earn**: the loyalty discount is *not* subtracted from `eligible`.
  For example, a 150 SAR order paid with 1,000 points (100 SAR) still earns 30 points. This is
  business decision **D3** below.

### Examples

| Order                                  | Eligible | Points earned |
| -------------------------------------- | -------- | ------------- |
| 100 SAR of products                    | 100.00   | 20            |
| 150 SAR of products                    | 150.00   | 30            |
| 400 SAR (500 SAR compare-at price)     | 400.00   | 80            |
| 104.99 SAR of products                 | 104.99   | 20 (fraction truncated) |
| 4.99 SAR of products                   | 4.99     | 0             |
| 150 SAR + 25 SAR shipping              | 150.00   | 30            |

Redemption: with 1,000 points and a 150 SAR payable, the customer can use all 1,000 points
(a 100 SAR discount) and pays 50 SAR. With 5,000 points the cap is 1,500 points (150 SAR), so the total
is 0 SAR and 3,500 points remain.

## Lifecycle

| Event                                  | Ledger entry | Points |
| -------------------------------------- | ------------ | ------ |
| Order placed using points              | `REDEEM`     | −points used, debited atomically in the order transaction |
| Order reaches `DELIVERED`              | `EARN`       | +earned, credited inside the status-transition transaction |
| `PENDING` order cancelled (customer or admin) | `REVERSAL` of the `REDEEM` | +points used are returned |
| Earned entry invalidated               | `REVERSAL` of the `EARN` | −earned (see D4) |

- Points are credited **only** at `DELIVERED`. A cancelled order never earns.
- Repeating `DELIVERED` cannot credit twice: the status transition is a conditional update, and the
  ledger key `EARN:<orderId>` is unique.
- Each entry can be reversed only once (unique `reversed_transaction_id`, key `REVERSAL:<entryId>`).

## Data model

- `loyalty_accounts(user_id PK, balance)`: the authoritative balance, with `CHECK (balance >= 0)`.
- `loyalty_transactions`: an append-only ledger with `type` (`EARN`, `REDEEM`, `REVERSAL`), a signed
  `points_delta`, `balance_after`, `monetary_amount`, the order, a unique `idempotency_key`
  (`EARN:<orderId>`, `REDEEM:<orderId>` or `REVERSAL:<entryId>`) and a unique `reversed_transaction_id`.
- `orders.loyalty_points_redeemed` and `orders.loyalty_discount_amount` record what the order used.

## Safety guarantees

- **No negative balance.** Debits are `UPDATE … SET balance = balance − n WHERE user_id = ? AND balance >= n`.
  Zero affected rows aborts the whole order transaction (409 `INSUFFICIENT_LOYALTY_POINTS`). The DB CHECK
  constraints are a second guard.
- **No double spend under concurrency.** Two checkouts racing for the same points: only one conditional
  debit succeeds, and the other order rolls back.
- **Never more than the payable amount.** The server recomputes `max_points` from live prices and the live
  balance at preview and at placement. Asking for more returns 409 `LOYALTY_POINTS_UNAVAILABLE`, so the total is never negative.
- **No client trust.** The client sends only a point count. Prices, discounts, totals and the earned
  amount are all computed server-side. Every read and write is scoped to the authenticated user.
- **Admin is read-only.** `GET /admin/loyalty/*` requires `LOYALTY_VIEW` (SUPER_ADMIN always passes).
  No endpoint changes a balance directly.

## API

| Method | Path | Who |
| ------ | ---- | --- |
| GET | `/loyalty` | Customer: balance, SAR value and rates |
| GET | `/loyalty/transactions?page&limit` | Customer: own history |
| POST | `/orders/preview` with `{ addressId, loyaltyPoints? }` | Customer: quote with the loyalty block |
| POST | `/orders` with `{ …, loyaltyPoints? }` | Customer: place the order and redeem |
| GET | `/admin/loyalty/customers?search&page&limit` | Admin: balances |
| GET | `/admin/loyalty/customers/:userId` | Admin: balance plus totals |
| GET | `/admin/loyalty/transactions?search&userId&type&from&to&page&limit` | Admin: ledger |

## Business decisions

Implemented, but they can be changed:

- **D1. Fractional points are truncated.** 104.99 SAR earns 20 points, not 20.998. Customers are never
  credited with points they did not fully earn.
- **D2. Redemption granularity is one point (0.10 SAR).** There is no minimum, and the customer may use
  their whole balance up to the payable amount.
- **D3. Spending points does not reduce earning.** `eligible` excludes shipping and order discounts,
  but not the loyalty discount.
- **D4. Reversing earned points that were already spent fails** with 409
  `LOYALTY_REVERSAL_INSUFFICIENT_BALANCE` instead of driving the balance negative.

Open decisions (not implemented):

- **Partial refunds.** No points reversal rule exists for partial refunds; none was invented. The current order
  lifecycle has no refund flow and no cancellation after `DELIVERED`, so earned points cannot currently
  be reversed through the UI. `LoyaltyService.reverseOrder` is ready for a full reversal once such a
  flow exists.
- **Manual adjustments** (goodwill credits, corrections). There is no endpoint by design. If added, it
  needs its own ledger type, a reason, a permission and an audit log entry.
- **Historical data.** Orders delivered before this feature have no `EARN` entry. Older rows labelled
  EGP were not rewritten. Backfilling either would be a separate, explicit migration.
