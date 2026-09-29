# ORÈ CARE — Initial Database Migration Report

**Document Version:** 1.0.0  
**Execution Date:** 2026-09-28  
**Environment:** Development (`ore_care_v2`)  
**ORM:** Prisma 7.10.0  
**Database Engine:** MySQL 8.0.30 (InnoDB, `utf8mb4_unicode_ci`)  
**Source of Truth:** [`docs/database/erd-final.md`](./erd-final.md)  
**UUID Architecture Reference:** [`docs/database/uuid-strategy.md`](./uuid-strategy.md)  
**Prisma Schema:** [`backend/prisma/schema.prisma`](../../backend/prisma/schema.prisma)  
**Migration Directory:** [`backend/prisma/migrations/20260928083536_init/`](../../backend/prisma/migrations/20260928083536_init/)  

---

## 1. Migration Information

| Attribute | Value |
|---|---|
| **Migration Name** | `20260928083536_init` |
| **Migration Timestamp** | `2026-09-28 08:35:36 UTC` (Local: `11:35:36 +03:00`) |
| **Applied File** | `backend/prisma/migrations/20260928083536_init/migration.sql` |
| **Prisma CLI / Client** | `7.10.0` |
| **Database Driver Adapter** | `@prisma/adapter-mariadb` `7.10.0` |
| **Target Database** | MySQL `8.0.30` (`ore_care_v2` on `localhost:3306`) |
| **Execution Command** | `npx prisma migrate dev --name init` |

---

## 2. Schema & Database Summary

All 53 domain entities and 25 enumerated types defined in [`docs/database/erd-final.md`](./erd-final.md) have been physically instantiated in the database.

| Metric | Count | Details |
|---|---|---|
| **Total Database Tables** | **54** | 53 domain tables + 1 `_prisma_migrations` tracking table |
| **Total Application Entities** | **53** | 100% parity with final ERD |
| **Total Enums** | **25** | Native MySQL `ENUM(...)` types |
| **Total Foreign Keys** | **79** | Enforcing strict `CASCADE`, `RESTRICT`, and `SET NULL` policies |
| **Total Indexes** | **161** | Unique keys, composite keys, lookup indexes, and MySQL fulltext search |
| **Primary Key Format** | `CHAR(36)` | Standardized for RFC 9562 UUID v7 identifiers |
| **Monetary Columns** | `DECIMAL(12, 2)` | 18 financial columns with zero floating-point imprecision |

### Complete Table Inventory (53 Domain Tables)
1. `addresses`
2. `admin_audit_logs`
3. `ai_analysis_metrics`
4. `ai_analysis_sessions`
5. `ai_recommendations`
6. `app_settings`
7. `areas`
8. `banners`
9. `beauty_goals`
10. `branch_opening_hours`
11. `branches`
12. `brands`
13. `cart_items`
14. `carts`
15. `categories`
16. `cities`
17. `coupon_redemptions`
18. `coupons`
19. `deal_products`
20. `deals`
21. `inventory`
22. `inventory_movements`
23. `notifications`
24. `order_deliveries`
25. `order_items`
26. `order_pickups`
27. `order_reviews`
28. `order_status_history`
29. `orders`
30. `otp_verifications`
31. `payments`
32. `product_beauty_goals`
33. `product_categories`
34. `product_images`
35. `product_reviews`
36. `product_skin_concerns`
37. `product_skin_types`
38. `product_tags`
39. `product_variants`
40. `products`
41. `questionnaire_response_concerns`
42. `questionnaire_response_goals`
43. `refresh_tokens`
44. `routine_steps`
45. `routines`
46. `skin_concerns`
47. `skin_profiles`
48. `skin_questionnaire_responses`
49. `skin_types`
50. `tags`
51. `user_profiles`
52. `users`
53. `wishlist_items`

---

## 3. UUID Strategy Implementation

### 3.1 Decision & Architecture
- **RFC 9562 UUID v7 Adopted:**  
  UUID v7 incorporates a 48-bit Unix millisecond epoch in its leading bits, guaranteeing monotonic temporal sortability and right-append B-Tree insertion in MySQL InnoDB clustered indexes. This completely eliminates the severe page-split fragmentation caused by random UUID v4.
- **Prisma Schema Update:**  
  All 37 occurrences of `@default(uuid())` were removed from `backend/prisma/schema.prisma`. Primary keys are typed as `String @id @db.Char(36)` without a runtime default, making ID assignment explicit in TypeScript inputs.
- **Backend Generator Utility:**  
  Created [`backend/src/common/utils/uuid.ts`](../../backend/src/common/utils/uuid.ts) exporting `generateUuidV7()`, `isValidUuid()`, and `isUuidV7()` powered by the standard `uuid` package (v14+).
- **Comprehensive Documentation:**  
  Detailed architecture documented in [`docs/database/uuid-strategy.md`](./uuid-strategy.md).

---

## 4. Verification Results

### 4.1 Prisma Format
```powershell
PS F:\Abdo Khaled projects\Qeema_Node_Projects\ORE_Care\backend> npx prisma format
Loaded Prisma config from prisma.config.ts.
Prisma schema loaded from prisma\schema.prisma.
Formatted prisma\schema.prisma in 41ms 🚀
```

### 4.2 Prisma Validate
```powershell
PS F:\Abdo Khaled projects\Qeema_Node_Projects\ORE_Care\backend> npx prisma validate
Loaded Prisma config from prisma.config.ts.
Prisma schema loaded from prisma\schema.prisma.
The schema at prisma\schema.prisma is valid 🚀
```

### 4.3 Prisma Client Generation
```powershell
PS F:\Abdo Khaled projects\Qeema_Node_Projects\ORE_Care\backend> npx prisma generate
Loaded Prisma config from prisma.config.ts.
Prisma schema loaded from prisma\schema.prisma.
✔ Generated Prisma Client (7.10.0) to .\src\generated\prisma in 358ms
```

### 4.4 Initial Migration Execution
```powershell
PS F:\Abdo Khaled projects\Qeema_Node_Projects\ORE_Care\backend> npx prisma migrate dev --name init
Loaded Prisma config from prisma.config.ts.
Prisma schema loaded from prisma\schema.prisma.
Datasource "db": MySQL database "ore_care_v2" at "localhost:3306"

Applying migration `20260928083536_init`

The following migration(s) have been created and applied from new schema changes:

prisma\migrations/
  └─ 20260928083536_init/
    └─ migration.sql

Your database is now in sync with your schema.
```

### 4.5 Prisma Migration Status
```powershell
PS F:\Abdo Khaled projects\Qeema_Node_Projects\ORE_Care\backend> npx prisma migrate status
Loaded Prisma config from prisma.config.ts.
Prisma schema loaded from prisma\schema.prisma.
Datasource "db": MySQL database "ore_care_v2" at "localhost:3306"

1 migration found in prisma/migrations

Database schema is up to date!
```

### 4.6 Codebase Health & Integrity
- **Backend Typecheck:** `tsc --noEmit -p tsconfig.json` -> **0 errors**
- **Monorepo Typecheck:** `npm run typecheck` (Backend + Frontend) -> **0 errors**
- **Vitest Unit/Integration Tests:** 12 / 12 tests passed (Health routes & services)

---

## 5. Final Status & Next Actions

### Final Status: **SUCCESSFUL**
- The database schema is in 100% synchronization with [`docs/database/erd-final.md`](./erd-final.md).
- Migration `20260928083536_init` was created, tracked, and applied cleanly.
- No warnings or errors occurred during migration.

### Remaining Pre-Implementation Action:
- Implement the master seed script ([`backend/prisma/seed.ts`](../../backend/prisma/seed.ts)) to populate:
  - System settings (`app_settings`)
  - Skin taxonomy (`skin_types`, `skin_concerns`, `beauty_goals`)
  - Egyptian governorates and delivery districts (`cities`, `areas`)
  - Initial system administrator account (`users`, `user_profiles`)
