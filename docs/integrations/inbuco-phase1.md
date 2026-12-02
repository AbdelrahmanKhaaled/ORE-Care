# INBUCO ERP integration — Phase 1 (catalog, branches, stock)

INBUCO is the **only** authoritative source for products, names/descriptions, SKU/barcode, brands, categories, branches,
prices and per-branch stock. Phase 1 is read-only and manually triggered. Webhooks (incoming events and outgoing order
webhooks) and any polling schedule are **out of scope** here: they are Phase 2 (`inbuco-phase2.md`) and Phase 3 (`inbuco-phase3.md`).

## Architecture

```
backend/src/modules/erp/
  inbuco.types.ts     zod schemas of the INBUCO contract (per-record validation, unknown fields dropped)
  inbuco.client.ts    InbucoCatalogClient: single HTTP entry point (ProviderHttp: timeout, redirect:error, no secrets in logs),
                      bounded retries for transient failures (timeout/network/5xx/429), full pagination, first-page serverTime
  inbuco.mappers.ts   ERP -> database field mapping, brand normalisation, deterministic slugs
  inbuco.sync.ts      ErpSyncService: runFull / runIncremental / runStock (+ start* handles), status, history, checkpoint
  erp.module.ts       admin API (mounted at /admin/erp, permissions ERP_VIEW / ERP_SYNC)
  catalog-cleanup.ts  dummy-catalog cleanup logic (dry-run by default)
backend/scripts/erp-sync.ts, cleanup-dummy-catalog.ts   CLI entry points
```

The pre-existing `modules/integrations/inbuco.client.ts` still only carries the **order submission** (Phase 3) and is untouched.

### Synchronisation operations

| Operation | What it does |
|---|---|
| **Full** | Reads store, branches, categories, **all** product pages and **all** stock pages *before writing anything* (a failing page aborts with no writes). Then writes store → branches → categories (2 passes for the hierarchy) → products (atomic batches of 50) → stock. Only after every page succeeded are records missing from ERP **archived/deactivated** (never deleted). Stores the checkpoint. |
| **Incremental** | Requires a checkpoint. Reads `products?updatedSince=<checkpoint − 5 s>` (overlap is harmless: upserts are idempotent), plus branches, categories and the dedicated stock endpoint. Moves the checkpoint to the `serverTime` of the **first** page. A product payload older than the stored `erpUpdatedAt` is skipped (`stale`). |
| **Stock** | Branches + the stock endpoint only. Does not move the product checkpoint. |

Safety properties: single-flight (a RUNNING run blocks a new one; runs older than 30 min are treated as crashed and marked FAILED),
checkpoint advances only on success, every run is recorded in `erp_sync_runs` with counters/warnings/sanitised error, invalid
individual records are skipped and reported but still count as "seen" (they are never archived as "missing").

### Precedence rule for price and stock (no double counting)

* Products endpoint (full + incremental): owns catalog fields, brand, category, image, **`active`**; it also writes price/stock for
  new products or when the payload is not older than the stored `erpUpdatedAt`.
* Stock endpoint: owns **price**, **available** and **per-branch** quantities and always overwrites them. Values are always **SET**,
  never added, so reading the same quantity from both endpoints cannot double count. It may *deactivate* a product (`active:false`)
  but never reactivates one.
* `Inventory.reservedQuantity` is local state; synchronisation never reads or writes it, so a sync can never "restore" quantities
  reserved for active orders. **Sellable = max(0, erpAvailable − reservedQuantity)**.

### Endpoint mapping

| INBUCO | Stored in |
|---|---|
| `GET /storefront/store` | `erp_store` (id, name, currency, pricesIncludeVat) |
| `GET /storefront/branches` | `branches` (`erp_external_id`=id, code, nameAr/nameEn → name, isDefault, address→address_line, district, city, phone, lat/lng). Missing in a full sync → `is_active=0`. |
| `GET /storefront/categories` | `categories` (`erp_external_id`, `erp_code`, nameAr/nameEn, parentId → hierarchy, active → `is_active`, `erp_updated_at`). Unknown/self/cyclic parent → root (counted as `orphanParents`). |
| `GET /storefront/products` | `products` (`erp_external_id`=id, sku, barcode, nameAr/nameEn, descriptionAr/En, `erp_price`/`regular_price`=price, currency, pricesIncludeVat, vatRate, active → `status` ACTIVE/ARCHIVED, `erp_updated_at`), `brands` (derived from `brand` text), `product_categories` (from `categoryId`), `product_images` (`imageUrl` as primary, sort 0), `inventory` + `product_branch_stock` (available/branches) |
| `GET /storefront/products?updatedSince=` | same, incremental |
| `GET /storefront/stock` | `products.erp_price/regular_price`, `inventory.erp_available`, `product_branch_stock` |

Identity: ERP ids are the unique keys (`products.erp_external_id`, `categories.erp_external_id`, `branches.erp_external_id`);
brands by `normalized_name` (NFKC, trimmed, collapsed whitespace, lower-case). A duplicate ERP SKU keeps the first holder and stores
`NULL` for the later product (counted as `skuConflicts`). Slugs are generated once (`<ascii-name>-<hash(erpId)>`) so URLs stay stable.

### Pricing

INBUCO sends only `price`. It is stored raw in `erp_price` and mapped to `regular_price` (the unit price INBUCO sells at; its sample
order uses it as the line price, VAT included). **`sale_price` and `compare_at_price` exist but are never generated locally**; they stay
`NULL` until INBUCO documents fields for them (`mapOptionalPricing` in `inbuco.mappers.ts` is the single extension point).
The effective price is `salePrice ?? regularPrice` (`common/utils/product-pricing.ts`). The local variant discount fields were removed.

## Environment variables (backend only — never exposed to the customer app or dashboard)

| Variable | Purpose |
|---|---|
| `INBUCO_BASE_URL` | e.g. `https://app.inbuco.net/api/v1` (paths are `/storefront/...`) |
| `INBUCO_STORE_API_KEY` (or `INBUCO_API_KEY`) | sent as `x-api-key`; never logged or returned |
| `INBUCO_CONNECTION_ID`, `INBUCO_WEBHOOK_SECRET` | existing order-submission settings (unchanged, Phase 3) |

## Admin API (permissions `ERP_VIEW`, `ERP_SYNC`; SUPER_ADMIN bypass)

* `GET /admin/erp/status` — store, checkpoint, `isRunning`, last run / last success / last failure, counts.
* `GET /admin/erp/runs?limit=` — history with per-resource summary and warnings.
* `POST /admin/erp/sync/full | incremental | stock` — starts a background run, answers `202 { runId }`; `409` while another run is active.
  Grant `ERP_VIEW`/`ERP_SYNC` to ADMIN users in the dashboard's permission screen (run `npm run prisma:seed` to register the new permission codes).

## Runbook

1. Review the migration `20261129120000_inbuco_catalog_realignment` (its header lists every destructive statement). It is **not** applied automatically.
   Apply on a copy/dev database first: `npm run prisma:migrate -w @ore-care/backend` (dev) or `npx prisma migrate deploy` (after explicit approval for production).
2. `npm run prisma:seed -w @ore-care/backend` — reference data/permissions only (the dummy catalog seeds were removed).
3. Initial import: set the INBUCO env vars, then `npm run erp:sync -w @ore-care/backend -- full` (or the dashboard's *Run full sync*).
4. Remove the dummy catalog (legacy rows are already archived/deactivated by the migration, so they are invisible meanwhile):
   * Dry run (default, changes nothing): `npm run cleanup:dummy-catalog -w @ore-care/backend`
   * Execute: `npm run cleanup:dummy-catalog -w @ore-care/backend -- --execute --confirm-database=<database name>`
     (add `--orders=all` to also drop every test order, `--orders=none` to keep all orders; with `NODE_ENV=production` it additionally requires
     `--allow-production`, which must only be used with explicit approval). One transaction; ERP records, admins, permissions and settings are never selected.
5. Later: `... -- incremental` (changed products + stock) or `... -- stock`.

## Remaining INBUCO contract gaps / open questions

1. **Meaning of `price`** (regular vs sale price) is unconfirmed; mapped to `regularPrice`, raw value kept in `erpPrice`. No `salePrice`/`compareAtPrice` fields exist yet.
2. **Product `updatedSince` semantics** (inclusive/exclusive, whether stock-only changes bump `updatedAt`) are undocumented; a 5 s overlap + the stock endpoint refresh in every incremental run compensate.
3. **Stock endpoint has no `updatedSince`**: every stock refresh reads all pages.
4. **Categories** pagination is unclear (sample shows `pageSize: 1`); pages are followed defensively. No `description`/image for categories or brands, and no brand id/logo.
5. **Product weight/dimensions** are not provided; nothing was invented (size value/unit remain local optional fields).
6. **Reservation release**: implemented in Phase 3 — INBUCO's `order.confirmed` releases the order's reservation and `order.cancelled` cancels the order (see `inbuco-phase3.md`).
7. Whether `available` always equals the sum of `branches[].available` is unknown; the product-level `available` is used as the total.
8. Order submission (Phase 3) still sends `product_id`/`sku`; `branch_id`, payment status mapping for COD remain open there.

## Testing report (2026-11-29)

| Workspace | typecheck | lint | unit/integration tests | production build |
|---|---|---|---|---|
| backend | pass | pass | 45 files, 1071 tests pass | pass |
| frontend (admin) | pass | pass | 19 files, 141 tests pass | pass |
| customer | pass | pass | 52 files, 605 tests pass | pass (needs `NEXT_PUBLIC_API_URL`) |

ERP-specific suites: `backend/tests/modules/erp/` (client: pagination, retries, validation, secrets; sync: store, branches, categories,
products, missing optional fields, brand derivation/dedup, idempotent upsert, deactivation, branch stock, price, incremental,
checkpoint recovery, API failure, transaction rollback, single-flight; cleanup: dry run, scoped deletion, safeguards; admin routes/permissions).
Playwright e2e specs were updated but **not run** (they need a running stack with a synced INBUCO catalog: at least 2 in-stock products).
The migration was **not applied** to any database.

## Follow-ups noted during implementation

* Permission codes without endpoints remain in the catalog (PRODUCTS_CREATE/DELETE, CATEGORIES_*/BRANDS_* write codes, INVENTORY_ADJUST);
  removing them needs a data migration of `admin_permissions`.
* `/orders/admin/pickup-branches` duplicates `/admin/branches` (the dashboard now uses the latter).
* Sync runs store `triggeredBy` as a user id only (no name shown in the dashboard).
* Price sorting uses `regular_price`; once INBUCO sends sale prices, sort by the effective price.
* Orders placed before this migration hold no reservation; cancelling such a PENDING order releases quantity reserved by others (floored at 0).
