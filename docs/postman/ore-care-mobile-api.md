# ORÈ CARE — Mobile API (Postman Reference)

Reference for mobile developers integrating with the **current** ORÈ CARE customer API.
Everything here mirrors the backend routes, Zod validators and response types in `backend/src/modules`.
Admin Dashboard APIs are intentionally excluded.

| File | Purpose |
| --- | --- |
| `ore-care-mobile.postman_collection.json` | Postman Collection v2.1 — `ORÈ CARE — Mobile API` |
| `ore-care-mobile.postman_environment.json` | Postman environment — `ORÈ CARE — Local` |
| `ore-care-mobile-api.md` | This document |

## 1. Base URL

| Environment | `baseUrl` |
| --- | --- |
| Local | `http://localhost:4000/api/v1` |

- Every request in the collection uses `{{baseUrl}}`; change only this variable to target another server.
- The backend also mirrors the feature modules (not `/health`) under unversioned `/api/*`. Mobile clients should use `/api/v1`.
- Request bodies are JSON (`Content-Type: application/json`). Bodies larger than the server limit return `413`.

## 2. Authentication

Accounts are identified by **phone number + password**. A WhatsApp OTP is used **only** to verify the phone during sign-up and to reset a forgotten password.

| Item | Value |
| --- | --- |
| Header | `Authorization: Bearer <accessToken>` |
| Access token lifetime | 15 minutes by default (`JWT_ACCESS_EXPIRES_IN`) |
| Refresh token lifetime | 30 days (`JWT_REFRESH_EXPIRES_IN_DAYS`) |
| Refresh rotation | Every `POST /auth/refresh` returns a **new** refresh token; the old one is revoked |
| Refresh reuse | Re-using an already-rotated refresh token revokes **all** sessions of that user |
| Missing / invalid / expired token | `401 UNAUTHORIZED` |
| Suspended account | `403 FORBIDDEN` |
| Customer sign-in | Only `CUSTOMER` accounts can use `POST /auth/login` |

### Phone numbers

- Egyptian or GCC mobile numbers. Accepted input: `+<code>…`, `00<code>…`, `<code>…` or Egyptian local `01XXXXXXXXX`.
- The server normalises numbers to E.164 (`phoneE164` in responses).

### Passwords and OTP codes

- `password`: 8–64 characters, with at least one letter and one number.
- `otpCode`: 4–8 digits, single use, limited attempts.
- With the development **mock** OTP provider (non-production only), `request-otp`, `resend-otp` and `password/forgot` responses include `data.mockOtp`. The collection's test scripts copy it into `{{otpCode}}`. Real providers never return the code.

### Rate limits (per 15-minute window)

| Action | Per phone | Per IP |
| --- | --- | --- |
| OTP code requests (sign-up, resend, forgot password) | 5 | 30 |
| Failed OTP verifications | 10 | 50 |
| Failed logins | 10 | 50 |

Exceeding a limit returns `429 TOO_MANY_REQUESTS` with `error.details.retryAfterSeconds`.

### Auth flows

```
Sign up:          POST /auth/register/request-otp → (POST /auth/register/resend-otp) → POST /auth/register/verify → tokens
Sign in:          POST /auth/login → tokens
Forgot password:  POST /auth/password/forgot → POST /auth/password/reset → tokens (all old sessions revoked)
Keep session:     POST /auth/refresh (on 401 with an expired access token)
Sign out:         POST /auth/logout (send the refresh token)
```

## 3. Collection Structure

```
ORÈ CARE — Mobile API
└── Mobile
    ├── System              (2)
    ├── Auth                (8)
    ├── Profile             (2)
    ├── Addresses           (6)
    ├── Categories          (3)
    ├── Brands              (3)
    ├── Products            (4)
    ├── Wishlist            (3)
    ├── Cart                (7)
    ├── Checkout            (2)
    ├── Orders              (6)
    ├── Loyalty             (2)
    ├── Reviews             (6)
    ├── Skin Profile        (7)
    ├── AI Skin Analysis    (4)
    ├── Recommendations     (1)
    └── Notifications       (4)
```

- **70 requests** in 17 feature folders: 24 public, 46 authenticated.
- Auth is set once at collection level (Bearer `{{accessToken}}`). Public requests override it with **No Auth**.
- Every request description has the sections **Purpose / Authentication / Request / Business Rules / Success Response / Errors**.
- Test scripts only assert the status code and `success: true`, and save tokens/IDs to the environment. No request runs automatically; requests that create or change data (place order, cancel order, delete address, etc.) are flagged in their descriptions and should be sent manually.

### Environment variables (`ORÈ CARE — Local`)

| Variable | Default | Set by |
| --- | --- | --- |
| `baseUrl` | `http://localhost:4000/api/v1` | you |
| `accessToken` *(secret)* | empty | Sign Up - Verify OTP, Sign In, Reset Password, Refresh Session; cleared by Logout |
| `refreshToken` *(secret)* | empty | same as `accessToken` |
| `testFullName` | `Test Customer` | you |
| `testPhone` | empty | you — use a **test** number |
| `testPassword` *(secret)* | empty | you — use a **test** password |
| `otpCode` *(secret)* | empty | mock OTP responses (`data.mockOtp`), or you |
| `userId` | empty | auth responses / Get My Profile |
| `areaId` | empty | List Delivery Areas |
| `addressId` | empty | List My Addresses / Create Address |
| `categorySlug` | `cleansers` | List Categories |
| `brandSlug` | `cerave` | List Brands |
| `productSlug` | `cerave-foaming-facial-cleanser` | List Products |
| `productId` | empty | List Products / Get Product |
| `variantId` | empty | Get Product |
| `cartItemId` | empty | Get Cart / Add Item |
| `couponCode` | empty | you |
| `orderId` | empty | Place Order / List Orders |
| `reviewId` | empty | List My Reviews / Review Product |
| `skinTypeId`, `concernId`, `beautyGoalId` | empty | Skin Profile option lists |
| `analysisId` | empty | Start / List Skin Analyses |
| `notificationId` | empty | List Notifications |

The slug defaults match the development seed data. No production credentials, tokens, OTP codes or customer data are stored in either file.

## 4. Modules

| Module | Folder(s) | Auth |
| --- | --- | --- |
| Health | System | Public |
| Auth | Auth | Public |
| Users | Profile, Addresses | Customer |
| Catalog | Categories, Brands, Products | Public (variant stock: signed-in) |
| Inventory | Products → Get Variant Stock | Signed-in |
| Wishlist | Wishlist | Customer |
| Cart (incl. coupons) | Cart | Customer |
| Orders | Checkout, Orders | Customer |
| Loyalty | Loyalty | Customer |
| Reviews | Reviews | Public listing, customer writes |
| Skin Profile | Skin Profile | Public option lists, customer profile |
| Skin Analysis | AI Skin Analysis | Customer |
| Recommendations | Recommendations | Customer |
| Notifications | Notifications | Customer |

## 5. Endpoints

Paths are relative to `{{baseUrl}}`. 🔓 = public, 🔒 = Bearer token.

| Folder | Method | Path | Auth | Postman request |
| --- | --- | --- | --- | --- |
| System | GET | `/health` | 🔓 | Health Check |
| System | GET | `/health/ready` | 🔓 | Readiness Check |
| Auth | POST | `/auth/register/request-otp` | 🔓 | Sign Up - Request OTP |
| Auth | POST | `/auth/register/resend-otp` | 🔓 | Sign Up - Resend OTP |
| Auth | POST | `/auth/register/verify` | 🔓 | Sign Up - Verify OTP |
| Auth | POST | `/auth/login` | 🔓 | Sign In |
| Auth | POST | `/auth/password/forgot` | 🔓 | Forgot Password |
| Auth | POST | `/auth/password/reset` | 🔓 | Reset Password |
| Auth | POST | `/auth/refresh` | 🔓 | Refresh Session |
| Auth | POST | `/auth/logout` | 🔓 | Logout |
| Profile | GET | `/users/me` | 🔒 | Get My Profile |
| Profile | PATCH | `/users/me` | 🔒 | Update My Profile |
| Addresses | GET | `/users/delivery-areas` | 🔒 | List Delivery Areas |
| Addresses | GET | `/users/addresses` | 🔒 | List My Addresses |
| Addresses | POST | `/users/addresses` | 🔒 | Create Address |
| Addresses | PATCH | `/users/addresses/:id` | 🔒 | Update Address |
| Addresses | PATCH | `/users/addresses/:id/default` | 🔒 | Set Default Address |
| Addresses | DELETE | `/users/addresses/:id` | 🔒 | Delete Address |
| Categories | GET | `/catalog/categories` | 🔓 | List Categories |
| Categories | GET | `/catalog/categories/:slug` | 🔓 | Get Category |
| Categories | GET | `/catalog/products?category=:slug` | 🔓 | List Category Products |
| Brands | GET | `/catalog/brands` | 🔓 | List Brands |
| Brands | GET | `/catalog/brands/:slug` | 🔓 | Get Brand |
| Brands | GET | `/catalog/products?brand=:slug` | 🔓 | List Brand Products |
| Products | GET | `/catalog/products` | 🔓 | List Products |
| Products | GET | `/catalog/products?search=…` | 🔓 | Search Products |
| Products | GET | `/catalog/products/:slug` | 🔓 | Get Product |
| Products | GET | `/inventory/variants/:variantId` | 🔒 | Get Variant Stock |
| Wishlist | GET | `/wishlist` | 🔒 | Get Wishlist |
| Wishlist | POST | `/wishlist/items` | 🔒 | Add To Wishlist |
| Wishlist | DELETE | `/wishlist/items/:productId` | 🔒 | Remove From Wishlist |
| Cart | GET | `/cart` | 🔒 | Get Cart |
| Cart | POST | `/cart/items` | 🔒 | Add Item |
| Cart | PATCH | `/cart/items/:id` | 🔒 | Update Item Quantity |
| Cart | DELETE | `/cart/items/:id` | 🔒 | Remove Item |
| Cart | DELETE | `/cart/clear` | 🔒 | Clear Cart |
| Cart | POST | `/cart/coupon` | 🔒 | Apply Coupon |
| Cart | DELETE | `/cart/coupon` | 🔒 | Remove Coupon |
| Checkout | POST | `/orders/preview` | 🔒 | Preview Order |
| Checkout | POST | `/orders` | 🔒 | Place Order |
| Orders | GET | `/orders?scope=current` | 🔒 | List Current Orders |
| Orders | GET | `/orders?scope=past` | 🔒 | List Previous Orders |
| Orders | GET | `/orders/:id` | 🔒 | Get Order |
| Orders | DELETE | `/orders/:id` | 🔒 | Cancel Order |
| Orders | POST | `/orders/:id/review` | 🔒 | Rate Order |
| Orders | POST | `/orders/:id/reorder` | 🔒 | Reorder |
| Loyalty | GET | `/loyalty` | 🔒 | Get Loyalty Balance |
| Loyalty | GET | `/loyalty/transactions` | 🔒 | List Loyalty Transactions |
| Reviews | GET | `/products/:productId/reviews` | 🔓 | List Product Reviews |
| Reviews | GET | `/products/:productId/rating-summary` | 🔓 | Get Product Rating Summary |
| Reviews | GET | `/reviews/me` | 🔒 | List My Reviews |
| Reviews | POST | `/reviews/products/:productId` | 🔒 | Review Product |
| Reviews | PATCH | `/reviews/:id` | 🔒 | Update My Review |
| Reviews | DELETE | `/reviews/:id` | 🔒 | Delete My Review |
| Skin Profile | GET | `/skin-profile/skin-types` | 🔓 | List Skin Types |
| Skin Profile | GET | `/skin-profile/concerns` | 🔓 | List Skin Concerns |
| Skin Profile | GET | `/skin-profile/goals` | 🔓 | List Beauty Goals |
| Skin Profile | GET | `/skin-profile` | 🔒 | Get My Skin Profile |
| Skin Profile | POST | `/skin-profile` | 🔒 | Create Skin Profile |
| Skin Profile | PATCH | `/skin-profile` | 🔒 | Update Skin Profile |
| Skin Profile | DELETE | `/skin-profile` | 🔒 | Delete Skin Profile |
| AI Skin Analysis | POST | `/skin-analysis` | 🔒 | Start Skin Analysis |
| AI Skin Analysis | GET | `/skin-analysis` | 🔒 | List Skin Analyses |
| AI Skin Analysis | GET | `/skin-analysis/:id` | 🔒 | Get Skin Analysis Result |
| AI Skin Analysis | DELETE | `/skin-analysis/:id` | 🔒 | Delete Skin Analysis |
| Recommendations | GET | `/recommendations` | 🔒 | Get Recommendations |
| Notifications | GET | `/notifications` | 🔒 | List Notifications |
| Notifications | GET | `/notifications/unread-count` | 🔒 | Get Unread Count |
| Notifications | PATCH | `/notifications/:id/read` | 🔒 | Mark Notification As Read |
| Notifications | PATCH | `/notifications/read-all` | 🔒 | Mark All Notifications As Read |

These 70 requests cover the 66 customer-facing backend routes. `GET /catalog/products` appears 4 times (all, by category, by brand, search) and `GET /orders` twice (current, past) as separate screen-oriented requests.

## 6. Request Requirements

Required fields are marked **bold**. Lengths are character counts.

### Auth

| Request | Body |
| --- | --- |
| Sign Up - Request OTP | **`fullName`** (2–120), **`phone`**, **`password`**, **`acceptTerms`** (must be `true`) |
| Sign Up - Resend OTP | **`phone`** |
| Sign Up - Verify OTP | **`phone`**, **`otpCode`** |
| Sign In | **`phone`**, **`password`** |
| Forgot Password | **`phone`** |
| Reset Password | **`phone`**, **`otpCode`**, **`password`** (new) |
| Refresh Session | **`refreshToken`** |
| Logout | `refreshToken` (optional) |

### Profile and addresses

- `PATCH /users/me`: at least one of `fullName` (2–120), `email` (≤191, nullable), `avatarUrl` (URL ≤500, nullable), `gender` (`FEMALE` \| `MALE` \| `PREFER_NOT_TO_SAY`, nullable), `dateOfBirth` (`YYYY-MM-DD`, nullable), `preferredAreaId` (nullable). There is no file upload.
- `POST /users/addresses`: **`areaId`** (a deliverable area from `GET /users/delivery-areas`), **`recipientName`** (2–120), **`recipientPhone`** (9–20 digits/spaces/`+-()`), **`street`** (2–150), **`building`** (1–50), plus optional `label` (≤50, default `Home`), `floor` (≤20), `apartment` (≤20), `landmark` (≤255), `latitude` (−90…90), `longitude` (−180…180), `isDefault` (default `false`).
- `PATCH /users/addresses/:id`: at least one of the create fields.
- `PATCH /users/addresses/:id/default`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all`: no body.

### Catalog, wishlist and cart

| Request | Input |
| --- | --- |
| List Products | Query `page`, `limit`, `search` (≤100), `category` slug (≤120), `brand` slug (≤120), `sort` = `newest` (default) \| `price_asc` \| `price_desc` \| `popularity` |
| Add To Wishlist | **`productId`** |
| Add Item (cart) | **`variantId`**, **`quantity`** (1–99) |
| Update Item Quantity | **`quantity`** (0–99; `0` removes the line) |
| Apply Coupon | **`code`** (≤40) |

### Checkout

`POST /orders/preview` and `POST /orders` take the same body:

| Field | Rules |
| --- | --- |
| **`addressId`** | One of the customer's own addresses, in a deliverable area |
| `loyaltyPoints` | Integer ≥ 0. 10 points = 1 SAR |
| `couponCode` | ≤40, nullable. The code the checkout screen is showing. If it differs from the cart's current coupon the request fails with `COUPON_CHANGED`. Omit it to skip the check |
| `notes` | 1–500 characters (stored on the order) |

### Orders and reviews

| Request | Body |
| --- | --- |
| Rate Order | **`items`**: 1–50 entries of `{ productId (uuid), rating (integer 1–5), comment? (3–2000) }`, one per product in the order, no duplicates. Legacy form: `rating` + `comment` for the whole order (applied to every product). Send one form, not both |
| Reorder | No body |
| Review Product | **`rating`** (integer 1–5), `comment` (3–2000) |
| Update My Review | At least one of `rating`, `comment` (3–2000, or `null` to remove it) |

### Skin profile and analysis

| Request | Body |
| --- | --- |
| Create / Update Skin Profile | `skinTypeId`, `concernIds` (≤10, unique), `beautyGoalIds` (≤10, unique), `ageRange` = `AGE_18_25` \| `AGE_25_35` \| `AGE_35_PLUS`, `productPreference` = `NATURAL` \| `PREMIUM` \| `SIMPLE_ROUTINE` |
| Start Skin Analysis | `imageUrl` (optional, `http(s)` URL, ≤2048) |

Each request's Postman description lists the exact field rules from its validator.

## 7. Response Overview

### Success

```json
{
  "success": true,
  "message": "…",
  "data": {}
}
```

- Money values are numbers in **SAR** (`currency: "SAR"`).
- Dates are ISO-8601 strings.
- Create endpoints return `201` (`/auth/register/verify`, `/users/addresses`, `/wishlist/items`, `/orders`, `/orders/:id/review`, `/reviews/products/:productId`, `/skin-profile` POST, `/skin-analysis` POST). Everything else returns `200`, including `POST /cart/items`.
- Auth responses: `data: { user: { id, fullName, phoneE164, email, role, status, avatarUrl }, tokens: { accessToken, refreshToken } }`. `register/verify` also returns `isNewUser`. `refresh` returns `data: { accessToken, refreshToken }`.

The full response shape for each endpoint is in its Postman description. Saved examples exist only where the shape is stable and taken from the backend types.

## 8. Errors

```json
{
  "success": false,
  "message": "Request validation failed",
  "code": "VALIDATION_ERROR",
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "path": "phone", "message": "Phone number is required" }]
  },
  "errors": [{ "path": "phone", "message": "Phone number is required" }]
}
```

| HTTP | `code` | When |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | Business precondition failed (e.g. empty cart, undeliverable address, invalid/expired OTP) |
| 401 | `UNAUTHORIZED` | Missing/invalid/expired access token, wrong phone or password, invalid refresh token |
| 403 | `FORBIDDEN` | Suspended account; reviewing a product that was not in a delivered order |
| 404 | `NOT_FOUND` | Resource not found or owned by another customer |
| 409 | `CONFLICT` | State conflict (duplicate phone, already reviewed, order not cancellable, stock/coupon/loyalty changes at checkout). `error.details.reason` identifies the case |
| 413 | — | Request body too large |
| 422 | `VALIDATION_ERROR` | Body, query or path failed validation; `errors[]` lists `{ path, message }` |
| 429 | `TOO_MANY_REQUESTS` | Rate limit hit; `error.details.retryAfterSeconds` |
| 500 | `INTERNAL_ERROR` | Unexpected server error |
| 503 | `SERVICE_UNAVAILABLE` | Dependency down (`/health/ready`) or OTP provider unavailable |

Checkout `409` reasons (`error.details.reason`): `COUPON_CHANGED`, `LOYALTY_POINTS_UNAVAILABLE`, `INSUFFICIENT_LOYALTY_POINTS`, `CART_CHANGED`, coupon rejections `COUPON_*`. Unavailable cart lines return `details.items: [{ cartItemId, sku, reason: UNAVAILABLE | INSUFFICIENT_STOCK, available?, requested? }]`.

## 9. Pagination

Paginated responses use:

```json
{
  "items": [],
  "pagination": { "page": 1, "limit": 20, "total": 0, "totalPages": 0 }
}
```

| Endpoint | `page` | `limit` default | `limit` max | Other query params |
| --- | --- | --- | --- | --- |
| `GET /catalog/products` | ≥1, default 1 | 20 | 100 | `search`, `category`, `brand`, `sort` |
| `GET /orders` | ≥1, default 1 | 20 | 100 | `scope` = `current` \| `past` |
| `GET /loyalty/transactions` | ≥1, default 1 | 20 | 100 | — |
| `GET /products/:productId/reviews` | ≥1, default 1 | 10 | 50 | `sort` = `newest` \| `highest` \| `lowest` |
| `GET /reviews/me` | ≥1, default 1 | 10 | 50 | — |
| `GET /skin-analysis` | ≥1, default 1 | 20 | 100 | — |
| `GET /recommendations` | ≥1, default 1 | 20 | 50 | `category`, `brand` |
| `GET /notifications` | ≥1, default 1 | 20 | 100 | `unread` = `true` \| `false`, `type` = `ORDER_STATUS` \| `PROMOTION` \| `ROUTINE` \| `SYSTEM` |

- `GET /catalog/products` is lenient: an invalid `page`/`limit` falls back to the default and a `limit` above 100 is clamped to 100.
- All other endpoints reject out-of-range values with `422 VALIDATION_ERROR`.
- Category, brand, wishlist, cart, address and skin-profile option lists are not paginated.

## 10. Business Rules

### Cart and coupons

- Cart lines are per variant; a line may not exceed 99 units, and stock is checked against current inventory.
- One coupon per cart, applied via `POST /cart/coupon` and removed via `DELETE /cart/coupon`. The cart response reflects the discount.

### Checkout and orders

- Payment: `CASH_ON_DELIVERY` only. Fulfilment: `DELIVERY` only.
- `Preview Order` runs exactly the same checks as `Place Order` without persisting anything.
- Total = subtotal − coupon discount + delivery fee (after a free-delivery coupon) − loyalty discount.
- New orders start as `PENDING`. Ordered lines are removed from the cart. Stock is deducted when the store **confirms** the order.
- Order statuses: `PENDING` → `CONFIRMED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`, or `CANCELLED` (`READY_FOR_PICKUP` / `PICKED_UP` exist in the enum).
- `scope=current`: `PENDING`, `CONFIRMED`, `PREPARING`, `READY_FOR_PICKUP`, `OUT_FOR_DELIVERY`. `scope=past`: `DELIVERED`, `PICKED_UP`, `CANCELLED`.
- Customers can cancel only `PENDING` orders; spent loyalty points are returned and the coupon use is released.
- `GET /orders/:id` returns `canCancel`, `canReview` and the `statusHistory` timeline (used for tracking).
- An order can be rated once, only when `DELIVERED` or `PICKED_UP`. Every product in the order must be rated; a missing product or a product that isn't in the order returns `422` (`items` / `items.N.productId`).
- `GET /orders/:id` items include `review` (`{ rating, comment, createdAt }` or `null`): the product review written from this order.
- `Reorder` adds the order's products back into the existing cart (merged with what is already there) at **today's prices**, capped by stock and the per-line maximum. The response is `{ cart, items, priceChangedCount }`; each item has `status` (`ADDED` | `PARTIAL` | `UNAVAILABLE` | `OUT_OF_STOCK`), `requestedQuantity`, `addedQuantity`, `previousUnitPrice` and `currentUnitPrice`. If nothing can be added it returns `409` with `error.details.items` and the cart is unchanged. Nothing is ordered; the customer still checks out normally. The customer app shows it for previous orders.

### Loyalty

- Earn **20 points per 100 SAR**, credited when the order is delivered.
- Redeem **10 points = 1 SAR** at checkout.
- Maximum redeemable on an order = min(balance, payable amount); see `loyalty.maxRedeemablePoints` in `Preview Order`.
- Points do not expire.

### Reviews

- A customer can review a product only if it was part of one of their delivered orders, once per product.
- New reviews are published immediately; the store can hide them. Public listings show the reviewer's display name only.
- Rating a delivered order (`POST /orders/:id/review`) publishes each product's rating and feedback as a verified review. A customer keeps one review per product: rating the same product from a later order deletes the previous review (even a hidden one) and saves the new one.

### Realtime (Socket.IO)

Notifications and order status changes are pushed live over [Socket.IO v4](https://socket.io/docs/v4/), so the app does not need to poll `GET /notifications`. Socket.IO is not part of the Postman collection.

- **URL:** the API origin without `/api/v1` (e.g. `http://localhost:4000`), default path `/socket.io`.
- **Auth:** send the access token in the handshake, either as `auth: { token: "{{accessToken}}" }` or as an `Authorization: Bearer {{accessToken}}` header. Refresh tokens are rejected.
- **Handshake errors** (`connect_error`): `Authentication token is required`, `Invalid token`, `Token has expired` (refresh the token, then reconnect), `User not found`, `Your account has been suspended`.
- The socket only receives events for its own user; every signed-in device of that user receives them.

| Event | Payload | When |
| --- | --- | --- |
| `notification:new` | `{ notification, unreadCount }`; `notification` has the same shape as a `GET /notifications` item | A notification is created for the user |
| `notification:unread-count` | `{ unreadCount }` | Notifications are marked read (on any device) |
| `order:status` | `{ orderId, orderNumber, status, notificationId }` | An order status changed; refresh `GET /orders/:id` |

Delivery is best-effort: events sent while the app is disconnected are not replayed, so refresh `GET /notifications/unread-count` after reconnecting.

### Skin profile, analysis and recommendations

- `GET /skin-profile` returns `200` with `exists: false` when no profile has been created.
- Skin analysis is produced by the backend analyser from the profile answers and an optional image URL.
- Recommendations are rule-based; without a skin profile the list is empty and `basedOn` shows which inputs were used.

## 11. Known API Limitations / Gaps

The following mobile features have **no endpoint today**. They are not in the collection.

| Feature | Status |
| --- | --- |
| Passwordless sign-in with OTP | NOT AVAILABLE IN CURRENT API (login is phone + password; OTP is only for sign-up and password reset) |
| Change password while signed in | NOT AVAILABLE IN CURRENT API (only forgot/reset via OTP) |
| Delete my account | NOT AVAILABLE IN CURRENT API |
| Avatar / skin-analysis image file upload | NOT AVAILABLE IN CURRENT API (only `avatarUrl` / `imageUrl` URLs are accepted) |
| Online payment (cards, wallets) | NOT AVAILABLE IN CURRENT API (cash on delivery only) |
| Store pickup at checkout | NOT AVAILABLE IN CURRENT API (checkout creates `DELIVERY` orders only) |
| List available coupons for the customer | NOT AVAILABLE IN CURRENT API (codes can only be applied to the cart) |
| Push notifications / device token registration | NOT AVAILABLE IN CURRENT API |
| Delete a notification / mark as unread | NOT AVAILABLE IN CURRENT API |
| Dedicated order tracking endpoint | NOT AVAILABLE IN CURRENT API (use `GET /orders/:id` → `status` + `statusHistory`) |
| Cancellation reason from the customer | NOT AVAILABLE IN CURRENT API (`DELETE /orders/:id` takes no body) |
| Reorder a previous order | NOT AVAILABLE IN CURRENT API |
| Guest cart (no account) | NOT AVAILABLE IN CURRENT API (cart requires a token) |
| Get product by ID | NOT AVAILABLE IN CURRENT API (products are fetched by `slug`) |
| Product list filters for featured, price range or skin type | NOT AVAILABLE IN CURRENT API (`search`, `category`, `brand`, `sort` only) |
| "Is this product in my wishlist?" single check | NOT AVAILABLE IN CURRENT API (read `GET /wishlist`) |

Documentation notes:

- The OpenAPI (Swagger) annotations for `POST /orders` and `POST /orders/preview` do not list `couponCode`, but the validator accepts it (documented in this collection).
- `GET /inventory/variants/:variantId` requires a token even though product details are public; each variant in `GET /catalog/products/:slug` already includes `stockStatus` and `availableQuantity`.

## 12. Excluded APIs

Not included because they are admin-only or not meant for the mobile app:

| Endpoint(s) | Reason |
| --- | --- |
| `POST /auth/admin/login` | Admin Dashboard sign-in |
| `GET /orders/admin/all`, `PATCH /orders/:id/confirm`, `PATCH /orders/:id/status` | Staff order management |
| `PATCH /inventory/variants/:variantId/adjust`, `GET /inventory/variants/:variantId/movements` | Staff inventory management |
| `/admin/*` (catalog, users, orders, reviews, analytics, inventory, coupons, loyalty, permissions, audit logs) | Admin Dashboard |
