# Phase 06 — Database and migrations

For the technical team. State of 30 December 2026.

**This phase added no migration.** The project has 28. Five of them are new compared with commit `4188409`; the other 23 are in the commit and were not changed. **None was applied to the development database or to a remote one.**

## Pending migrations

| Migration | Time | SHA-256 of `migration.sql` |
|---|---|---|
| `20261228120000_product_intelligence_foundation` | 7.2 s | `ec81d137abf69d930a0f25c0aa21015cc187229285cd9a9f22b0046e4e2b6673` |
| `20261229120000_skin_questionnaire_and_profile` | 11.8 s | `c87e6c0c55a5cb2717ae668db52ff53621d846c61576e49a7147f6e9c986b2f4` |
| `20261230120000_skin_routines` | 7.0 s | `7587e32b7daf667747b304aa8649c828c762b675687fd2e2d2fca445b73fbd48` |
| `20261231120000_personalized_recommendations` | 7.7 s | `ff60fc5fe727e15ee30278dc91399aced2c636acf4ee03abb0ee625282840168` |
| `20270101120000_skin_intelligence_operations` | 2.8 s | `8d5f4866f73ff1f3a0a335b7bcb5d84c753393cabf1f1ad1f59a2c3b14715009` |

- Prisma stores the same value in `_prisma_migrations.checksum`. **It depends on the line ends of the file.** These values are for LF, as in the working folder. With `core.autocrlf=true` a new checkout on Windows has CRLF and other values; on Linux they are as shown.
- The names contain dates in the future on purpose, so that they come after the existing ones.
- **Do not assume which migrations the test server or the development computer has.** Ask with `npx prisma migrate status`. In Phase 01 the development database was waiting for two older ones.

## What was checked

In disposable databases that belong to this work, on `127.0.0.1:3319`: MySQL 8.0.46 in a container, the version reported for the test server, and later MySQL 8.0.30 as a separate process.

| Check | Result |
|---|---|
| Empty database, all 28 | 29 s on 8.0.46, 18 s on 8.0.30. All finished |
| Upgrade from the commit with data | 40 s, see below |
| `migrate deploy` again | "No pending migrations to apply" |
| `migrate status` | "Database schema is up to date" |
| Difference from `schema.prisma` | "No difference detected", after both ways |
| Structure | 103 primary keys, 147 foreign keys, 69 unique and 7 check constraints, 334 indexes |
| Switches | Not in the database. Both are off unless the server settings say `true` |

### Upgrade with data

The database was filled by the **committed** version of the backend and its own tests: 510 users, 200 products, 500 profiles with questionnaires, 500 routines, 72 orders with payments, refunds and returns; 79 tables with 6,915 rows. Then the five migrations were applied.

| Compared | Result |
|---|---|
| Every original column and row in 76 of 79 tables | Identical |
| `permission_modules` | 17 → 18 |
| `permissions` | 40 → 45. **Nobody receives a new one** |
| `product_skin_concerns` | 200 → 240: products tagged with a merged concern also get the one it was merged into. No tag was removed |
| Prices, stock, INBUCO ids | Identical |
| Customers' permission for personal suggestions | None created |

After the upgrade:

| Version | Result |
|---|---|
| **New** backend | Works with the old customers: profile unchanged, sensitivity and allergies asked as missing, nothing recorded without agreement. 26 tests of orders and after-sales pass |
| **Old** backend | Works too: sign-in, profile, catalogue, cart, orders, notifications; its own 26 tests pass. This makes going back possible, with the limit below |

## What the migrations change

| Migration | Changes to existing tables |
|---|---|
| Product intelligence | `skin_concerns` gets `canonical_id`; `AGING` belongs to `WRINKLES`, `PIGMENTATION` to `DARK_SPOTS` |
| Questionnaire | `skin_type_id`, `age_range`, `product_preference` of `skin_questionnaire_responses` may be empty; two value lists get one more value at the end |
| Routines | `routines` and `routine_steps` get new, optional columns |
| Recommendations | `recommendation_events` and totals; new tables |
| Operations | Two tables, two columns, four indexes |

Nothing is dropped or renamed. New permissions: `PRODUCT_INTELLIGENCE_APPROVE`, `SKIN_QUESTIONNAIRE_MANAGE`, `SKIN_PROFILES_VIEW`, `ROUTINE_TEMPLATE_PUBLISH`, `SKIN_OPERATIONS_MANAGE`.

On an **empty** database the migrations add only the permissions they need. The complete list comes from `npm run permissions:sync -w @ore-care/backend`, which can be repeated and gives nothing to anybody.

## Going back

**An older application does not undo a migration, and it need not:** the previous backend runs on the new tables.

**The limit:** the previous backend expects a skin type, an age and a preference in every profile, and knows neither "under 18" nor "no preference". As soon as customers have saved such answers in the new questionnaire, it fails for these customers. **This can happen even with both features off,** because the questionnaire is always available. Count them first:

```sql
SELECT COUNT(DISTINCT p.user_id)
FROM skin_profiles p
JOIN skin_questionnaire_responses r ON r.id = p.current_response_id
WHERE r.skin_type_id IS NULL OR r.age_range IS NULL OR r.product_preference IS NULL
   OR r.age_range = 'UNDER_18' OR r.product_preference = 'NO_PREFERENCE';
```

If the number is above 0, prefer switching the features off and correcting forwards. Restoring the backup is the last way: everything since the backup is lost, including orders. Steps: [deployment guide](PHASE_06_DEPLOYMENT_AND_ROLLBACK_GUIDE.md#16-going-back).

## Rehearsal on a copy of production

**Not done: externally blocked.** No recent, authorised copy is available. The checks above used invented data and do not replace it.

Needed: a backup not older than a week, permission to use it, a computer with the MySQL version of the server, and someone who removes personal data first or works where production data may be processed.

1. Start a **separate** MySQL of the same version (`SELECT VERSION();`). Never use the server's own database.
2. Restore the backup into a new database, for example `orecare_rehearsal`, and measure the time. That is also the recovery time.
3. Point `DATABASE_URL` at it. **Read the address aloud before every command.**
4. `npx prisma migrate status`. Note which migrations are pending. More than the five above means that earlier releases are missing; rehearse them all together.
5. Compare the stored checksums of the applied migrations with the files. A difference stops the deployment.
6. Before: count the rows of `users`, `products`, `orders`, `order_items`, `payments`, `skin_profiles`, `skin_questionnaire_responses`, `routines`, `notifications`, `permissions`, and the sum of `orders.total_amount`.
7. `time npx prisma migrate deploy`. Watch the free disk space.
8. Repeat step 6. Only `permissions` may differ.
9. `npx prisma migrate deploy` again, `migrate status`, and the difference: `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`.
10. Start the new backend on it with **all providers switched off**, `JOBS_PAUSED=true` and invented tokens, so that no message, shipment or push goes to a real customer. Open an old customer, an old order and the catalogue.
11. Start the previous backend on it in the same way.
12. Record the times, counts and problems. Delete the copy, and say so in the record.

If a migration stops halfway: MySQL cannot undo changes to tables. Do not repeat it blindly. Restore the backup, or finish the open statements by hand and mark the migration with `prisma migrate resolve`.
