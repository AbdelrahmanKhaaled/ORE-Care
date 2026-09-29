# ORÈ CARE — Frontend Readiness

**Date:** 2026-09-28  
**Decision:** READY FOR FRONTEND  
**This document does not start frontend work.**

The customer journey and the admin back office have HTTP APIs, validation, and tests. Two gaps are called out so the first screens are not built on missing endpoints. Neither gap is a broken security boundary.

## APIs ready for the customer app

| Flow | Endpoints |
|---|---|
| Registration / login | `POST /api/auth/request-otp`, `POST /api/auth/verify-otp` |
| Session | `POST /api/auth/refresh`, `POST /api/auth/logout`. Send only the access token as `Bearer` |
| Profile | `GET/PATCH /api/users/me` |
| Addresses | `GET/POST /api/users/addresses`, `PATCH/DELETE /api/users/addresses/:id`, set default |
| Skin profile | lookups `GET /api/skin-profile/skin-types|concerns|goals`, then `GET/POST/PATCH /api/skin-profile` |
| Skin analysis | `POST/GET /api/skin-analysis`, `GET /api/skin-analysis/:id` (mock analyzer, image URL only) |
| Recommendations | `GET /api/recommendations` |
| Catalog | `GET /api/catalog/categories`, `/brands`, `/products`, `/products/:slug` |
| Wishlist | `GET/POST/DELETE /api/wishlist` |
| Cart | `GET/POST/PATCH/DELETE /api/cart` |
| Checkout | `POST /api/orders` with `addressId` |
| Orders | `GET /api/orders`, `GET /api/orders/:id`, `DELETE /api/orders/:id` (cancel while `PENDING`) |
| Reviews | `POST /api/reviews/products/:productId` after `DELIVERED`, public list and rating summary |
| Inbox | `GET /api/notifications`, unread count, mark read |

Auth header: `Authorization: Bearer <accessToken>`.  
Success body: `{ success, message, data }`.  
Validation errors: HTTP 422, `code: VALIDATION_ERROR`, `errors[]`.

## APIs ready for the admin dashboard

All under `/api/admin` with an admin access token.

| Screen | Endpoints |
|---|---|
| Login | `POST /api/auth/admin/login` |
| Dashboard | `GET /api/admin/dashboard` |
| Products | list, create, get, patch (status, variants, images), soft delete |
| Categories / brands | full CRUD |
| Inventory | list, movements, adjust |
| Orders | list, detail, `PATCH .../status` (`CONFIRMED` deducts stock) |
| Users | list, detail, activate/suspend |
| Reviews | list, hide/publish |
| Analytics | `GET /api/admin/analytics` |

Do not call `GET /api/orders/admin/all` from new UI. Use `/api/admin/orders`.

## Customer journey (verified)

```
OTP register/login
  → profile
  → skin profile (required before analysis)
  → skin analysis (mock, stored on AiAnalysisSession)
  → recommendations (rules, ACTIVE products only)
  → catalog
  → wishlist / cart (ACTIVE product + active variant)
  → checkout (own address, price snapshot, cart cleared, PENDING, cash on delivery)
  → admin confirm (stock SALE in the same transaction)
  → PREPARING → OUT_FOR_DELIVERY → DELIVERED
  → review (DELIVERED only, rating recomputed)
```

Cancel is allowed only in `PENDING`, so stock is never deducted and never needs to be returned.

## Missing APIs (build these before the screen that needs them)

| Missing | Blocks |
|---|---|
| `GET` cities and areas | Address form. Create address requires an existing `areaId`. Areas exist in the database and in seed data, but no list route exists |
| Order-status notifications | Inbox stays empty until some module calls `NotificationsService.notify`. The inbox API itself is ready |
| Delivery fee, coupons, pickup, banners, routines | Later screens. Checkout is delivery + cash, fee 0 |

## Authentication flow for the client

1. Request OTP. In development the response includes `mockOtp`. Production refuses the mock OTP provider.
2. Verify OTP. Store `tokens.accessToken` and `tokens.refreshToken`. New users get HTTP 201.
3. Call APIs with the access token only.
4. On 401, `POST /api/auth/refresh` with the refresh token, then retry.
5. Logout with the refresh token.

A refresh token sent as `Bearer` is rejected (401). Suspended users are rejected at login and again on every request.

## Admin dashboard readiness

Ready to build against `/api/admin`. Permission behaviour to mirror in the UI:

- Customers receive 403 on every admin route.
- An admin cannot suspend themselves, another admin, or a super admin.
- A super admin can suspend customers and admins.
- Product delete is a soft archive.
- Confirming an order can return 409 when stock is short.

## Blockers

No security or data-integrity blocker remains for starting frontend work.

The address screen needs a cities/areas endpoint before it can be finished. That endpoint is a small follow-up, not a reason to hold auth, catalog, skin, cart, or admin UI.

## Automated verification

| Command | Result |
|---|---|
| `npm run test` | 24 files, **515 passed**, 0 failed |
| `npm run typecheck` | Passed |
| `npm run build` | Passed (`prisma generate` + `tsc`) |
