# ORÈ CARE — Database Audit

**Date:** 2026-09-28  
**Schema:** `backend/prisma/schema.prisma` (Prisma 7, MySQL)  
**Constraint:** schema and migrations were not modified. Findings below are for a future migration only.

## Verdict

Relations, foreign keys, and the unique keys the live modules rely on are valid. Soft delete and timestamps are consistent on the catalog entities the API writes. Several tables exist for later features and have no module yet. No missing constraint blocks the current customer or admin flows.

## Relations used by live modules

| Model | Key constraints the code relies on | onDelete |
|---|---|---|
| `User` | unique `phoneE164`, unique `email` | — |
| `RefreshToken` | unique `tokenHash` | user Cascade |
| `Address` | `userId`, `areaId` | user Cascade, area Restrict |
| `SkinProfile` | unique `userId` | user Cascade |
| `AiAnalysisSession` | `userId`, unique `questionnaireResponseId` | — |
| `Product` | unique `slug`, `brandId` | brand Restrict |
| `ProductVariant` | unique `sku` | product Cascade |
| `Inventory` | PK = `variantId` (1:1) | variant Cascade |
| `Cart` | unique `userId` | user Cascade |
| `CartItem` | unique `(cartId, variantId)` | both Cascade |
| `WishlistItem` | PK `(userId, productId)` | both Cascade |
| `Order` | unique `orderNumber`, `userId` | user Restrict (history kept) |
| `ProductReview` | unique `(userId, productId)`, unique `orderItemId` | product/user Cascade |
| `Notification` | `userId` | user Cascade |

Order → user is `Restrict`, so a customer with orders cannot be hard-deleted. The API never hard-deletes users. That matches the soft-delete column on `User`.

## Enums vs code

Live modules only write values that exist:

- `OrderStatus`: customer cancel writes `CANCELLED` from `PENDING` only. Admin writes `CONFIRMED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`. `READY_FOR_PICKUP` and `PICKED_UP` are in the enum and are counted as completed revenue, but no route sets them.
- `PaymentMethod`: checkout always writes `CASH_ON_DELIVERY`.
- `FulfillmentType`: checkout always writes `DELIVERY`.
- `ReviewStatus`: `PUBLISHED` / `HIDDEN` only.
- `InventoryMovementType`: admin adjust allows `RESTOCK`, `ADJUSTMENT`, `RETURN`. Confirm writes `SALE`. `ORDER_CANCELLED` is never written, because cancel is allowed only while the order is still `PENDING` (stock has not been deducted).

## Soft delete

`deletedAt` exists on `User`, `Category`, `Brand`, `Product`.

| Query surface | Filters `deletedAt: null` |
|---|---|
| Public catalog | Yes (categories, brands, products) |
| Wishlist / cart availability | Yes, plus `ProductStatus.ACTIVE` |
| Recommendations | Yes, plus active variant |
| Admin product list | Yes, unless `includeDeleted=true` |
| Admin category/brand list and get | Yes |
| Auth middleware | Rejects `deletedAt !== null` |

Admin category and brand delete sets `deletedAt` and `isActive = false` but keeps `slug` and `name`. Those columns are unique, so a deleted slug cannot be reused until a future migration makes the unique key partial or the delete renames the slug. Same for product slug. This is a product limitation, not a runtime bug.

## Indexes vs query patterns

Present and matched to current filters:

- Products: `(status, deletedAt)`, `(brandId, status)`, `createdAt`, fulltext on name.
- Orders: `userId` usage goes through repository filters; `orderNumber` is unique.
- Reviews: `(productId, status, createdAt)`.
- Inventory movements: `(variantId, createdAt)`.
- Notifications: listed per `userId`.
- Cart items and wishlist: unique keys cover the lookup used on add.

Not worth a migration for the current traffic:

- Unread notifications filter `userId + readAt` and sort by `createdAt`. A composite `(userId, readAt, createdAt)` would help only after the inbox is large.
- Admin order search uses `contains` on `orderNumber`, `customerName`, and `customerPhone`. That cannot use a normal btree index. Acceptable until order volume is high.

## Tables with no module

These models are in the schema and are not written or read by `src/modules` (except `AdminAuditLog`, which auth writes on admin login only):

`City`, `Area` (read indirectly when an address is loaded), `Branch`, `BranchOpeningHour`, `Tag`, `ProductTag`, `Deal`, `DealProduct`, `Coupon`, `CouponRedemption`, `Banner`, `AiRecommendation`, `Routine`, `RoutineStep`, `OrderPickup`, `OrderReview`, `AppSetting`.

`Area` is required to create an address (`areaId`), but there is no cities/areas list endpoint. See the frontend readiness report.

## Nullable fields

Checked against current writes:

- `Product.publishedAt` stays null until the product is `ACTIVE`. Admin sets it once.
- `OrderItem.productId` / `variantId` are nullable so catalog deletion does not destroy order lines. Confirm treats a missing `variantId` as a conflict.
- `User.passwordHash` is required. Phone sign-up stores an empty string. `comparePassword` returns false for a non-scrypt value, so that empty hash cannot pass admin login.
- `User.email` is nullable. Correct for OTP customers.

## Timestamp consistency

Catalog, users, orders, cart, reviews, and notifications use `createdAt` / `updatedAt` mapped to `created_at` / `updated_at`. Join tables that are pure links (`ProductCategory`, `WishlistItem`, questionnaire links) correctly omit `updatedAt`. No naming drift was found on the models the API writes.
