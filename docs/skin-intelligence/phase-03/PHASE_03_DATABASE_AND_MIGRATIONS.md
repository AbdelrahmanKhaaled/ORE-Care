# Phase 03 — Database and migrations

For whoever approves and runs the database change.

**Status:** rehearsed only on a disposable local MySQL 8.0.46 container. It has **not** been applied to the owner's development database, staging or production.

## The migration

`backend/prisma/migrations/20261230120000_skin_routines/` is the 26th migration. It follows Phase 02's `20261229120000_skin_questionnaire_and_profile`.

It only adds. No table or column is dropped or renamed, and no stored value is changed. The existing tables `routines` and `routine_steps` are used instead of new ones.

| Table | Change |
|---|---|
| `routines` | 21 new columns: which routine is active, engine, structure and profile versions, status, costs, notices, times, reminders, history link, idempotency |
| `routine_steps` | 21 new columns: the approved instructions, warnings, price and versions of that moment, chosen days, reason of an empty step |
| `routine_steps.product_id` | May now be null, because a step can be empty |
| `product_intelligence` | `general_care`, default `UNKNOWN` |
| `routine_templates` (new) | One row per version of the structure. Holds no customer data |

### Constraints

- `routines.active_user_id` is unique, so a customer can never have two active routines. It is null for earlier ones.
- `(user_id, idempotency_key)` is unique, so a repeated request cannot make a second routine.
- New indexes: routines by customer and date, and by the routine they replaced.
- Deleting a routine keeps the ones made after it; their link to it becomes null.

### Inserted rows

Version 1 of the structure. A test requires that it is identical to the copy in the code. No permission is added.

### Older routine rows

The project's old seed file could create routines. They stay unchanged, but have no `engine_version`. The API does not show them, because they were not made by checked rules. "Delete my skin data" removes them with the others.

## Rehearsal

| Check | Result |
|---|---|
| The 25 earlier migrations on an empty database, before this one was written | Applied, no drift |
| All 26 on an empty database | Applied, status up to date, no difference from `schema.prisma` |
| Upgrade from 24 to 26 with synthetic older records | 91 tables compared by checksum. Only `permission_modules` and `permissions` changed, by the rows Phase 02 adds |
| Upgrade from 25 to 26 with older routine rows | Their content was unchanged |

The duration on a large table was not measured. `product_intelligence`, `routines` and `routine_steps` are expected to be small or empty in production. Check their sizes first; see [the production rehearsal guide](../../release/production-migration-rehearsal.md).

## Applying it

1. Back up the database.
2. Rehearse on a recent copy.
3. Stop writes or use a quiet period.
4. Run `npx prisma migrate deploy` in `backend/`, then `npx prisma migrate status`.
5. Deploy the backend, then the dashboard and storefront.

The development database also still lacks the Phase 01 and Phase 02 migrations and two older ones. `migrate deploy` applies all of them in order. **The mobile app must be ready before the backend is deployed**; see [the order of release](PHASE_03_API_CONTRACTS.md#10-mobile-app).

## Going back

The Phase 02 backend can run on the new tables. Two things then stop working:

- "Delete my skin data" would leave routines behind. **Delete the rows in `routines` before going back**, or fix forward.
- Waiting reminders have no code to run them. Remove jobs of the type `ROUTINE_REMINDER`.

Going back further is limited by Phase 02; see [its guide](../phase-02/PHASE_02_DATABASE_AND_MIGRATIONS.md#going-back).

No script to undo the migration is supplied, because it would delete customers' routines.

## Privacy

| Stored in a routine | Not stored |
|---|---|
| Products, approved texts, prices, chosen times and days | Allergies, concerns, goals, skin type, age, scores |
| Number of the answers it was based on | A copy of the answers |
| Budget, and codes such as "supports a concern" without naming it | |

- "Delete my skin data" removes the answers, routines and routine notifications in one transaction. A waiting reminder then finds no routine and ends without sending anything. Deleting the account does the same.
- Turning suggestions off hides the instructions and stops reminders immediately. The routines stay until the customer deletes them.
- Nothing is sent to an outside service.

## Retention

| Data | Implemented now | Proposal, needs approval |
|---|---|---|
| Routines, earlier ones included | Kept until the customer deletes them, the skin data or the account | Decide whether a limit is needed |
| Structure versions | Kept forever | Same; they hold no customer data |
