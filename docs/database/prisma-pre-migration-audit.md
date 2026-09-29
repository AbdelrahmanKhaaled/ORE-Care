# ORÈ CARE — Prisma Pre-Migration Audit

**Document Version:** 1.0.0  
**Audit Date:** 2026-09-27  
**Auditor:** Senior Prisma Engineer & Database Architect  
**Target Database:** MySQL 8.0+ (InnoDB, `utf8mb4_unicode_ci`)  
**ORM:** Prisma 7.10.0  
**Source of Truth:** [`docs/database/erd-final.md`](./erd-final.md)  
**Prisma Schema:** [`backend/prisma/schema.prisma`](../../backend/prisma/schema.prisma)  
**Prisma Mapping Matrix:** [`docs/database/prisma-mapping.md`](./prisma-mapping.md)  

---

## Executive Summary

A comprehensive pre-migration architectural audit was performed on the database design and Prisma implementation for **ORÈ CARE**. The schema faithfully implements all **53 database entities** and **25 enum definitions** specified in the approved final ERD (`erd-final.md`).

All validation, format, code-generation, and TypeScript type-checking milestones passed with **zero errors and zero warnings**:
- `prisma format`: Cleanly formatted.
- `prisma validate`: Schema is strictly valid.
- `prisma generate`: Generated 53 type-safe TypeScript models in 425ms.
- TypeScript compiler (`tsc --noEmit`): 0 compilation errors across backend code and generated models.
- Backend test suite: 12 / 12 Vitest tests passed.

No database migrations (`prisma migrate dev` / `prisma migrate deploy`) have been run, and no database tables have been created yet, in accordance with pre-migration governance.

---

## 1. Prisma Version & Client Generation Strategy Audit

### 1.1 Environment & Dependency Inventory
- **Prisma CLI:** `7.10.0`
- **Prisma Client (`@prisma/client`):** `7.10.0`
- **Database Driver Adapter:** `@prisma/adapter-mariadb` `7.10.0`
- **Node Engine:** `>=22.12.0` (Project runs Node.js 22+ with native ESM `"type": "module"`)
- **Configuration File:** `backend/prisma.config.ts` utilizing Prisma 7's `defineConfig` from `prisma/config`.

### 1.2 Generator Configuration
In `backend/prisma/schema.prisma`:
```prisma
generator client {
  provider               = "prisma-client"
  output                 = "../src/generated/prisma"
  moduleFormat           = "esm"
  importFileExtension    = "js"
  generatedFileExtension = "ts"
  runtime                = "nodejs"
}

datasource db {
  provider = "mysql"
}
```

### 1.3 Client Generation & Import Architecture
| Factor | Traditional Approach (`< v7` or standard output) | ORÈ CARE Modern ESM Approach |
|---|---|---|
| **Generator Provider** | `prisma-client-js` | `prisma-client` (Prisma 7 modern ESM generator) |
| **Output Path** | `node_modules/@prisma/client` | `backend/src/generated/prisma/` |
| **Direct Library Import** | `import { PrismaClient } from "@prisma/client";` | `import { PrismaClient } from "@/generated/prisma/client.js";` |
| **Backend Integration Pattern** | Scattered instantiation across services | **Centralized singleton via `backend/src/database/prisma.ts`** |
| **Runtime Driver Adapter** | Standard Rust engine socket | Injected `@prisma/adapter-mariadb` with connection pooling |
| **Build Stability** | Fragile against `node_modules` cache wipes | High stability; generated artifacts are directly within the TypeScript project tree |

#### Architectural Import Recommendation:
In this architecture, application modules and test files should **never** import directly from `@prisma/client` or directly from `src/generated/prisma/client.js`. Instead, all database operations must import the configured singleton and types from:
```typescript
import { prisma, type PrismaClient } from '@/database/prisma.js';
```
This guarantees that connection pooling parameters, fail-fast timeouts (`connectTimeout: 5000`, `acquireTimeout: 5000`, `connectionLimit: 10`), and environment logging policies are uniformly applied.

---

## 2. Database Engine & Schema Compatibility Audit

### 2.1 MySQL Sizing & Datatype Compatibility
1. **Primary Keys:**
   - Standardized to UUIDv7/UUID strings using `@id @default(uuid()) @db.Char(36)`.
   - Fixed-length `CHAR(36)` eliminates variable-length byte header overhead in MySQL InnoDB clustered indexes.
2. **Monetary & Financial Fields:**
   - 100% of price, discount, tax, subtotal, and fee columns utilize `@db.Decimal(12, 2)`.
   - Protects against floating-point precision loss inherent in IEEE 754 float/double types.
3. **Temporal Accuracy:**
   - Operational schedules (`BranchOpeningHour.openTime`, `BranchOpeningHour.closeTime`) utilize native MySQL `@db.Time(0)`.
   - Audit timestamps (`createdAt`, `updatedAt`, `deletedAt`, `lastLoginAt`) use `DateTime` (MySQL `DATETIME(3)`).
4. **Textual Bounds & utf8mb4 Index Limits:**
   - `email`: `@db.VarChar(191)` (prevents MySQL 767-byte prefix limit errors on utf8mb4 4-byte characters).
   - `phoneE164`: `@db.VarChar(20)` with unique index.
   - Long-form markdown/INCI text (`Product.ingredients`, `RoutineStep.instructions`, `AdminAuditLog.userAgent`): `@db.Text` or `@db.VarChar(500)`.
   - Flexible payloads: `Json` used only where specified in the ERD (`AdminAuditLog.changes`, `AiAnalysisSession.rawOutput`, `Notification.data`).

### 2.2 Fulltext Search Verification
- Model `Product` configures MySQL native fulltext indexing:
```prisma
@@fulltext([name, keyIngredient, shortDescription], map: "ft_products_search")
```
- Fully compatible with MySQL 8.0 InnoDB fulltext search parser (`MATCH(...) AGAINST(...)`).

---

## 3. Entity & Relationship Verification Matrix

### 3.1 Entity Completeness (53 / 53 Entities)
All 53 models from `docs/database/erd-final.md` are present:

1. **Identity & Access (5):** `User`, `UserProfile`, `OtpVerification`, `RefreshToken`, `AdminAuditLog`
2. **Geography & Locations (4):** `City`, `Area`, `Address`, `Branch`
3. **Branch Operations (1):** `BranchOpeningHour`
4. **Taxonomy & Attributes (7):** `Category`, `Brand`, `Tag`, `SkinType`, `SkinConcern`, `BeautyGoal`, `AppSetting`
5. **Catalog & Variants (3):** `Product`, `ProductVariant`, `ProductImage`
6. **Product Junctions (5):** `ProductCategory`, `ProductTag`, `ProductSkinType`, `ProductSkinConcern`, `ProductBeautyGoal`
7. **Skin Diagnostics & AI (7):** `SkinQuestionnaireResponse`, `QuestionnaireResponseConcern`, `QuestionnaireResponseGoal`, `SkinProfile`, `AiAnalysisSession`, `AiAnalysisMetric`, `AiRecommendation`
8. **Personalized Routines (2):** `Routine`, `RoutineStep`
9. **Inventory & Movements (2):** `Inventory`, `InventoryMovement`
10. **Marketing, Deals & Coupons (4):** `Deal`, `DealProduct`, `Coupon`, `CouponRedemption`
11. **Storefront & Content (1):** `Banner`
12. **Cart & Wishlist (3):** `Cart`, `CartItem`, `WishlistItem`
13. **Order Lifecycle & Delivery (6):** `Order`, `OrderItem`, `OrderStatusHistory`, `OrderDelivery`, `OrderPickup`, `Payment`
14. **Engagement & Reviews (3):** `ProductReview`, `OrderReview`, `Notification`

### 3.2 Key Relationship Rules Audit
- **Explicit Junction Models:**
  All 7 many-to-many relationships maintain explicit Prisma models with composite primary keys (`@@id([...])`):
  - `ProductCategory` (`productId`, `categoryId`)
  - `ProductTag` (`productId`, `tagId`)
  - `ProductSkinType` (`productId`, `skinTypeId`)
  - `ProductSkinConcern` (`productId`, `skinConcernId`)
  - `ProductBeautyGoal` (`productId`, `beautyGoalId`)
  - `QuestionnaireResponseConcern` (`responseId`, `skinConcernId`)
  - `QuestionnaireResponseGoal` (`responseId`, `beautyGoalId`)
- **Product Variants vs. Inventory:**
  - `Product` has 1:N `ProductVariant`.
  - `Inventory` references `ProductVariant.id` (`variantId` as 1:1 primary key).
  - `InventoryMovement` references `variantId` (`ProductVariant.id`).
  - Neither links directly to `Product.id`.
- **Cart Items:**
  - `CartItem` links directly to `ProductVariant.id` (`variantId`).
  - Composite unique: `@@unique([cartId, variantId])`.
- **Order Items:**
  - Nullable dual relations: `productId` (`SET NULL`) and `variantId` (`SET NULL`).
  - Immutable snapshots: `productName`, `brandName`, `sku`, `sizeLabel`, `unitPrice`, `quantity`, `lineTotal`.
- **Wishlist:**
  - Anchored to `Product.id` (`productId`), allowing customers to choose their preferred size variant upon transfer to cart.

### 3.3 Cascade Policies Audit
| Category | Models | Policy | Rationale |
|---|---|---|---|
| **Strict Cascade** | `UserProfile`, `OtpVerification`, `RefreshToken`, `OrderDelivery`, `OrderPickup`, `ProductImage`, `RoutineStep`, `CartItem`, `DealProduct`, all 7 junction models | `onDelete: Cascade` | Dependent child entities that cannot semantically exist without their parent. |
| **Strict Restrict** | `User -> Order`, `Product -> OrderItem`, `Brand -> Product`, `City -> Area`, `SkinType -> ProductSkinType`, `Coupon -> CouponRedemption` | `onDelete: Restrict` | Financial records and foundational taxonomy must not be deleted if referencing child records exist. |
| **Audit Preserving** | `AdminAuditLog.userId`, `InventoryMovement.orderId`, `OrderItem.productId`/`variantId`, `Coupon.createdById` | `onDelete: SetNull` | Historical audit logs and past order receipts must remain intact even if user or catalog accounts are purged. |

---

## 4. Verification Commands & Test Results

### 4.1 Schema Formatting
```bash
$ npx prisma format
Loaded Prisma config from prisma.config.ts.
Prisma schema loaded from prisma\schema.prisma.
Formatted prisma\schema.prisma in 61ms.
```
**Status:** PASS

### 4.2 Schema Validation
```bash
$ npx prisma validate
Loaded Prisma config from prisma.config.ts.
Prisma schema loaded from prisma\schema.prisma.
The schema at prisma\schema.prisma is valid
```
**Status:** PASS

### 4.3 Client Code Generation
```bash
$ npx prisma generate
Loaded Prisma config from prisma.config.ts.
Prisma schema loaded from prisma\schema.prisma.
✔ Generated Prisma Client (7.10.0) to .\src\generated\prisma in 425ms
```
**Status:** PASS (All 53 TypeScript model definitions generated in `backend/src/generated/prisma/models/`)

### 4.4 Static Type Check
```bash
$ npm run typecheck
> @ore-care/backend@0.1.0 typecheck
> tsc --noEmit -p tsconfig.json
```
**Status:** PASS (0 TypeScript errors)

### 4.5 Backend Unit & Integration Tests
```bash
$ npm run test
> @ore-care/backend@0.1.0 test
> vitest run

Test Files  2 passed (2)
     Tests  12 passed (12)
  Duration  5.87s
```
**Status:** PASS (100% passing)

---

## 5. ERD Conflicts / Deviations
**No conflicts found.**  
Every table name, column name, relation direction, constraint, and index in `backend/prisma/schema.prisma` strictly mirrors `docs/database/erd-final.md`.

---

## 6. Pre-Migration Recommendations & Readiness Checklist

Before executing `npx prisma migrate dev --name init`:

1. [x] **Database Engine:** MySQL 8.0+ server is running on `localhost:3306`.
2. [x] **Database Name:** Target database `ore_care_v2` is configured in `backend/.env`.
3. [x] **Schema Validation:** Zero errors reported by Prisma CLI.
4. [x] **Type Generation:** Client successfully generated and validated against TypeScript.
5. [ ] **Pending Approval:** Awaiting explicit authorization to run the initial migration.
6. [ ] **Post-Migration Task:** Implement `backend/prisma/seed.ts` to populate:
   - System settings (`app_settings`)
   - Skin types catalog (`skin_types`)
   - Skin concerns catalog (`skin_concerns`)
   - Beauty goals catalog (`beauty_goals`)
   - Egyptian geography (`cities`, `areas`)
   - Initial administrative user (`users`, `user_profiles`)
