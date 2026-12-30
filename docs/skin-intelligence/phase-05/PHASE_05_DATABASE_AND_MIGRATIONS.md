# Phase 05 — Database and migrations

For the technical team. One migration was added: `20270101120000_skin_intelligence_operations`, the 28th. **It was not applied to the development database or any remote one.**

## The migration

Additive: no column is changed or removed.

| Table | New | Why |
|---|---|---|
| `recommendation_sections_daily` | Table. Key: day, section, audience | Section views, clicks, cart additions, orders, units and value per UTC day |
| `skin_intelligence_counters_daily` | Table. Key: day, metric, label | What no other table records, such as refused requests. Labels are codes, never IDs |
| `product_intelligence` | Column `approval_withdrawn_by`: `ERP_IDENTITY`, `SHARED_DATA`, `PRODUCT_EDIT` or empty | The queue "Approval outdated" |
| `recommendation_events` | Column `personal`, empty for earlier rows | Personal or general section |

| Index | Used by |
|---|---|
| `idx_product_intelligence_candidates` (step, review state, priority, product) | Finding products for a routine |
| `idx_product_intelligence_withdrawn` | The approval queue |
| `idx_routines_created` | Routine analytics by period |
| `idx_sqr_submitted` | Questionnaire analytics by period |

The two new tables have no foreign key, because they refer to no customer, product or order. All existing foreign keys are unchanged.

### Existing data

| Data | What happens |
|---|---|
| `approval_withdrawn_by` | Filled from the recorded history for products that lost an approval and have no new one. A revision asked for by a reviewer stays empty |
| Permissions | `ROUTINE_TEMPLATE_PUBLISH` and `SKIN_OPERATIONS_MANAGE` are added. **Nobody receives them.** Whoever could publish a routine structure or refresh the totals still can |
| Analytics | Nothing is filled in. The first refresh calculates the last 30 days from recorded events; earlier days stay empty |

## How the totals are written

- One background task calculates 30 days, one day at a time. Rows that did not change are not written; rows that no longer apply are removed. Older days are not touched.
- Before each write the task locks its own row in `background_jobs` and checks that it still owns the run. A run that was taken over by another server cannot write.
- Counters are collected in memory and added with `INSERT … ON DUPLICATE KEY UPDATE total = total + …`, so several servers add up.
- A single read is limited to 120 seconds.

## Rehearsal

In own, disposable databases on `127.0.0.1:3319`. Port 3317 was never used. Before the interruption: MySQL 8.0.46 in a container. After it: a separate MySQL 8.0.30 process with its own empty data folder.

| Check | Result |
|---|---|
| All 28 migrations on an empty database | Applied, "up to date". A second run: nothing to do |
| From 27 to 28 on filled tables of Phase 04 | Applied in 75 s, including the start of the tool, on a busy computer |
| Data before and after | Counts and checksums of ten tables are equal: 2,000 users, 1,000 product entries and their history, 300,000 events, 1,000 usage rows, 40,000 routines with 40,000 steps, 1,999 questionnaires, 1,799 permissions given by customers, 4 administrator rights |
| Withdrawn approvals | Seven cases checked: ERP, shared list, edit, reviewer's revision, approved again, never approved, submitted again. All correct |
| New permissions | Present, held by nobody |
| Difference from `schema.prisma` (`migrate diff --exit-code`) | None, on both databases |
| Large data: 20,000 products, 100,000 orders, 500,000 events | 43.9 s (container, before the interruption) |

**Plan time for the table `recommendation_events`:** a large table is the slowest part. Measure it on a copy of production.

Shown by the MySQL tests:

| | |
|---|---|
| Repeating and running twice at once | The same numbers |
| Lost totals | Come back from the events within 30 days |
| A server that stops during the calculation | Another takes over; the first can no longer write |
| Refund and cancellation | Reduce the totals |
| Deleting skin data or the account at the same moment as other requests | Nothing is left behind (15 and 20 trials) |
| Two administrators saving at once | One wins, the other is told |

## Privacy

| Data | About a customer? | Removed |
|---|---|---|
| Both new tables | No | Not needed |
| `recommendation_events.personal` | Part of an event | With the event |

New since Phase 04: activity is stored with a customer only for **adults who agreed to the current notice**. When the known age changes to under 18 or unknown, the recorded activity is deleted in the same step.

Rows of the last 30 days are calculated again, so deleted activity also leaves the totals of those days.

## Retention

| Data | Now |
|---|---|
| Events | Used for 180 days. **Automatic deletion is off** until a period has legal approval |
| New daily totals | Kept. They hold no customer |

## Applying it

1. Release the updated mobile app first; see [compatibility](PHASE_05_API_CONTRACTS.md#12-compatibility).
2. Back up the database and rehearse on a recent copy with [the production rehearsal guide](../../release/production-migration-rehearsal.md).
3. Leave `SKIN_ROUTINE_ENABLED` and `PERSONALIZED_RECOMMENDATIONS_ENABLED` unset or `false`.
4. Run `npx prisma migrate deploy` in `backend/`, then `npx prisma migrate status`. The migrations of Phases 01 to 04 are applied in the same run, in order.
5. Deploy the backend, then the dashboard, then the storefront. The new dashboard needs the new backend.
6. Give the two new permissions to the right people, if wanted.
7. Open Skin Intelligence → System health and check that the totals were calculated.

## Going back

- Simplest: leave or set both switches to `false`.
- The earlier backend of Phase 04 can run on the new tables: every new column may be empty. It no longer updates the two new tables and **does not have the age check for activity**, so keep `PERSONALIZED_RECOMMENDATIONS_ENABLED=false` with it.
- To remove the change completely, drop the two tables, the two columns, the four indexes and the two permissions, and delete the migration's row in `_prisma_migrations`. **The daily totals older than the stored events are lost.** The reason for a withdrawn approval can be read again from the history.
- To go back further, see [Phase 04](../phase-04/PHASE_04_DATABASE_AND_MIGRATIONS.md#going-back).
