# ORÈ CARE — UUID v7 Architecture & Identifier Strategy

**Document Version:** 1.0.0  
**Status:** Approved & Implemented  
**Date:** 2026-09-28  
**Scope:** Database Primary Keys, Foreign Keys, Application ID Generation  
**Target Database:** MySQL 8.0+ (InnoDB, `utf8mb4_unicode_ci`)  
**ORM:** Prisma 7.10.0  
**Utility:** [`backend/src/common/utils/uuid.ts`](../../backend/src/common/utils/uuid.ts)  

---

## 1. Why UUID v7 is Used

### 1.1 The Pitfalls of Traditional UUID v4 in B-Tree Databases
Traditional UUID v4 identifiers are generated from 122 pseudo-random bits. When inserted into MySQL InnoDB clustered indexes (where table rows are physically ordered on disk by the primary key `PRIMARY KEY (id)`):
- **Random Disk Insertion (Page Fragmentation):** Each new insert lands at an arbitrary location in the B-Tree index, leading to frequent leaf page splits, buffer pool churn, and index fragmentation.
- **Degraded Insert Throughput:** As tables scale (e.g. order logs, cart items, inventory movements), random B-Tree insertions require random I/O reads from disk to load index pages into memory.
- **Poor Spatial Locality:** Unrelated records created hours or days apart share physical pages, diminishing cache hit rates for time-correlated queries (e.g. "orders from the last 24 hours").

### 1.2 The RFC 9562 UUID v7 Solution
RFC 9562 standardizes UUID v7 as a time-ordered, globally unique identifier:
- **Timestamp Ordering (48-bit Unix epoch millisecond):** The first 48 bits encode the current Unix epoch in milliseconds (`01a0e724-9c43-...`).
- **Sequential B-Tree Append:** Newly inserted records always append near the right-hand edge of the B-Tree index, effectively behaving like an auto-incrementing integer without lock contention.
- **Distributed & Client-Side Generation:** IDs can be generated anywhere across stateless API servers, background workers, or offline queues without coordination or round-trips to the database.
- **Natural Temporal Sorting:** Records sorted lexicographically by `id` (`ORDER BY id ASC / DESC`) automatically sort in chronological order.

---

## 2. Why Prisma `@default(uuid())` Was Removed

### 2.1 Technical Rationale
1. **Prisma Generates UUID v4:**  
   Prisma's `@default(uuid())` directive generates standard UUID v4 strings. It does not provide built-in UUID v7 generation for MySQL.
2. **MySQL Has No Native UUID v7 Generator:**  
   Unlike PostgreSQL with extensions or PostgreSQL 17, MySQL 8.0 native functions (`UUID()`) generate UUID v1 (timestamp based on MAC address, not lexicographically sortable) or require complex expression defaults.
3. **Explicit Domain Control:**  
   By removing `@default(uuid())` from application models in `backend/prisma/schema.prisma`, Prisma marks the `id` field as required in TypeScript inputs (`ModelCreateInput`). This prevents accidental UUID v4 creation and guarantees that every new entity is assigned an RFC 9562 UUID v7 by the application layer.

---

## 3. Database Column & Storage Representation

- **MySQL Column Type:** `CHAR(36)`  
  All 37 single-column UUID primary keys and their corresponding foreign keys are stored as standard 36-character hyphenated UUID strings (e.g., `01a0e724-9c43-75d6-9df3-b852eed3aaf7`).
- **Zero Schema Structure Changes:**
  - Foreign key constraints, unique constraints, and composite indexes remain identical to `docs/database/erd-final.md`.
  - Composite primary keys (e.g., junction tables like `ProductCategory(productId, categoryId)`) remain unchanged.
  - Natural keys (`AppSetting(key)`) and 1:1 shared keys (`UserProfile(userId)`, `Inventory(variantId)`) remain unchanged.

---

## 4. How Repositories & Services Must Generate IDs

### 4.1 Centralized Utility
The backend provides a standardized, tested utility in [`backend/src/common/utils/uuid.ts`](../../backend/src/common/utils/uuid.ts):

```typescript
import { generateUuidV7, isValidUuid, isUuidV7 } from '@/common/utils/uuid.js';

const id = generateUuidV7();
// Returns e.g. "01a0e724-9c43-75d6-9df3-b852eed3aaf7"
```

### 4.2 Pattern for Repository Entity Creation
When creating entities through Prisma, assign `id: generateUuidV7()` explicitly:

```typescript
import { prisma } from '@/database/prisma.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';

export async function createProduct(input: CreateProductInput) {
  return prisma.product.create({
    data: {
      id: generateUuidV7(),
      name: input.name,
      slug: input.slug,
      brandId: input.brandId,
      shortDescription: input.shortDescription,
      ingredients: input.ingredients,
      // ...
    },
  });
}
```

For nested child creations (such as creating product variants or images during product onboarding):
```typescript
await prisma.product.create({
  data: {
    id: generateUuidV7(),
    name: 'Hydrating Face Cream',
    // ...
    variants: {
      create: [
        {
          id: generateUuidV7(),
          sku: 'HFC-50ML',
          sizeValue: 50,
          sizeUnit: 'ML',
          price: 249.00,
        },
      ],
    },
  },
});
```

---

## 5. Migration & Operational Impact

1. **Zero Database DDL Drift:**  
   In MySQL, the DDL definition of `id CHAR(36) NOT NULL PRIMARY KEY` is identical whether Prisma defines `@default(uuid())` or not, because Prisma's `uuid()` default for MySQL was evaluated in the client runtime rather than generating a database-level `DEFAULT` clause.
2. **Safe Migration Execution:**  
   Running `npx prisma migrate dev --name init` produces clean `CREATE TABLE` statements with `id CHAR(36) NOT NULL PRIMARY KEY` without proprietary database functions.
3. **Type Safety Enforcement:**  
   TypeScript compilation will immediately flag any service or factory function that attempts to persist an entity without providing an `id`, ensuring 100% adherence across the entire backend codebase.
