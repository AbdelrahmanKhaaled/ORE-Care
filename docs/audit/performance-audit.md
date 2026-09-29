# ORÈ CARE — Performance Audit

**Date:** 2026-09-28  
**Scope:** Prisma query shape, pagination, transactions. No query rewrites in this phase.

## Verdict

List endpoints that customers and admins page through are paginated in the database. The one heavy read is catalog sorting by price, which loads every matching product into memory. Nothing here blocks frontend work. Fix the price sort before the catalog is large.

## Transactions

| Flow | Boundary | Assessment |
|---|---|---|
| Checkout | One transaction: order, items, delivery snapshot, payment, status history, cart line delete | Correct. Prices are snapshotted in cents before the write |
| Confirm order | Status is claimed with a conditional update, then each line calls `applyStockMovement` on the same transaction client | A stock failure rolls the confirmation back. The status claim prevents a double deduction |
| Stock adjust | Quantity update and movement row in one transaction, with a compare-and-set on `quantityOnHand` | Concurrent adjusts return 409 instead of lost updates |
| Review create / moderate | Review row and product `ratingAvg` / `ratingCount` in one transaction | Correct |
| User suspend | Status update and refresh-token revoke in one transaction | Correct |
| Refresh token rotation | Insert new token, then revoke the old one, two separate calls | Medium. Wrap in one transaction later |

Cancel does not touch stock. Only `PENDING` orders can be cancelled, and stock is deducted at confirm.

## Pagination

Paginated in SQL (`skip`/`take` plus `count`): orders, reviews, notifications, skin-analysis history, recommendations (after a capped candidate query), and every admin list.

Not paginated, and acceptable because the set is small or per user:

- Cart and wishlist (one user).
- Addresses (one user).
- Skin type / concern / goal lookups.
- Public category and brand lists (no `take`). Fine at current catalog size. Add pagination if those lists grow past a few hundred.

## Heavy reads

| Location | Severity | What happens |
|---|---|---|
| `catalog.repository.ts` product list when `sort` is `price_asc` or `price_desc` | Medium | `findMany` with no `take` loads every matching product, variants, images, and categories, then sorts in memory. Other sorts use SQL pagination |
| `recommendations.repository.ts` | Low | Candidates are capped (`take: MAX_CANDIDATE_PRODUCTS`, 500) and then scored in memory |
| Admin analytics | Low | `groupBy` on order items for the selected date range, then a name lookup by id. Fine until completed-order volume is large |
| Admin category parent-cycle check | Low | Walks parent ids one query at a time, max 50. Admin-only |

No N+1 was found on the customer checkout path: the cart is loaded once with variant, product, brand, image, and inventory.

## Duplicate reads

- Auth middleware loads the user on every protected request. That is one indexed `findUnique` and is what makes suspension take effect immediately. Keep it.
- Dashboard runs counts, revenue, low stock, and recent orders with `Promise.all`.
- Product update writes variants one `update` per id inside the transaction. A catalog edit of 50 variants is 50 updates. Acceptable for an admin action.

## Index notes

See `database-audit.md`. No missing index blocks current endpoints. The first index to add later, if the inbox grows, is notifications `(userId, readAt, createdAt)`.

## Recommendations (do not do before frontend)

1. Sort catalog prices in SQL (subquery or denormalized min price) instead of loading the full match set.
2. Put refresh-token rotation in one transaction.
3. Paginate public category and brand lists only if the seed grows large.
