# INBUCO Phase 1 — design decisions (shared brief)

Source of truth: `backend/prisma/schema.prisma` (already migrated: migration `20261129120000_inbuco_catalog_realignment`).
`ProductVariant` is **gone**. Everything that used `variantId`/`variant` now uses `productId`/`product`.

## Data model (summary)
- `Product`: `erpExternalId` (unique, required), `sku?`, `barcode?`, `brandId?` (nullable), `name` (display = nameEn ?? nameAr),
  `nameAr?`, `nameEn?`, `description` (display), `descriptionAr?`, `descriptionEn?`, `erpPrice` (raw INBUCO price),
  `regularPrice`, `salePrice?`, `compareAtPrice?`, `currency`, `pricesIncludeVat`, `vatRate?`, `sizeValue?`, `sizeUnit?`,
  `status` (ACTIVE = ERP active, ARCHIVED = ERP inactive/deleted; DRAFT no longer produced), local enrichment fields
  (howToUse, ingredients, keyIngredient, tags, skin types/concerns/goals, isFeatured, ratings) that sync never overwrites.
  Local discount fields (discountType/Value/dates) and `variant-pricing.ts` are **deleted**: prices come only from ERP.
- Price rule (single helper, `backend/src/common/utils/product-pricing.ts`):
  `price = salePrice ?? regularPrice`; `compareAtPrice = product.compareAtPrice ?? (salePrice != null ? regularPrice : null)`;
  `onSale = salePrice != null && salePrice < regularPrice`. Amounts are numbers in API responses.
- `Inventory` (PK `productId`): `erpAvailable` (SET by sync only, = sum of branch rows), `reservedQuantity` (local, sync never touches),
  `lowStockThreshold`. **Sellable = max(0, erpAvailable − reservedQuantity)**. `ProductBranchStock(productId, branchId, erpAvailable)`.
  `InventoryMovement(productId, type, quantityDelta, quantityAfter(sellable after), orderId...)` is an audit log of LOCAL reservation
  changes: `SALE` reserves (reservedQuantity += q, fails with 409 when q > sellable), `ORDER_CANCELLED` releases (reservedQuantity −= q, floor 0).
  `RESTOCK`/`ADJUSTMENT`/`RETURN` manual stock changes are **removed** (ERP owns stock). Keep enum values (DB enum), but no API creates them.
  Reservation release on ERP confirmation is Phase 2 (webhooks); until then reservations are released only on cancel.
- `Brand`: derived from ERP product `brand` text via `normalizedName`; no manual create/update/delete API. Read-only admin list/detail.
- `Category`: ERP owned (`erpExternalId`, `nameAr`, `nameEn`, hierarchy via `parentId`). No manual create/update/delete API; read-only admin.
- `Branch`: ERP owned (`erpExternalId`, `code`, `nameAr/nameEn`, `isDefault`, `address`...). `OrderPickup.branchId` → ERP branch.
- `OrderItem`: `variantId` column removed; snapshots (productName, brandName, sku, sizeLabel, unitPrice...) unchanged. `brandName` stays NOT NULL
  → write `''` (empty string) when the product has no brand.
- `Cart`/`CartItem`: `CartItem.productId`, unique (cartId, productId).

## Purchasable rule
A product is purchasable iff `deletedAt == null && status == ACTIVE && sellable > 0`. Catalog/search/listing endpoints only return
`status = ACTIVE && deletedAt = null` products (inactive are never listed). Product detail of an inactive product = 404 (as today for archived).

## API contract changes (backend agents must update docs/api/*.md + Postman json for what they touch)
- Cart: request `{ productId, quantity }` (was variantId); `CartItemResponse.productId` (was variantId); drop `VARIANT_UNAVAILABLE` reason.
  Keep `sku`, `sizeValue`, `sizeUnit` fields (product-level, nullable now: `sku: string | null`).
- Wishlist/recommendations/orders: any `variantId` → `productId`; any `variants[]` array removed; product-level `sku`, `price`,
  `regularPrice`, `salePrice`, `compareAtPrice`, `currency`, `inStock`, `availableQuantity`.
- Catalog product list/detail: no `variants`, no `defaultVariant`/`selectedVariant`. Product has `sku`, `barcode`, `price`, `regularPrice`,
  `salePrice`, `compareAtPrice`, `onSale`, `currency`, `inStock`, `availableQuantity`, `nameAr`, `nameEn`, `descriptionAr`, `descriptionEn`.
- Public inventory: `GET /inventory/products/:productId` → `{ productId, quantityOnHand(=sellable), lowStockThreshold, inStock }`.
- Admin inventory: product-based rows `{ productId, name, sku, erpAvailable, reservedQuantity, sellable, lowStockThreshold, status, branches:[{branchId,name,erpAvailable}] }`;
  stock-adjust endpoint removed; movement history (reservations) kept.
- Admin products/brands/categories: read-only + local enrichment edit for products (howToUse, ingredients, keyIngredient, tags, skin types/concerns/goals, isFeatured).
  No create/delete, no ERP-field edit (name, sku, barcode, price, brand, category, images, status).
- New admin ERP sync API (owned by the ERP-integration workstream, not the catalog agent): `GET /admin/erp/status`, `POST /admin/erp/sync/full`,
  `POST /admin/erp/sync/incremental`, `POST /admin/erp/sync/stock`, `GET /admin/erp/runs` (ERP branches are listed by `GET /admin/branches`).

## Rules
- Do not break tests you do not own; each workstream updates the tests of the modules it touches (vitest, mocked Prisma, no DB).
- Never reintroduce a variant concept under another name. Never invent ERP fields.
- Typecheck: `npm run typecheck -w @ore-care/backend`. Only fix errors in your own files; other workstreams are editing concurrently.

## Catalog & admin API contract (as implemented)

All responses use the usual envelope `{ success, message, data }`. Money and decimals are JSON numbers; dates are ISO strings. `T | null` keys are always present.
Customer catalog base: `/api/catalog`. Admin base: `/api/admin` (both also mounted under `/api/v1`).

### Customer catalog

**Product list item** — `GET /api/catalog/products` → `data: { items: ProductListItem[], pagination: { page, limit, total, totalPages } }`
Query: `page`, `limit` (max 100), `search` (matches name, nameAr, nameEn, sku, barcode, shortDescription, description, keyIngredient), `category` (slug; a parent category also lists its direct children's products), `brand` (slug), `sort` = `newest | price_asc | price_desc | popularity` (price sorts use `regularPrice`). Only `ACTIVE` and not-deleted products are listed.
```ts
interface ProductListItem {
  id: string; name: string; nameAr: string | null; nameEn: string | null; slug: string;
  sku: string | null; barcode: string | null; shortDescription: string | null;
  price: number; regularPrice: number; salePrice: number | null; compareAtPrice: number | null; onSale: boolean; currency: string; // 'SAR'
  sizeValue: number | null; sizeUnit: 'ML' | 'G' | 'OZ' | 'PCS' | null;
  inStock: boolean;            // sellable > 0, sellable = max(0, erpAvailable - reservedQuantity)
  availableQuantity: number;   // min(sellable, 99)
  ratingAvg: number; ratingCount: number; isFeatured: boolean;
  brand: { id: string; name: string; slug: string } | null;   // null when INBUCO sent no brand
  categories: Array<{ id: string; name: string; nameAr: string | null; nameEn: string | null; slug: string }>;
  primaryImage: string | null;
}
```
(No `variants`, no `hasMultipleVariants`.)

**Product detail** — `GET /api/catalog/products/:slug` (404 for inactive, deleted or unknown)
```ts
interface ProductDetail {
  id: string; name: string; nameAr: string | null; nameEn: string | null; slug: string;
  sku: string | null; barcode: string | null; shortDescription: string | null;
  description: string | null; descriptionAr: string | null; descriptionEn: string | null;
  howToUse: string | null; ingredients: string | null; keyIngredient: string | null;
  status: 'ACTIVE'; isFeatured: boolean; ratingAvg: number; ratingCount: number; purchaseCount: number;
  price: number; regularPrice: number; salePrice: number | null; compareAtPrice: number | null; onSale: boolean; currency: string;
  sizeValue: number | null; sizeUnit: 'ML' | 'G' | 'OZ' | 'PCS' | null;
  inStock: boolean; stockStatus: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK'; availableQuantity: number; // LOW_STOCK: 0 < sellable <= lowStockThreshold
  brand: { id: string; name: string; slug: string; logoUrl: string | null } | null;
  categories: Array<{ id: string; name: string; nameAr: string | null; nameEn: string | null; slug: string }>;
  images: Array<{ id: string; url: string; altText: string | null; isPrimary: boolean; sortOrder: number }>;
  skinTypes: Array<{ id: string; code: string; name: string }>;
  skinConcerns: Array<{ id: string; code: string; name: string }>;
  beautyGoals: Array<{ id: string; code: string; name: string }>;
  createdAt: string;
}
```

**Category tree** — `GET /api/catalog/categories` → `data: CategoryTreeNode[]` (active ERP categories only; root nodes with nested `children`, recursive; `productCount` counts the visible products of that exact category, not its descendants)
```ts
interface CategoryTreeNode {
  id: string; name: string; nameAr: string | null; nameEn: string | null; slug: string;
  description: string | null; imageUrl: string | null; productCount: number;
  parentId: string | null; sortOrder: number; children: CategoryTreeNode[];
}
```
`GET /api/catalog/categories/:slug` → `{ id, name, nameAr, nameEn, slug, description, imageUrl, productCount, parentId, sortOrder, isActive, parent: CategorySummary | null, children: CategorySummary[] }` where `CategorySummary = { id, name, nameAr, nameEn, slug, description, imageUrl }` (`parent` also carries `productCount`).

**Brands list** — `GET /api/catalog/brands` → `data: Array<{ id: string; name: string; slug: string; logoUrl: string | null; bannerUrl: string | null; tagline: string | null; description: string | null; productCount: number }>` (`productCount` = ACTIVE, not-deleted products). `GET /api/catalog/brands/:slug` adds `sortOrder: number, isActive: boolean`.

### Admin (ERP data is read-only; permission keys unchanged)

**Admin product list** — `GET /api/admin/products?page&limit&search&status(ACTIVE|ARCHIVED)&brandId&categoryId&includeDeleted` (`PRODUCTS_VIEW`) → `data: { items: AdminProductSummary[], pagination }`
```ts
interface AdminProductSummary {
  id: string; erpExternalId: string; name: string; nameAr: string | null; nameEn: string | null; slug: string;
  sku: string | null; barcode: string | null;
  status: 'ACTIVE' | 'ARCHIVED' | 'DRAFT';            // ERP owned (DRAFT is no longer produced)
  isFeatured: boolean;
  brand: { id: string; name: string } | null;
  primaryImage: string | null;
  categories: Array<{ id: string; name: string }>;
  price: number; regularPrice: number; salePrice: number | null; compareAtPrice: number | null; onSale: boolean; currency: string;
  availability: { erpAvailable: number; reservedQuantity: number; sellable: number; lowStockThreshold: number; stockStatus: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' };
  erpUpdatedAt: string | null; erpSyncedAt: string | null;
  ratingAvg: number; ratingCount: number; publishedAt: string | null; createdAt: string; updatedAt: string; deletedAt: string | null;
}
```
**Admin product detail** — `GET /api/admin/products/:id` = `AdminProductSummary` plus:
```ts
{ shortDescription: string | null; description: string | null; descriptionAr: string | null; descriptionEn: string | null;
  erpPrice: number | null; pricesIncludeVat: boolean; vatRate: number | null;
  sizeValue: number | null; sizeUnit: 'ML' | 'G' | 'OZ' | 'PCS' | null;
  howToUse: string | null; ingredients: string | null; keyIngredient: string | null;          // local enrichment (editable)
  tags: Array<{ id: string; name: string; slug: string }>;
  categories: Array<{ id: string; name: string; slug: string }>;                                // replaces the summary shape (adds slug)
  skinTypes: Array<{ id: string; code: string; name: string }>;
  skinConcerns: Array<{ id: string; code: string; name: string }>;
  beautyGoals: Array<{ id: string; code: string; name: string }>;
  images: Array<{ id: string; url: string; altText: string | null; sortOrder: number; isPrimary: boolean }>;   // read-only
  branches: Array<{ branchId: string; name: string; erpAvailable: number }> }
```
**Enrichment edit** — `PATCH /api/admin/products/:id` (`PRODUCTS_UPDATE`); strict body (any other/ERP key => 422), at least one of:
`{ howToUse?: string | null, ingredients?: string | null, keyIngredient?: string | null, isFeatured?: boolean, tags?: string[] (names; replaces the set; max 30), skinTypeIds?: uuid[], skinConcernIds?: uuid[], beautyGoalIds?: uuid[] }` → returns the updated `AdminProductDetail`.
Removed: `POST /admin/products`, `DELETE /admin/products/:id`, status change, variants, images.

**Admin inventory list** — `GET /api/admin/inventory?page&limit&search(name|nameAr|nameEn|sku|barcode)&lowStock=true|false&stockStatus=low|out` (`INVENTORY_VIEW`) → `data: { items: AdminInventoryItem[], pagination }`
```ts
interface AdminInventoryItem {
  productId: string; name: string; sku: string | null; barcode: string | null; imageUrl: string | null;
  erpAvailable: number; reservedQuantity: number; sellable: number; lowStockThreshold: number;
  isLowStock: boolean; stockStatus: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
  status: 'ACTIVE' | 'ARCHIVED' | 'DRAFT';
  branches: Array<{ branchId: string; name: string; erpAvailable: number }>;
  erpSyncedAt: string | null;
}
```
**Admin inventory detail + movement history** — `GET /api/admin/inventory/:productId/movements?page&limit` (`INVENTORY_VIEW`) → `data: { product: AdminInventoryItem, items: AdminStockMovement[], pagination }`
`AdminStockMovement = { id: string; productId: string; type: 'SALE' | 'ORDER_CANCELLED' | 'RESTOCK' | 'ADJUSTMENT' | 'RETURN'; quantityDelta: number; quantityAfter: number; orderId: string | null; performedBy: string | null; note: string | null; createdAt: string; performer: { id: string; fullName: string } | null }` (only `SALE`/`ORDER_CANCELLED` are created now).
Removed: `PATCH /admin/inventory/:variantId/adjust`.

**Admin brands** — `GET /api/admin/brands?page&limit&search&isActive` (`BRANDS_VIEW`, `PRODUCTS_VIEW` or `PRODUCTS_UPDATE`), `GET /api/admin/brands/:id` (`BRANDS_VIEW`). Item: `{ id: string; name: string; slug: string; logoUrl: string | null; bannerUrl: string | null; tagline: string | null; description: string | null; sortOrder: number; isActive: boolean; productCount: number (non-deleted products); createdAt: string; updatedAt: string }`. Create/update/delete removed.

**Admin categories** — `GET /api/admin/categories?page&limit&search&parentId&isActive` (`CATEGORIES_VIEW`, `PRODUCTS_VIEW` or `PRODUCTS_UPDATE`), `GET /api/admin/categories/:id` (`CATEGORIES_VIEW`). Item:
`{ id: string; erpExternalId: string | null; erpCode: string | null; parentId: string | null; parent: { id: string; name: string } | null; name: string; nameAr: string | null; nameEn: string | null; slug: string; description: string | null; imageUrl: string | null; sortOrder: number; isActive: boolean; productCount: number; childCount: number; erpUpdatedAt: string | null; createdAt: string; updatedAt: string }`. Create/update/delete removed.

**Admin branches** — `GET /api/admin/branches` (any of `ORDERS_VIEW`, `INVENTORY_VIEW`) → `data: AdminBranch[]` (plain array, not paginated; all non-deleted branches, default first then by name; inactive ones included, filter on `isActive`)
```ts
interface AdminBranch {
  id: string; erpExternalId: string; code: string | null; name: string; nameAr: string | null; nameEn: string | null;
  isDefault: boolean; address: string | null; district: string | null; city: string | null; phone: string | null;
  latitude: number | null; longitude: number | null; isActive: boolean; erpSyncedAt: string | null;
}
```

**Dashboard** — `GET /api/admin/dashboard`: `totals.lowStockVariants` is renamed `totals.lowStockProducts: number`; `lowStock` lists ACTIVE, not-deleted products with `sellable <= lowStockThreshold` or no stock row (first 10, lowest stock first):
```ts
lowStock: Array<{ productId: string; productName: string; sku: string | null; erpAvailable: number; reservedQuantity: number; sellable: number; lowStockThreshold: number }>
```
**Abandoned carts** — `GET /api/admin/carts/abandoned/:id` items drop `variantId`; `sku` is `string | null`, `brand` is `{ id, name } | null`; a line is identified by `productId`.
