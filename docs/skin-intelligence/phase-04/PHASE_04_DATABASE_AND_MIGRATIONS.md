# Phase 04 — Database and migrations

For the technical team. One migration was added: `20261231120000_personalized_recommendations`. **It was not applied to the development database or any remote one.**

## The migration

It adds four tables and one index. No existing column or row changes.

| Table | One row for | Keys and indexes |
|---|---|---|
| `recommendation_events` | One view, impression, click, cart addition or "not interested" | ID made from the event. Indexes: customer + type + time, type + time, time, product |
| `product_recommendation_stats` | A product's popularity | Product. Index: score, highest first, + product |
| `product_copurchases` | Two products bought together, once per direction | Both products. Index: second product |
| `recommendation_metrics_daily` | Usage per day (UTC), section and product | All three. Index: product |

| Existing table | Change |
|---|---|
| `product_intelligence` | Index `idx_product_intelligence_priority`: store priority, highest first, + product |

- Deleting a product removes its rows in all four tables. Deleting a customer row removes their events.
- An impression is one row with a list of product IDs, not one row per product.
- `recommendation_events.user_id` is empty for guests and for customers without permission.
- Settings use one row of the existing table `app_settings` (`recommendation_settings`). The refresh is one row in `background_jobs`.

### Existing data that changes later

The refresh corrects `products.purchase_count`, which was always 0. **It starts with the server, also while the feature is off.** It writes only that column, and does not touch `updated_at` or ERP times. The order of `sort=popularity` changes with it, which the storefront uses for its "Best sellers" list.

## Rehearsal

On MySQL 8.0.46 in an own container on `127.0.0.1:3319`. Port 3317 was never used.

| Check | Result |
|---|---|
| The 26 earlier migrations on an empty database, before this one was written | Applied, no drift |
| All 27 on an empty database | Applied, status up to date, no difference from `schema.prisma` |
| From 26 to 27 on a filled database: 32 tables with rows, 20,000 customers, 300,000 order lines | 2.3 s, no drift. Checksums of all earlier tables unchanged |
| Back to 26 by hand, then to 27 again | Works; earlier tables unchanged |

After the rehearsal only the explaining comment at the top of the migration file was corrected. Its SQL is the same.

The time for the index on `product_intelligence` depends on that table, which is expected to be small.

## Applying it

1. Release the updated mobile app first; see [mobile app](PHASE_04_API_CONTRACTS.md#8-mobile-app).
2. Back up the database and rehearse on a recent copy, using [the production rehearsal guide](../../release/production-migration-rehearsal.md).
3. Leave `SKIN_ROUTINE_ENABLED` and `PERSONALIZED_RECOMMENDATIONS_ENABLED` unset or `false`.
4. Run `npx prisma migrate deploy` in `backend/`, then `npx prisma migrate status`. The development database also lacks the migrations of Phases 01 to 03; they are applied in order.
5. Deploy the backend. At least one server must run the job worker (`JOB_WORKER_ENABLED=true`).
6. Wait for the first refresh and check it under Storefront → Recommendations.
7. Deploy the dashboard, then the storefront. **An older storefront can be used with the new backend, not the other way round.**

## Going back

The simplest way is to set both switches to `false`. General sections can be turned off in the dashboard.

An earlier backend can run on the new tables. Do this first:

- **Delete the rows in `recommendation_events`.** The earlier backend does not know them, so "Delete my skin data" and deleting an account would leave them behind.
- Delete the job of the type `RECOMMENDATION_REFRESH`.
- `purchase_count` keeps its last values and is no longer updated.
- For routines, see [Phase 03](../phase-03/PHASE_03_DATABASE_AND_MIGRATIONS.md#going-back).

To remove the tables as well: drop the four tables and the index `idx_product_intelligence_priority`, and delete the migration's row in `_prisma_migrations`. **Recorded activity is lost.** Popularity, pairs and the sales counter can be calculated again.

## Privacy

| Stored about a customer | Not stored |
|---|---|
| Which product, when, in which section | Search words, IP address, device |
| "Not interested" | Skin answers, allergies, scores |

| Event | What is deleted |
|---|---|
| "Delete my viewing history" | All events of the customer. Permission stays |
| Permission withdrawn | All events of the customer |
| "Delete my skin data", account deleted | The same, with profile, routines, waiting reminder jobs and routine notifications |

- Each of these locks the customer's row, and so does storing an event. Nothing can be written after a deletion (20 trials at the same moment).
- Results are not cached on the server, so there is no copy to delete.
- Totals per product stay. They contain no customer.
- Orders, payments, reviews, cart and wishlist are not touched.
- The record of the permission stays, as proof of the choice.

## Retention

| Data | Now | Needs a decision |
|---|---|---|
| Events | Used for 180 days. **Older rows are not deleted** | Approve a period, then turn on "Also delete older activity" |
| Usage per day | Kept | Whether a limit is needed; holds no customer |
| Popularity, pairs | Replaced at every refresh | No |

180 days is a proposal, not a legal approval. The setting cannot go below 30 days, because the usage figures need them.
