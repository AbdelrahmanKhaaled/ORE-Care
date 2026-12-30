# Phase 01: Database and Migrations

For developers and whoever applies the migration.

## What to know first

- There is one new migration: `backend/prisma/migrations/20261228120000_product_intelligence_foundation`.
- It only adds: 12 tables, nullable columns on three existing tables, one self-reference, and rows. It drops, renames and rewrites nothing, and does not touch any column of `products`.
- It was rehearsed only on a disposable local MySQL 8.0 container. **It has not been applied to the owner's development database, staging or production.**
- The owner's local development database is also missing two older migrations (`20261223120000_erp_approval_gate_refund_requests` and `20261226120000_order_lifecycle_automation`). `prisma migrate deploy` would apply all three, in order.

## New tables

| Table | Purpose | Notes |
|---|---|---|
| `product_intelligence` | One row per product, created on the first edit | Primary key is `product_id`. No row means "nothing entered yet" |
| `product_intelligence_events` | History: edits, submissions, approvals, withdrawals | An approval stores a snapshot of the approved data |
| `routine_step_definitions` | Routine steps | 6 rows are inserted: Cleanser, Toner, Serum, Treatment, Moisturizer, Sunscreen |
| `ingredients`, `ingredient_aliases` | Ingredient library | Names are unique after normalising case, spaces and Unicode form |
| `ingredient_groups`, `ingredient_group_members` | Groups used by rules | |
| `product_ingredients`, `product_allergens` | What a product contains | Ingredient order follows the label |
| `compatibility_rules` | Block, warn or allow | `pair_key` makes a pair unique whichever way round it is entered |
| `product_relations` | Similar and complementary products | A similar pair is stored once and shown on both products |
| `intelligence_templates` | Reusable values | Cannot hold ingredients, allergens, sensitive-skin status or warnings |

Deleting a product removes its intelligence rows. An ingredient, step, group or skin type that is in use cannot be deleted; admins deactivate it instead.

## Changed tables

| Table | New columns |
|---|---|
| `skin_types` | `name_ar`, `name_en`, `description_ar`, `description_en` |
| `skin_concerns` | the same four, plus `canonical_id` |
| `beauty_goals` | `name_ar`, `name_en` |

`name` and `description` keep their values, so public responses are unchanged.

## Two version numbers

| Column | Goes up when | Used for |
|---|---|---|
| `version` | anything changes | Refusing a save that is based on an older copy |
| `safety_version` | something that can affect safe use changes | Deciding whether an approval is still valid |

An approval counts only while `approved_safety_version` equals `safety_version`. An approval therefore cannot survive a safety change, even if a status were set wrongly.

## Merged concerns (decision D12)

| Older concern | Now counts as | Why |
|---|---|---|
| `AGING`, Premature Aging & Loss of Elasticity | `WRINKLES`, Fine Lines & Wrinkles | Same customer need |
| `PIGMENTATION`, Hyperpigmentation & Melasma | `DARK_SPOTS`, Dark Spots & Hyperpigmentation | Both already covered hyperpigmentation |

- No concern row, answer or product tag was deleted. The older ids are still accepted.
- Customers and admins see one option instead of two.
- Products tagged only with an older concern also got the newer one.
- **To confirm with the business:** melasma is a distinct condition, and it sat inside the merged `PIGMENTATION` option. If it should be separate, add a "Melasma" concern.
- To undo a merge, set `canonical_id` back to `NULL` on the older row. The product tags added by the migration would stay.

Not merged: `REDNESS`, `BARRIER_DAMAGE`, `DRYNESS`, `UNEVEN_TONE`, `LARGE_PORES`, `ACNE`.

## Rehearsal

All databases were in container `orecare-qa-phase01`, reachable only at `127.0.0.1:3319`, with in-memory storage. The test guards refuse any database that is not on `127.0.0.1`, on port 3317 or 3319, with a name starting with `qa_`.

| Database | Starting point | Result |
|---|---|---|
| `qa_fresh` | Empty | All 24 migrations applied |
| `qa_legacy` | Copy of real local development records, 21 of 24 migrations applied | The 3 pending migrations applied |
| `qa_pi`, `qa_e2e` | Empty | All 24 applied; used by the automated and browser tests |

Checks after migrating:

- `prisma migrate diff` against the schema was empty on `qa_fresh` and `qa_legacy`.
- Row counts and checksums on `qa_legacy` were identical before and after for products, skin types, concerns, goals, questionnaire answers, skin profiles, inventory, orders, users and analyses.
- The only difference was `product_skin_concerns`: 180 rows became 200. The 20 new rows are the canonical tags; all originals remained.
- No `product_intelligence` row was created. Nothing was approved or filled in automatically.
- Running the data part a second time changed nothing.

The copy of the development records was deleted after the work.

## Applying it

1. Back up the database.
2. Run `npx prisma migrate deploy` in `backend/`.
3. Run `npx prisma migrate status`; it must report no pending migrations.
4. Deploy the backend, then the dashboard. The new backend needs the new tables, so migrate first.
5. Assign **Approve Product Intelligence** to the admins who may approve. Super admins already can.

The previous backend version keeps working on the migrated database, because every change is an addition.

## Rolling back

Redeploy the previous code and leave the new tables in place; nothing reads them. Dropping them would delete everything admins entered, so do that only after a backup and an explicit decision.
