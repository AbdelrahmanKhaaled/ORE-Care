# Phase 02 — Database and migrations

For whoever approves and runs the database change.

**Status:** rehearsed only on a disposable local MySQL 8.0.46 container. It has **not** been applied to the owner's development database, staging or production.

## The migration

`backend/prisma/migrations/20261229120000_skin_questionnaire_and_profile/` is the 25th migration. It follows Phase 01's `20261228120000_product_intelligence_foundation`.

It only adds. No table or column is dropped or renamed, and no stored answer or score is changed.

### Changed columns

| Table | Change |
|---|---|
| `skin_questionnaire_responses` | 16 new columns for the new answers, the questionnaire version and the notice version |
| `skin_questionnaire_responses` | `skin_type_id`, `age_range` and `product_preference` may now be null, because "not sure" and "not answered" are valid |
| Same table, enums | `age_range` gains `UNDER_18`; `product_preference` gains `NO_PREFERENCE` |
| `skin_profiles`, `skin_types`, `skin_concerns`, `beauty_goals`, `ingredients`, `ingredient_groups`, `routine_step_definitions` | `version`, default 1, to detect simultaneous edits |

### New tables

| Table | Purpose | When the customer is deleted |
|---|---|---|
| `questionnaire_response_allergies` | Declared allergens of one set of answers | Deleted |
| `customer_owned_products` | Products the customer says they own; one row per product | Deleted |
| `skin_personalization_consents` | Every choice about suggestions, kept as history | Deleted with the account, but **not** by "delete my skin data" |
| `skin_questionnaire_definitions` | Published versions and at most one draft | Not customer data |

### Constraints

- A customer has each owned product once: unique `(user_id, product_id)`.
- Questionnaire versions are unique, and a unique `draft_slot` allows only one draft.
- An ingredient that a customer declared as an allergy cannot be deleted from the database.
- Consents are indexed by customer and date, allergies by ingredient, owned products by product.

### Inserted rows

- Version 1 of the questionnaire.
- The permission module `SKIN_PROFILES` with `SKIN_QUESTIONNAIRE_MANAGE` and `SKIN_PROFILES_VIEW`. Nobody receives them automatically; super admins have access.

## Rehearsal

Two databases on the isolated container:

| Check | Empty database | Upgrade of a database with earlier data |
|---|---|---|
| Migrations applied | All 25 | The 24 earlier ones, synthetic older records, then this one |
| `prisma migrate status` | Up to date | Up to date |
| Differences from `schema.prisma` | None | None |

For the upgrade, the content of every column that existed before was compared by checksum in **91 tables**. All were identical except the two permission tables, which gained the rows listed above.

The rehearsal did not measure how long the change takes on a large table. `skin_questionnaire_responses` is the only large candidate. Check its size first; see [the production rehearsal guide](../../release/production-migration-rehearsal.md).

## Applying it

1. Back up the database.
2. Rehearse on a recent copy.
3. Stop writes or use a quiet period.
4. Run `npx prisma migrate deploy` in `backend/`.
5. Run `npx prisma migrate status`.
6. Deploy the backend, then the dashboard and storefront.
7. Grant the two new permissions to the right people.

The development database also still lacks the Phase 01 migration and two older ones. `migrate deploy` applies all of them in order.

## Going back

- **Before customers save new answers:** the previous backend can run on the new tables.
- **After that, do not run the previous backend.** It expects the three nullable columns to be filled. Fix forward, or restore the backup and lose the answers given since.

No script to undo the migration is supplied, because it would delete customer answers.

## Earlier invented results

Older analyses keep their stored scores, unchanged. No code reads them any more: every analysis is described again from its stored answers. The customer's "delete my skin data" removes them with everything else.

## Simultaneous changes

- **Customer data.** Every change first locks the customer's row, as account deletion does. A save can therefore never land after a deletion.
- **Profile.** One of several simultaneous saves of the same version wins; the others get a "changed somewhere else" answer.
- **Shared lists and questionnaire.** The same check applies between administrators.

The numbers are in the [test report](PHASE_02_TEST_REPORT.md).

## Retention

| Data | Implemented now | Proposal, needs approval |
|---|---|---|
| Answers, analyses, owned products | Kept until the customer deletes them or the account | Same |
| Earlier versions of the answers | Kept as history until then | Decide whether a limit is needed |
| Choices about suggestions | Kept until the account is deleted | Confirm with legal advice |
| Interest from browsing | Nothing is collected | 180 days without activity; to be reviewed in Phase 04 |

No scheduled deletion was added.
