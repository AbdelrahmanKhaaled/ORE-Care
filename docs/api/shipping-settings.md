# Shipping settings (shipping fee + free-shipping threshold)

## Rule (all regions)

For a **DELIVERY** order:

| Qualifying amount | Shipping charged |
|---|---|
| `< freeShippingThreshold` | `shippingFee` |
| `>= freeShippingThreshold` | `0` |

**PICKUP** orders never pay shipping.

The **qualifying amount** is the order's products subtotal (`subtotalAmount`). That is the sum of the cart lines at the server-resolved product price, after product sale prices and **before** the coupon discount, loyalty points, shipping and the COD fee. It is the same value stored in `orders.subtotal_amount`, so you can re-check the decision from any order. Prices include VAT, and there is no separate VAT line.

Initial values: `shippingFee = 20.00 SAR`, `freeShippingThreshold = 150.00 SAR`. Admins change them from the dashboard (**Operations → Shipping Settings**, `/settings/shipping`).

Examples with 20 / 150: 100 → 20, 149.99 → 20, 150 → 0, 200 → 0.

## Where it is stored

The values live in the existing `app_settings` key/value table, under the key `shipping_settings`:

```json
{ "shippingFee": 20, "freeShippingThreshold": 150 }
```

Migration `20261216120000_shipping_settings` inserts this row with the defaults, plus the `SETTINGS` permission module and the `SETTINGS_VIEW` / `SETTINGS_UPDATE` permissions. It is data only and idempotent: it never overwrites an existing row. `prisma db seed` also creates the row only when it is missing. If no row exists, the API serves the defaults with `isConfigured: false`.

The settings are read from the database on every checkout and are never cached in memory. A change therefore applies immediately on every PM2 worker, with no restart or deployment.

## Checkout integration

`POST /orders/preview` and `POST /orders` share one pricing path:

products subtotal → load current shipping settings → shipping fee → FREE_DELIVERY coupon may waive it → loyalty → total.

- The request has **no** shipping, fee or total field. Unknown body fields (`shippingFee`, `deliveryFee`, `totalAmount`, …) are stripped and can never change the price.
- `POST /orders` recalculates shipping on the server even if the client already showed a preview. It persists the result in `orders.delivery_fee` and includes it in `total_amount` and the COD payment amount.
- **Existing orders never change** when the settings change. Order confirmation needs no carrier quote and keeps the persisted `delivery_fee`, which is what INBUCO receives as `order.shipping`. The Logestechs quote is the carrier's cost to the store (`shipments.cost`); it is not a customer charge.
- INBUCO `order.created` sends `shipping = orders.delivery_fee` and `total = orders.total_amount`. The payload contract is unchanged.

The preview response gains an additive `shipping` object (existing fields are unchanged):

```json
"deliveryFee": 20,
"shipping": {
  "fee": 20,
  "chargedFee": 20,
  "freeShippingThreshold": 150,
  "qualifyingAmount": 100,
  "remainingForFreeShipping": 50,
  "freeShippingApplied": false,
  "rule": "BELOW_FREE_SHIPPING_THRESHOLD"
}
```

- `fee`: the fee from the settings, before any coupon.
- `chargedFee`: what is actually charged; always equals `deliveryFee`.
- `rule`: `PICKUP` | `BELOW_FREE_SHIPPING_THRESHOLD` | `FREE_SHIPPING_THRESHOLD_REACHED`.

## Admin API

Both endpoints are mounted under `/api/v1/admin` (and the legacy `/api/admin`). They require `Authorization: Bearer <admin token>` with role `ADMIN` or `SUPER_ADMIN`. SUPER_ADMIN always passes; an ADMIN needs the permission listed for each endpoint. Customers get `403`, and requests without a token get `401`.

### `GET /admin/settings/shipping`

Requires `SETTINGS_VIEW` or `SETTINGS_UPDATE`.

```json
{
  "success": true,
  "message": "Shipping settings retrieved successfully",
  "data": {
    "shippingFee": 20,
    "freeShippingThreshold": 150,
    "currency": "SAR",
    "scope": "ALL_REGIONS",
    "isConfigured": true,
    "updatedAt": "2026-12-16T10:00:00.000Z",
    "updatedBy": { "id": "…", "fullName": "Store Owner" }
  }
}
```

### `PATCH /admin/settings/shipping`

Requires `SETTINGS_UPDATE`.

```json
{ "shippingFee": 25, "freeShippingThreshold": 200 }
```

- Send at least one field. An omitted field keeps its current value.
- Both values must be JSON numbers, finite, `>= 0`, with at most 2 decimals.
- Strings such as `"20"`, `null`, booleans, unknown fields and an empty body are rejected with `422 VALIDATION_ERROR`.
- The response has the same shape as GET.
- Every change is audited in the existing admin audit log: module `SETTINGS`, action `SHIPPING_SETTINGS_UPDATED`, entity `AppSetting` / `shipping_settings`, with `oldValue`, `newValue`, the actor, IP, user agent and timestamp.

## Extending later (not implemented)

`src/modules/settings/shipping-pricing.ts` holds the rule as a pure function, plus a `ShippingPricer` interface that checkout depends on. Zone, city, weight or provider pricing can add inputs to `ShippingPricingInput` and supply another `ShippingPricer`, without changing the order pricing flow.
