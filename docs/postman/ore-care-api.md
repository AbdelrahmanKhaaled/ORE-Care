# ORÈ CARE — API Developer Guide

Companion guide to the Postman files in this folder:

| File | Purpose |
|---|---|
| `ore-care-api.postman_collection.json` | The API collection (Postman v2.1): **Mobile** and **Dashboard** |
| `ore-care.postman_environment.json` | Environment **ORÈ CARE — Local** with every variable the collection uses |
| `ore-care-api.md` | This guide |

The collection was generated from the current backend (`backend/src/modules/**`) and audited against the
running Express app: all 126 HTTP routes are covered, and none are invented. Every request has full
documentation in its **Docs** tab (purpose, authentication, parameters, body, business rules, success
response and errors).

---

## 1. Getting started

1. Import both JSON files into Postman.
2. Select the **ORÈ CARE — Local** environment.
3. Fill in `testPhone` and `testPassword` (customer), and `adminEmail` and `adminPassword` (dashboard), for your own
   test accounts. Never put production credentials in the environment.
4. Run **Mobile › Auth › Login**, or the sign-up flow. Tokens and IDs are saved automatically by the test scripts.

---

## 2. Base URL

| Item | Value |
|---|---|
| Local base URL | `http://localhost:4000/api/v1` (`PORT=4000`, `API_PREFIX=/api/v1`) |
| Environment variable | `{{baseUrl}}` |
| Other environments | Set `baseUrl` to `<api-host>/api/v1` of the deployed API |

- The API prefix is configurable (`API_PREFIX`).
- When the prefix is not `/api`, the backend also serves the same modules under `/api/<module>` (for example `/api/cart`). Use `{{baseUrl}}` (with `/api/v1`) in the app.
- `GET /api/health` also exists outside the prefix.
- Swagger UI is available at `/api/docs` when the server runs with `SWAGGER_ENABLED=true`.

---

## 3. Authentication

| Who | How | Token variable |
|---|---|---|
| Customer (mobile) | `POST /auth/login`, or sign-up `POST /auth/register/request-otp` → `POST /auth/register/verify` | `{{accessToken}}`, `{{refreshToken}}` |
| Admin (dashboard) | `POST /auth/admin/login` | `{{adminAccessToken}}`, `{{adminRefreshToken}}` |

- **Header**: `Authorization: Bearer <accessToken>`. The collection sets this at collection level (Mobile) and at
  folder level (Dashboard). Public requests use **No Auth**.
- **Lifetime**: access tokens last 15 minutes by default; refresh tokens last 30 days.
- **Refresh**: send `POST /auth/refresh` with `{ "refreshToken": "..." }` in the JSON body; cookies are not used. The response is **flat**: `data.accessToken` and `data.refreshToken`. Always replace both values.
  - Reusing an old (revoked) refresh token revokes every session of that user.
- **Logout**: `POST /auth/logout` with `{ "refreshToken": "..." }` revokes the refresh token. The access token still works until it expires, so delete both on the device.
- **OTP**: codes are 4–8 digits, sent over WhatsApp, valid for 300 seconds, with 5 attempts. In development (mock provider) the OTP responses include `data.mockOtp`. The collection saves it to `{{otpCode}}`. Production never returns it.
- **Phone numbers**:
  - Egyptian local `01XXXXXXXXX`, or international mobiles for +20, +966, +971, +965, +974, +973 and +968.
  - Passwords are 8–64 characters, with at least one letter and one digit.
- **Rate limits**: these return `429` with `details.retryAfterSeconds`.
  - OTP requests: 5 per phone per 15 minutes.
  - OTP verification: 10 per phone per 15 minutes.
  - Login: 10 per phone per 15 minutes.
  - Coupon attempts: 10 failed attempts per user per 15 minutes.
- **Roles**:
  - Customer routes only require a valid token.
  - Dashboard routes require `ADMIN` or `SUPER_ADMIN`, plus the permission listed in each request. `SUPER_ADMIN` always passes permission checks.
  - A customer token on a dashboard route gets `403`.

### Response envelope

```json
{ "success": true, "message": "Cart retrieved successfully", "data": { } }
```

```json
{
  "success": false,
  "message": "Request validation failed",
  "code": "VALIDATION_ERROR",
  "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed", "details": [ ] },
  "errors": [{ "location": "body", "path": "quantity", "message": "Quantity must be at least 1" }]
}
```

| HTTP | `code` | Meaning |
|---|---|---|
| 400 | `BAD_REQUEST` | Business rule failed (e.g. empty cart, unsupported phone) |
| 401 | `UNAUTHORIZED` | Missing, invalid or expired token |
| 403 | `FORBIDDEN` | Suspended account, wrong role or missing permission |
| 404 | `NOT_FOUND` | Resource not found (also used for other users' resources) |
| 409 | `CONFLICT` | State conflict; `error.details.reason` explains it (e.g. `COUPON_EXPIRED`) |
| 422 | `VALIDATION_ERROR` | Invalid input; see `errors[]` |
| 429 | `TOO_MANY_REQUESTS` | Rate limited |
| 503 | `SERVICE_UNAVAILABLE` | Dependency unavailable (e.g. OTP could not be sent) |

**Pagination**: paginated lists take `page` and `limit` parameters and return
`{ items: [...], pagination: { page, limit, total, totalPages } }`. **Money** values are numbers in **SAR**.

---

## 4. Mobile API structure

```text
Mobile
├── Auth             Sign Up · Resend OTP · Verify OTP · Login · Forgot Password · Reset Password · Refresh · Logout
├── Profile          Profile · Update
├── Addresses        Areas · List · Create · Update · Set Default · Delete
├── Home             Banners
├── Categories       List · Details
├── Brands           List · Details
├── Products         List · Search · Details · Stock
├── Reviews          List · Summary · Mine · Create · Update · Delete
├── Wishlist         List · Add · Remove
├── Cart             View · Add · Update · Remove · Clear · Apply · Remove Coupon
├── Checkout         Preview · Place Order
├── Orders           List · History · Details · Cancel · Rate · Reorder
├── Loyalty          Points · History
├── Skin Profile     Skin Types · Concerns · Goals · Profile · Create · Update · Delete
├── AI Skin Analysis Start · List · Results · Delete
├── Recommendations  List
├── Notifications    List · Unread Count · Read · Read All
└── System           Health · Ready
```

Notes:
- Products are filtered by category or brand with **Products › List** (`?category=<slug>` / `?brand=<slug>`). There is no category tree endpoint: **Categories › List** returns a flat list, and **Categories › Details** returns the parent and children.
- Addresses have no single-address endpoint; use **List**.
- Customers type the city and area freely (`cityName`, `areaName`). **Areas** only provides suggestions.
- Coupons are applied through **Cart › Apply**. There is no endpoint that lists available coupons.

---

## 5. Dashboard API structure

```text
Dashboard
├── Auth             Login · Refresh · Logout
├── Analytics        Overview · Reports
├── Products         List · Create · Details · Update · Delete
├── Categories       List · Create · Details · Update · Delete
├── Brands           List · Create · Details · Update · Delete
├── Banners          List · Create · Details · Update · Reorder · Delete
├── Uploads          Image
├── Inventory        List · Movements · Product Movements
├── Orders           List · Details · Status · All · Confirm · Advance
├── Abandoned Carts  List · Details
├── Users            List · Details · Status · Create Admin
├── Permissions      Mine · Catalog · User · Update
├── Reviews          List · Moderate
├── Loyalty          Customers · Customer · Transactions
├── Coupons          List · Create · Details · Update · Enable · Disable · Redemptions
└── Audit Logs       List · Details
```

| Permission module | Codes |
|---|---|
| Dashboard | `DASHBOARD_VIEW` |
| Users | `USERS_VIEW`, `USERS_UPDATE` (plus `USERS_CREATE` and `USERS_DELETE` in the catalog, unused by routes) |
| Products | `PRODUCTS_VIEW`, `PRODUCTS_CREATE`, `PRODUCTS_UPDATE`, `PRODUCTS_DELETE` |
| Categories | `CATEGORIES_VIEW`, `CATEGORIES_CREATE`, `CATEGORIES_UPDATE`, `CATEGORIES_DELETE` |
| Brands | `BRANDS_VIEW`, `BRANDS_CREATE`, `BRANDS_UPDATE`, `BRANDS_DELETE` |
| Banners | `BANNERS_VIEW`, `BANNERS_CREATE`, `BANNERS_UPDATE`, `BANNERS_DELETE` |
| Orders | `ORDERS_VIEW`, `ORDERS_UPDATE_STATUS` |
| Carts | `CARTS_VIEW` |
| Coupons | `COUPONS_VIEW`, `COUPONS_CREATE`, `COUPONS_UPDATE` |
| Inventory | `INVENTORY_VIEW`, `INVENTORY_ADJUST` |
| Reviews | `REVIEWS_VIEW`, `REVIEWS_MODERATE` |
| Analytics | `ANALYTICS_VIEW` |
| Loyalty | `LOYALTY_VIEW` |
| Audit | `AUDIT_VIEW` |

`Users › Create Admin` and `Permissions › Update` require a **SUPER_ADMIN**.

Several requests point at the same endpoint on purpose, as variants:

| Requests | Endpoint |
|---|---|
| Products › List and Products › Search | `GET /catalog/products` |
| Orders › List (`scope=current`) and Orders › History (`scope=past`) | `GET /orders` |
| Coupons › Enable and Coupons › Disable | `PATCH /admin/coupons/:id/status` |
| Dashboard › Auth › Refresh / Logout | `POST /auth/refresh` and `POST /auth/logout`, with the admin variables |

The orders and inventory modules also expose staff endpoints outside `/admin`:

| Request | Endpoint |
|---|---|
| Orders › All | `GET /orders/admin/all` |
| Orders › Confirm | `PATCH /orders/:id/confirm` |
| Orders › Advance | `PATCH /orders/:id/status` |
| Inventory › Product Movements | `GET /inventory/products/:productId/movements` |

---

## 6. Main customer flow

```text
Sign Up / Login            Auth › Sign Up → Verify OTP   or   Auth › Login
↓
Browse Categories          Categories › List / Details
↓
Browse Products            Products › List (?category= / ?brand= / sort) · Search
↓
Product Details            Products › Details (price, stock status) · Reviews › List / Summary
↓
Add to Cart                Cart › Add  { productId, quantity }
↓
Cart                       Cart › View (availability, totals) · Update · Remove
↓
Apply Coupon if available  Cart › Apply  { code }
↓
Checkout
↓
Address                    Addresses › List / Create (cityName + areaName)
↓
Preview                    Checkout › Preview  { addressId, loyaltyPoints?, couponCode? }
↓
Place Order                Checkout › Place Order (cash on delivery, status PENDING, cart emptied)
↓
Order                      Orders › List / Details · Cancel (PENDING only) · Rate (after delivery) · Reorder
```

Order lifecycle (driven by the dashboard):

```text
PENDING → CONFIRMED (stock deducted) → PREPARING → OUT_FOR_DELIVERY → DELIVERED (payment PAID, points earned)
PENDING → CANCELLED (customer or admin; points and coupon use returned)
```

- Payment is **cash on delivery** only.
- Delivery fee comes from the admin shipping settings (default 20.00 SAR below a 150.00 SAR products subtotal, free at or above it; pickup is free). See `Dashboard → Settings` and `docs/api/shipping-settings.md`.
- Stock is checked when the order is placed and deducted when the store confirms it.

---

## 7. Loyalty flow

```text
Delivered Order
↓
Earn Points                20 points per 100 SAR of products after discounts, rounded down (1 point per 5 SAR)
↓
Points Balance             Loyalty › Points (balance, balanceValue, rates) · Loyalty › History
↓
Use Points During Checkout Checkout › Preview / Place Order  { "loyaltyPoints": N }   (10 points = 1 SAR)
```

- Points are credited only when the order reaches **DELIVERED**. The preview's `loyalty.pointsToEarn` shows how many points the order will earn.
- Usable points are capped at both the balance and the amount payable; there is no minimum.
- Cancelling a PENDING order gives back the points spent on it (`REVERSAL`). Points do not expire.
- Transaction types: `EARN`, `REDEEM`, `REVERSAL`.
- Points cannot be adjusted manually; dashboard loyalty is read-only.

---

## 8. Coupon flow

```text
Coupon                     created in Dashboard › Coupons › Create
↓
Apply to Cart              Cart › Apply { code }  → cart.coupon.status = APPLIED
↓
Validate During Checkout   Checkout › Preview / Place Order re-validate the cart's coupon
↓
Discount                   summary.couponDiscount / order.discountAmount (FREE_DELIVERY waives the delivery fee)
↓
Order                      the redemption is stored with the order; cancelling releases the use
```

- **Types**:
  - `PERCENTAGE`: rounded down to the cent, capped by `maxDiscountAmount`.
  - `FIXED_AMOUNT`.
  - `FREE_DELIVERY`.
- **Refusal reasons** (409, `details.reason`): `COUPON_NOT_FOUND`, `COUPON_INACTIVE`, `COUPON_NOT_STARTED`, `COUPON_EXPIRED`, `COUPON_USAGE_LIMIT_REACHED`, `COUPON_PER_USER_LIMIT_REACHED`, `COUPON_MIN_ORDER_NOT_MET` (with `minOrderAmount` and `shortfallAmount`).
- **`couponCode` at checkout**: send the code the app is showing. If the cart's coupon changed since then, the server answers `409 COUPON_CHANGED` and the app should refresh the checkout.

---

## 9. Abandoned cart flow

```text
Add Products               Cart › Add / Orders › Reorder  (sets cart.lastActivityAt)
↓
Leave Cart
↓
1 Hour Without Qualifying Activity
↓
Abandoned Cart             CUSTOMER, not deleted, ≥ 1 item, lastActivityAt <= now − 1 hour
↓
Dashboard                  Dashboard › Abandoned Carts › List / Details  (permission CARTS_VIEW)
```

- **What counts as activity**: only product additions, meaning adding an item, adding more of it, or a reorder that adds something.
- **What does not restart the timer**: quantity edits, removals, clearing the cart, coupons and viewing the cart.
- **Ordering removes the cart**: checkout empties the cart, so ordered carts disappear from the list.
- **How it is calculated**: the status is worked out when the list is read. There are no jobs, scheduled messages or recovery campaigns.
- **Response fields**:
  - `abandonedSince` = `lastActivityAt` + 1 hour.
  - Values use today's prices.
  - `unavailableItemCount` counts lines that cannot be checked out as they are.

---

## 10. Notifications

| Channel | Status |
|---|---|
| Stored in-app notifications (database) | **AVAILABLE**: read via **Mobile › Notifications** |
| REST | **AVAILABLE**: `GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all` |
| Real-time (Socket.IO) | **AVAILABLE**: see below. Not in Postman, which only contains HTTP requests |
| Mobile push (FCM / APNs) | **NOT CURRENTLY AVAILABLE**: no push provider or device-token endpoint exists |
| Email / SMS notifications | **NOT CURRENTLY AVAILABLE** |

**Order status notifications** (type `ORDER_STATUS`):
- Created when an order is placed, confirmed, preparing, out for delivery, delivered or cancelled.
- `data` holds `{ orderId, orderNumber, status, deepLink: "/orders/<orderId>" }`.

**Review moderation notifications** (type `SYSTEM`): created when a review is published or hidden.

**Real-time delivery (Socket.IO)**, as implemented in `backend/src/modules/realtime`:
- Same host and port as the API, default Socket.IO path `/socket.io/`, default namespace. It is not under `/api/v1`.
- Authenticate in the handshake with the access token: `auth: { token: "<accessToken>" }`, or the `Authorization: Bearer` header.
- Server events:

| Event | Payload |
|---|---|
| `notification:new` | `{ notification, unreadCount }` |
| `order:status` | `{ orderId, orderNumber, status, notificationId }` |
| `notification:unread-count` | `{ unreadCount }` |

- The token is only checked when the socket connects. Reconnect with a fresh token after a refresh.

---

## 11. Environment variables

| Variable | Set by | Used for |
|---|---|---|
| `baseUrl` | you | API base URL |
| `accessToken`, `refreshToken`, `userId` | Login / Verify OTP / Reset Password / Refresh | Mobile auth |
| `testFullName`, `testPhone`, `testPassword` | you | Sign-up and login bodies |
| `otpCode` | Sign Up / Resend OTP / Forgot Password (dev mock only) or you | OTP bodies |
| `adminEmail`, `adminPassword` | you | Dashboard login |
| `adminAccessToken`, `adminRefreshToken` | Dashboard › Auth › Login / Refresh | Dashboard auth |
| `areaId`, `addressId` | Addresses › Areas / List / Create | Addresses, checkout |
| `categorySlug`, `brandSlug`, `productSlug`, `productId`, `variantId` | Categories/Brands/Products requests | Catalog, cart, reviews, wishlist |
| `cartItemId` | Cart › View / Add | Cart line operations |
| `couponCode` | you, or Dashboard › Coupons › Create | Cart › Apply |
| `orderId`, `reviewId`, `analysisId`, `notificationId` | the matching list/create requests | Detail requests |
| `skinTypeId`, `concernId`, `beautyGoalId` | Skin Profile option lists | Skin profile body |
| `categoryId`, `brandId`, `bannerId`, `couponId`, `abandonedCartId`, `auditLogId`, `customerId`, `adminUserId` | Dashboard list/create requests | Dashboard detail requests |

Secret variables (tokens, passwords, OTP) ship empty. Do not commit filled-in environments.

---

## 12. Future integrations

### ERP Integration

**Status: PENDING**

No ERP is connected and the collection contains no ERP requests. The official ERP API documentation is needed
before implementation:

- Base URL (sandbox and production)
- Authentication method and credential handling
- Customer APIs
- Product APIs
- Inventory APIs
- Order APIs
- Invoice APIs
- Payment APIs
- IDs and mapping between ORÈ CARE and ERP records
- Error codes
- Webhooks (events, payloads, signing)
- Sandbox access
- Production configuration

### Shipping Providers

**Status: PENDING SHIPPING API DOCUMENTATION**

- No shipping company API is integrated.
- The backend has no shipping-company management endpoints. Orders store a delivery address snapshot and optional courier fields, which no endpoint currently exposes.
- The collection contains no shipment requests: no create, track, cancel, rates, AWB or webhook.

Intended future flow, to be built once the provider documentation is received:

```text
Customer
↓
Create Order
↓
Admin Dashboard
↓
Admin selects Shipping Company
↓
Backend
↓
Shipping Company API
↓
Create Shipment
↓
Shipment ID / AWB / Tracking
↓
Backend
↓
Dashboard / Customer
```
