# Coupons

Customers enter a coupon code in their cart (or on the checkout page). The backend validates it,
attaches it to the cart, and prices it into the order when the order is placed. Admins create, edit,
enable and disable coupons and see who used them.

This phase does **not** include coupon distribution, marketing campaigns, referral coupons, automatic
assignment to customers, notification campaigns, or product deals. Every coupon is a public code: anyone
who knows it can apply it, subject to its rules.

Base currency: **SAR**. The backend computes every amount in integer halalas (1 SAR = 100 halalas,
called "cents" in the code), so no floating point is involved.

## Coupon types

| Type            | `discountValue`        | Effect                                                                 |
| --------------- | ---------------------- | ---------------------------------------------------------------------- |
| `PERCENTAGE`    | 0.01 – 100 (percent)   | A percentage of the products, optionally capped by `maxDiscountAmount`. |
| `FIXED_AMOUNT`  | > 0 (SAR)              | A fixed amount off the products, never more than the products cost.     |
| `FREE_DELIVERY` | 0                      | Waives the delivery fee. **No monetary effect today** (see below).      |

### Rules a coupon can have

| Field               | Meaning                                                                 |
| ------------------- | ----------------------------------------------------------------------- |
| `code`              | 3–40 characters, `A-Z 0-9 _ -`, stored uppercase; unique. Customers can type it in any case. |
| `minOrderAmount`    | The products (after product discounts) must reach this amount.          |
| `maxDiscountAmount` | Cap on a `PERCENTAGE` discount. Not allowed on other types.             |
| `usageLimitTotal`   | Maximum uses across all customers.                                       |
| `usageLimitPerUser` | Maximum uses per customer. Cannot exceed `usageLimitTotal`.               |
| `startsAt` / `endsAt` | Optional validity window; `endsAt` must be after `startsAt`. `endsAt` is exclusive. |
| `isActive`          | Admin switch. A disabled coupon is refused everywhere.                   |

Empty limits mean "no limit". The code cannot be changed once the coupon has been used at least once
(including on orders later cancelled), so redemption history always matches what customers typed.

### Derived status (admin)

| Status      | When                                                         |
| ----------- | ------------------------------------------------------------ |
| `INACTIVE`  | `isActive` is false ("Disabled" in the dashboard).           |
| `SCHEDULED` | Enabled, `startsAt` is in the future.                          |
| `EXPIRED`   | Enabled, `endsAt` has passed.                                  |
| `EXHAUSTED` | Enabled, `timesUsed ≥ usageLimitTotal` ("Used up").           |
| `ACTIVE`    | Otherwise: customers can apply it now.                         |

## Calculation

All prices come from the server; amounts the client sends are ignored. The order of operations is:

```
1. products        subtotal = Σ variant price × quantity     (product discounts are already in the price)
2. coupon          coupon_discount (below)                   (products only)
3. loyalty points  max_points = min(balance, floor(payable_cents / 10)), discount = points × 0.10
4. shipping        delivery_fee = base_fee − coupon delivery discount
5. total           total = subtotal − coupon_discount + delivery_fee − loyalty_discount
```

where `payable = subtotal − coupon_discount + delivery_fee` (the amount points may cover).

### Coupon discount

```
PERCENTAGE:    basis_points = round(discountValue × 100)                 (15.5% → 1550)
               discount     = floor(subtotal_cents × basis_points / 10000)
               discount     = min(discount, maxDiscountAmount, subtotal)
FIXED_AMOUNT:  discount     = min(discountValue, subtotal)
FREE_DELIVERY: discount     = 0, delivery discount = base delivery fee
```

Rounding is always **down** (in the customer's disfavour by at most 0.01 SAR), so a discount never exceeds
what the rule allows. The discount can never make the products negative.

### Examples (no loyalty points)

| Cart subtotal | Coupon                         | Discount | Total   |
| ------------- | ------------------------------ | -------- | ------- |
| 1,210.00      | 10%                            | 121.00   | 1,089.00 |
| 1,210.00      | 10%, max 50                    | 50.00    | 1,160.00 |
| 99.99         | 15%                            | 14.99 (14.9985 rounded down) | 85.00 |
| 300.00        | 50 SAR off                     | 50.00    | 250.00  |
| 30.00         | 50 SAR off                     | 30.00    | 0.00    |
| 250.50        | 10%, minimum order 300         | refused: "Add 49.50 SAR more…" | 250.50 |
| 1,210.00      | Free delivery                  | 0.00     | 1,210.00 |

With loyalty: subtotal 1,210, coupon 10% (121), payable 1,089. With 1,000 points the customer can use all
1,000 (100 SAR) and pays 989. With 20,000 points the cap is floor(108,900 / 10) = 10,890 points.

### FREE_DELIVERY has no monetary effect today

Delivery is currently free for every address (`baseDeliveryFeeCents = 0` in `orders.service.ts`), so a
free-delivery coupon waives 0 SAR: it can be created, applied, and is counted as a use, and the redemption
records a discount of 0. Customers see "Free delivery" next to the code. It will start saving money as soon
as real delivery fees are introduced; no coupon change will be needed.

### Loyalty earning (unchanged rule)

The existing loyalty rule earns points on `subtotal − order discount` (see
[`docs/loyalty/loyalty-points.md`](../loyalty/loyalty-points.md)). That rule was **not changed**. Because the
coupon product discount is stored as the order discount, **a coupon reduces the points earned**: 1,210 SAR of
products with a 121 SAR coupon earns `floor(108,900 / 500) = 217` points instead of 242. Points spent at
checkout still do not reduce earning. Whether coupons should reduce earning is listed as a business decision
below.

## Where the coupon lives

| Stage    | Storage                                                                                  |
| -------- | ---------------------------------------------------------------------------------------- |
| Cart     | `Cart.couponId` (one coupon per cart). The cart response shows the code, its rules and the current discount, never the internal ID. |
| Order    | `Order.couponId`, `Order.couponCode` and `Order.discountAmount` (the coupon product discount). `Order.deliveryFee` is the fee actually charged. |
| Redemption | One `CouponRedemption` per order (`orderId` is unique) with `discountAmount` = product discount + delivery discount. |

The order and the redemption are a **snapshot**: editing, disabling or renaming a coupon later does not change
placed orders, their totals, or the code shown on them.

### Coupon on the cart

- Applying validates the code against the current cart. A refused code leaves the cart (and any coupon already
  attached) unchanged.
- Applying a second code replaces the first. There is one coupon per cart; coupons do not stack.
- An attached coupon is re-evaluated every time the cart is read. If it stops applying (disabled, expired,
  limit reached, or the cart fell below the minimum), it stays attached with `status: "INVALID"`, a reason and
  a message, and contributes no discount. The customer must remove it (or fix the cart) before checkout.
- Emptying the cart keeps the coupon.
- Guests cannot apply coupons: every cart endpoint requires sign-in, and the storefront's existing
  sign-in redirect is used.

### Checkout

1. **Preview** (`POST /orders/preview`) and **create** (`POST /orders`) run the same pricing function, so the
   order is charged exactly what the preview showed.
2. Before creating the order, the coupon is validated again. A coupon that stopped applying returns 409
   with its reason (for example `COUPON_EXPIRED`) and the message prefixed with
   "Your coupon can no longer be used:".
3. The storefront sends the code it displayed (`couponCode`, or `null` for none). If the cart's coupon differs
   (removed or changed in another tab), the order is refused with 409 `COUPON_CHANGED` and nothing is charged.
4. Inside the order transaction:
   - the coupon is detached from the cart with a conditional update (`where cartId and couponId`), which
     also locks the customer's cart row and serializes that customer's concurrent checkouts;
   - `timesUsed` is incremented with a conditional update
     (`timesUsed < usageLimitTotal`, compared column-to-column), which locks the coupon row, so two customers
     cannot both take the last use;
   - the coupon is re-evaluated under those locks (dates, active flag, per-customer count, minimum order) and
     the discount must equal the quoted one, otherwise the order fails with `COUPON_CHANGED`;
   - the redemption is created; the unique `orderId` makes a replay impossible.

   Any failure (stock, points, coupon) rolls the whole transaction back: no order, no use counted,
   no redemption, and the coupon stays on the cart.
5. **Cancelling a pending order** gives the use back: `timesUsed` is decremented (never below 0). The redemption
   row is kept for history; limits only count redemptions whose order was not cancelled.

## Refusal reasons

| Reason                          | HTTP | Customer message                                                        |
| ------------------------------- | ---- | ----------------------------------------------------------------------- |
| `COUPON_NOT_FOUND`              | 409  | This coupon code is not valid. Check the spelling and try again.         |
| `COUPON_INACTIVE`               | 409  | This coupon is no longer active.                                         |
| `COUPON_NOT_STARTED`            | 409  | This coupon is not active yet.                                           |
| `COUPON_EXPIRED`                | 409  | This coupon has expired.                                                 |
| `COUPON_USAGE_LIMIT_REACHED`    | 409  | This coupon has reached its usage limit.                                 |
| `COUPON_PER_USER_LIMIT_REACHED` | 409  | You've already used this coupon the maximum number of times.             |
| `COUPON_MIN_ORDER_NOT_MET`      | 409  | This coupon needs a minimum order of X. Add Y more to use it. (`minOrderAmount`, `shortfallAmount` in details) |
| `COUPON_ATTEMPTS_EXCEEDED`      | 429  | Too many coupon attempts. Please wait N min and try again. (`retryAfterSeconds`) |
| `CART_EMPTY`                    | 400  | Add products before applying a coupon.                                   |
| `COUPON_CHANGED`                | 409  | Checkout only: the coupon changed while ordering; review and try again.  |
| `COUPON_ALREADY_REDEEMED`       | 409  | Checkout only: defensive, the order already has a redemption.            |

Unknown and invalid codes get the same `COUPON_NOT_FOUND` answer as deleted ones, so codes cannot be probed by
their error. Failed attempts are rate limited per customer: **10 failed applies per 15 minutes**
(successful applies do not count).

## API

Customer (signed in):

| Method | Path               | Body          | Result |
| ------ | ------------------ | ------------- | ------ |
| POST   | `/api/cart/coupon` | `{ "code" }`  | The repriced cart (`coupon`, `summary.couponDiscount`, `summary.total`). |
| DELETE | `/api/cart/coupon` |               | The cart without a coupon. |
| POST   | `/api/orders/preview` | `{ addressId, loyaltyPoints? }` | Quote including `coupon { code, discountType, discountAmount, deliveryDiscountAmount }`. |
| POST   | `/api/orders`      | `{ addressId, notes?, loyaltyPoints?, couponCode? }` | The order, including `coupon { code, discountAmount }`. |

Admin (`/api/admin`, ADMIN with the permission or SUPER_ADMIN):

| Method | Path                         | Permission        |
| ------ | ---------------------------- | ----------------- |
| GET    | `/coupons?page&limit&search&type&status` | `COUPONS_VIEW`   |
| GET    | `/coupons/:id` (with `usage`) | `COUPONS_VIEW`   |
| GET    | `/coupons/redemptions?page&limit&search&couponId&from&to` | `COUPONS_VIEW` |
| POST   | `/coupons`                   | `COUPONS_CREATE`  |
| PATCH  | `/coupons/:id`               | `COUPONS_UPDATE`  |
| PATCH  | `/coupons/:id/status` `{ isActive }` | `COUPONS_UPDATE` |

There is no delete endpoint (disable instead, so history stays intact) and no endpoint to assign a coupon to
a customer. Create, edit, enable and disable are written to the audit log (module `COUPONS`, actions
`COUPON_CREATED`, `COUPON_UPDATED`, `COUPON_ENABLED`, `COUPON_DISABLED`) with before/after values.

The redemption history shows each customer's name and phone number, so it is only available with
`COUPONS_VIEW`; links to the customer and order open only for admins who also have `USERS_VIEW` /
`ORDERS_VIEW`.

## Storefront states

| State | What the customer sees |
| ----- | ---------------------- |
| No coupon | "Coupon code" field with an Apply button in the cart and checkout summaries. |
| Applying | Apply shows a spinner; the field is read-only; repeat submits are ignored. |
| Applied | Code, offer ("10% off · you save 121 SAR"), a "Coupon (CODE)" row and the new total. |
| Refused | The reason and what to do next, next to the field; the code stays in the field for editing. |
| Minimum order not met | "This coupon needs a minimum order of 300 SAR. Add 49.50 SAR more to use it." |
| Too many attempts / network failure | An alert with the wait time or "Check your connection and try again". |
| Removed | Field returns; a screen-reader announcement says "Coupon removed." |
| Became invalid after applying | Warning with the reason and a Remove button; checkout is blocked until removed. |
| Refused at checkout | A "Your coupon can't be used" panel with the reason, a Remove button in the summary and a link back to the cart. |
| Changed in another tab | "Your coupon changed while you were checking out. Review the updated total and try again." |

## Business decisions to confirm

1. **Coupons reduce loyalty earning.** The existing formula earns on `subtotal − order discount`, and the coupon
   discount is the order discount. Alternative: earn on the subtotal before the coupon.
2. **Cancelled orders give the use back** (both the total and the per-customer count). Alternative: a use is
   consumed even if the order is cancelled.
3. **FREE_DELIVERY is accepted although delivery is free**, and counts as a use. Alternative: hide the type until
   delivery fees exist.
4. **One coupon per cart, no stacking**, and a coupon can be combined with loyalty points.
5. **The code is locked after first use.**
6. **Minimum order is checked against products after product discounts**, before loyalty points.
7. **An invalid attached coupon blocks checkout** until the customer removes it, rather than being dropped silently.
8. **Rate limit**: 10 failed attempts per 15 minutes per customer.
9. **Rounding down** for percentage discounts.
