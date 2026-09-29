# ORÈ CARE — ERD to Prisma Schema Mapping

This document provides a comprehensive mapping of all **53 database entities** defined in [`docs/database/erd-final.md`](file:///f:/Abdo%20Khaled%20projects/Qeema_Node_Projects/ORE_Care/docs/database/erd-final.md) to their corresponding Prisma models in [`backend/prisma/schema.prisma`](file:///f:/Abdo%20Khaled%20projects/Qeema_Node_Projects/ORE_Care/backend/prisma/schema.prisma).

Target Database: **MySQL 8.0** (`utf8mb4_unicode_ci`) · ORM: **Prisma 7.10.0**

---

## Model Mapping Table

| ERD Entity | Prisma Model | Relations | Notes |
|---|---|---|---|
| `users` | `User` | 1:1 `UserProfile`, 1:N `OtpVerification`, 1:N `RefreshToken`, 1:N `AdminAuditLog`, 1:N `Address`, 1:1 `SkinProfile`, 1:N `SkinQuestionnaireResponse`, 1:N `AiAnalysisSession`, 1:N `Routine`, 1:1 `Cart`, 1:N `WishlistItem`, 1:N `Order`, 1:N `ProductReview`, 1:N `OrderReview`, 1:N `Notification`, 1:N `Coupon` (created), 1:N `CouponRedemption`, 1:N `InventoryMovement` (performed), 1:N `OrderStatusHistory` (changed), 1:N `Payment` (collected), 1:N `AppSetting` (updated) | Core identity entity supporting customers and admins (`role: UserRole`, `status: UserStatus`). Unique phone E.164 and email. Soft-delete via `deleted_at`. |
| `user_profiles` | `UserProfile` | N:1 `User` (CASCADE), N:1 `Area` (SET NULL) | 1:1 personal profile extension keyed by `userId` as PK. `preferredAreaId` provides the home screen area context. |
| `otp_verifications` | `OtpVerification` | N:1 `User` (CASCADE, nullable) | Mock OTP verification ledger for registration, login, and password reset. Nullable `userId` during pre-registration. |
| `refresh_tokens` | `RefreshToken` | N:1 `User` (CASCADE), 1:1 self-relation `replacedBy` (SET NULL) | Stateful refresh token rotation chain. SHA-256 token hash uniqueness. |
| `admin_audit_logs` | `AdminAuditLog` | N:1 `User` (SET NULL) | Immutable administrative activity log with JSON change payloads (`before`/`after`). |
| `cities` | `City` | 1:N `Area` | Top-level geographic administrative division (Governorate/City). Unique city name. |
| `areas` | `Area` | N:1 `City` (RESTRICT), 1:N `Address`, 1:N `Branch`, 1:N `UserProfile` | District/Neighborhood within a city. Composite unique `(cityId, name)`. Deliverability toggle & optional area-specific delivery fee. |
| `addresses` | `Address` | N:1 `User` (CASCADE), N:1 `Area` (RESTRICT), 1:N `OrderDelivery` | User saved shipping address. Supports apartment, building, floor, landmark, and coordinates. |
| `branches` | `Branch` | N:1 `Area` (RESTRICT), 1:N `BranchOpeningHour`, 1:N `OrderPickup` | Physical store / pickup branch location with coordinates for distance calculations ("1.2 km away"). |
| `branch_opening_hours` | `BranchOpeningHour` | N:1 `Branch` (CASCADE) | Day-of-week operating schedule (0=Sun..6=Sat) with `@db.Time(0)` opening/closing times. Composite PK `(branchId, dayOfWeek)`. |
| `skin_types` | `SkinType` | 1:N `SkinQuestionnaireResponse`, 1:N `ProductSkinType` | Master catalog of skin types (`DRY`, `OILY`, `COMBINATION`, `SENSITIVE`). Admin manageable lookup table. |
| `skin_concerns` | `SkinConcern` | 1:N `QuestionnaireResponseConcern`, 1:N `ProductSkinConcern` | Master catalog of skin concerns (`ACNE`, `DARK_SPOTS`, etc.). Admin manageable lookup table. |
| `beauty_goals` | `BeautyGoal` | 1:N `QuestionnaireResponseGoal`, 1:N `ProductBeautyGoal` | Master catalog of user beauty goals (`HYDRATION`, `GLOW`, etc.). Admin manageable lookup table. |
| `skin_questionnaire_responses` | `SkinQuestionnaireResponse` | N:1 `User` (CASCADE), N:1 `SkinType` (RESTRICT), 1:N `QuestionnaireResponseConcern`, 1:N `QuestionnaireResponseGoal`, 1:N `SkinProfile`, 1:1 `AiAnalysisSession` | Immutable record of user quiz submission (Steps 1–3) including age range and product preference. |
| `questionnaire_response_concerns` | `QuestionnaireResponseConcern` | N:1 `SkinQuestionnaireResponse` (CASCADE), N:1 `SkinConcern` (RESTRICT) | Explicit N:M junction recording concerns selected during questionnaire submission. Composite PK `(responseId, skinConcernId)`. |
| `questionnaire_response_goals` | `QuestionnaireResponseGoal` | N:1 `SkinQuestionnaireResponse` (CASCADE), N:1 `BeautyGoal` (RESTRICT) | Explicit N:M junction recording goals selected during questionnaire submission. Composite PK `(responseId, beautyGoalId)`. |
| `skin_profiles` | `SkinProfile` | N:1 `User` (CASCADE), N:1 `SkinQuestionnaireResponse` (CASCADE), N:1 `AiAnalysisSession` (SET NULL) | Pointers to user's currently active questionnaire response and latest AI session. Unique `userId`. |
| `ai_analysis_sessions` | `AiAnalysisSession` | N:1 `User` (CASCADE), 1:1 `SkinQuestionnaireResponse` (CASCADE), 1:N `SkinProfile`, 1:N `AiAnalysisMetric`, 1:N `AiRecommendation`, 1:N `Routine` | One AI run over a questionnaire response. Captures status, provider (`mock`), headline goal, report summary, and raw output JSON. |
| `ai_analysis_metrics` | `AiAnalysisMetric` | N:1 `AiAnalysisSession` (CASCADE) | Scores (0–100) for radar metrics (`HYDRATION`, `BRIGHTNESS`, `PORES`, `SENSITIVITY`, `TEXTURE`). Composite PK `(sessionId, metric)`. |
| `ai_recommendations` | `AiRecommendation` | N:1 `AiAnalysisSession` (CASCADE), N:1 `Product` (CASCADE) | Products recommended by the AI engine with ranked match scores and personalized reason strings. Composite unique `(sessionId, productId)`. |
| `routines` | `Routine` | N:1 `User` (CASCADE), N:1 `AiAnalysisSession` (SET NULL), 1:N `RoutineStep` | AI-generated skincare routine. `isActive: Boolean` indicates current routine displayed with "AI Routine Active" badge. |
| `routine_steps` | `RoutineStep` | N:1 `Routine` (CASCADE), N:1 `Product` (RESTRICT) | Individual routine step (Morning/Night), ordered by `stepOrder`, specifying step type (`CLEANSER`, `SERUM`, etc.) and benefit text. Composite unique `(routineId, period, stepOrder)`. |
| `categories` | `Category` | 1:N self-relation `parent`/`children` (RESTRICT), 1:N `ProductCategory` | Hierarchical catalog taxonomy (e.g. *Skincare → Serums*). Composite unique `(parentId, name)`. |
| `brands` | `Brand` | 1:N `Product` | Brand entity with logo, banner, and tagline. Unique brand name and slug. |
| `products` | `Product` | N:1 `Brand` (RESTRICT), 1:N `ProductCategory`, 1:N `ProductVariant`, 1:N `ProductImage`, 1:N `ProductTag`, 1:N `ProductSkinType`, 1:N `ProductSkinConcern`, 1:N `ProductBeautyGoal`, 1:N `DealProduct`, 1:N `WishlistItem`, 1:N `OrderItem`, 1:N `AiRecommendation`, 1:N `RoutineStep`, 1:N `ProductReview` | Core product definition with INCI ingredients, key ingredient, descriptions, denormalized ratings/sales counters, and fulltext search index. |
| `product_categories` | `ProductCategory` | N:1 `Product` (CASCADE), N:1 `Category` (CASCADE) | Explicit N:M junction mapping products to multiple categories. Composite PK `(productId, categoryId)`. |
| `product_variants` | `ProductVariant` | N:1 `Product` (CASCADE), 1:1 `Inventory`, 1:N `InventoryMovement`, 1:N `CartItem`, 1:N `OrderItem` | Specific purchasable product size/SKU (e.g., 50ml, 30ml) holding active selling price, compare-at price, and SKU uniqueness. |
| `product_images` | `ProductImage` | N:1 `Product` (CASCADE) | Product gallery image URLs with sort order and primary thumbnail flag. Composite unique `(productId, sortOrder)`. |
| `tags` | `Tag` | 1:N `ProductTag` | Freeform marketing and functional tags (e.g. "Hydrating", "Anti-Aging"). Unique name and slug. |
| `product_tags` | `ProductTag` | N:1 `Product` (CASCADE), N:1 `Tag` (CASCADE) | Explicit N:M junction tagging products. Composite PK `(productId, tagId)`. |
| `product_skin_types` | `ProductSkinType` | N:1 `Product` (CASCADE), N:1 `SkinType` (RESTRICT) | Explicit N:M junction matching products to compatible skin types. Composite PK `(productId, skinTypeId)`. |
| `product_skin_concerns` | `ProductSkinConcern` | N:1 `Product` (CASCADE), N:1 `SkinConcern` (RESTRICT) | Explicit N:M junction matching products to targeted concerns. Composite PK `(productId, skinConcernId)`. |
| `product_beauty_goals` | `ProductBeautyGoal` | N:1 `Product` (CASCADE), N:1 `BeautyGoal` (RESTRICT) | Explicit N:M junction matching products to supported goals. Composite PK `(productId, beautyGoalId)`. |
| `inventory` | `Inventory` | 1:1 `ProductVariant` (CASCADE) | Central stock record keyed directly by `variantId` as PK. On-hand quantity and low-stock threshold alert badge. |
| `inventory_movements` | `InventoryMovement` | N:1 `ProductVariant` (CASCADE), N:1 `Order` (SET NULL), N:1 `User` (SET NULL) | Double-entry stock ledger tracking all changes (`RESTOCK`, `SALE`, `RETURN`, `ADJUSTMENT`) per variant. |
| `deals` | `Deal` | 1:N `DealProduct` | Marketing promotions and flash sales with time windows (`startsAt`, `endsAt`). Unique slug. |
| `deal_products` | `DealProduct` | N:1 `Deal` (CASCADE), N:1 `Product` (CASCADE) | Products attached to a deal with discounted deal price and optional quantity limit. Composite PK `(dealId, productId)`. |
| `coupons` | `Coupon` | N:1 `User` (SET NULL, creator), 1:N `CouponRedemption`, 1:N `Cart`, 1:N `Order` | Discount promo codes (`PERCENTAGE`, `FIXED_AMOUNT`, `FREE_DELIVERY`) with caps, min order thresholds, and usage limits. Unique code. |
| `coupon_redemptions` | `CouponRedemption` | N:1 `Coupon` (RESTRICT), N:1 `User` (RESTRICT), 1:1 `Order` (CASCADE) | Audit record of coupon redemptions enforcing per-user usage limits. Unique `orderId`. |
| `banners` | `Banner` | Independent | Promotional banners for carousels with polymorphic deep link parameters (`linkType`, `linkValue`) and sort order. |
| `carts` | `Cart` | N:1 `User` (CASCADE), N:1 `Coupon` (SET NULL), 1:N `CartItem` | Active shopping cart. Unique `userId`. Holds optional applied coupon before checkout. |
| `cart_items` | `CartItem` | N:1 `Cart` (CASCADE), N:1 `ProductVariant` (CASCADE) | Items added to cart anchored to specific `variantId`. Prices are calculated dynamically from product/variant and active deals. Composite unique `(cartId, variantId)`. |
| `wishlist_items` | `WishlistItem` | N:1 `User` (CASCADE), N:1 `Product` (CASCADE) | User bookmarked products. Anchored to `productId` so customer picks desired variant when transferring to cart. Composite PK `(userId, productId)`. |
| `orders` | `Order` | N:1 `User` (RESTRICT), N:1 `Coupon` (SET NULL), 1:N `OrderItem`, 1:N `OrderStatusHistory`, 1:1 `OrderDelivery`, 1:1 `OrderPickup`, 1:N `Payment`, 1:1 `OrderReview`, 1:1 `CouponRedemption`, 1:N `InventoryMovement` | Master commercial order record. Unique order number (e.g. `OC-20250731-7K3QX`). Financial totals, customer snapshot, and status lifecycle. |
| `order_items` | `OrderItem` | N:1 `Order` (CASCADE), N:1 `Product` (SET NULL), N:1 `ProductVariant` (SET NULL), 1:1 `ProductReview` (SET NULL) | Order line item with dual nullable references to `productId` and `variantId`. Retains immutable product snapshot (name, brand, sku, size, unit price, quantity, line total). |
| `order_status_history` | `OrderStatusHistory` | N:1 `Order` (CASCADE), N:1 `User` (SET NULL, changedBy) | Audit trail of order status transitions for the customer "Delivery Progress" timeline. |
| `order_deliveries` | `OrderDelivery` | 1:1 `Order` (CASCADE), N:1 `Address` (SET NULL) | Courier delivery details populated when `fulfillmentType = 'DELIVERY'`. Keyed by `orderId` as PK. Snapshots delivery address and estimated delivery time. |
| `order_pickups` | `OrderPickup` | 1:1 `Order` (CASCADE), N:1 `Branch` (RESTRICT) | In-store pickup details populated when `fulfillmentType = 'PICKUP'`. Keyed by `orderId` as PK. Includes 6-character pickup verification code. |
| `payments` | `Payment` | N:1 `Order` (CASCADE), N:1 `User` (SET NULL, collectedBy) | Cash on Delivery payment tracking (`status: PENDING -> PAID`). Extensible with nullable provider fields for future gateways. |
| `product_reviews` | `ProductReview` | N:1 `Product` (CASCADE), N:1 `User` (CASCADE), 1:1 `OrderItem` (SET NULL) | Customer product rating (1–5) and review text with optional verified purchase link. Composite unique `(userId, productId)`. |
| `order_reviews` | `OrderReview` | 1:1 `Order` (CASCADE), N:1 `User` (CASCADE) | Overall order experience rating (1 Poor .. 5 Excellent) from "Rate Your Order" screen. Unique `orderId`. |
| `notifications` | `Notification` | N:1 `User` (CASCADE) | User notifications (`ORDER_STATUS`, `PROMOTION`, `ROUTINE`, `SYSTEM`) with deep link JSON payload and unread timestamp tracking. |
| `app_settings` | `AppSetting` | N:1 `User` (SET NULL, updatedBy) | Global configuration settings (`default_delivery_fee`, `free_delivery_threshold`, `currency`, `pickup_ready_hours`) stored as JSON. |

---

## Technical Summary

- **Total Entities Mapped**: 53
- **Primary Keys**: UUID v7 (`CHAR(36)`) for independent tables, composite PKs for explicit junction tables and 1:1 extensions (`UserProfile`, `Inventory`, `OrderDelivery`, `OrderPickup`).
- **Money Values**: `@db.Decimal(12, 2)` (and `Decimal(10, 7)` for coordinates, `Decimal(3, 2)` for review averages, `Decimal(5, 2)` for match scores).
- **Enums**: 25 native MySQL enums mapped to Prisma enums.
- **Indexes**: All foreign keys and high-frequency search/filter paths indexed per ERD specifications.
