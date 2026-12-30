# Phase 00: Database Gap Analysis

Labels: **[V]** verified, **[P]** proposed, **[A]** assumption, **[NV]** not verified.
No migration was created or run. All table and column names marked [P] are proposals.

---

## 1. Existing schema inventory [V]

| Table | Line in `schema.prisma` | Used by code? | Fit for the new features |
|---|---|---|---|
| `skin_types`, `skin_concerns`, `beauty_goals` | 556, 573, 590 | Yes | Good; Arabic missing |
| `skin_questionnaire_responses` + 2 join tables | 605 | Yes | Good; keeps history per edit |
| `skin_profiles` | 648 | Yes | Good; one per user, points to current answers |
| `ai_analysis_sessions`, `ai_analysis_metrics` | 663, 689 | Yes, mock data | Session usable; metrics to retire |
| `ai_recommendations` | 700 | **No** | Not needed |
| `routines`, `routine_steps` | 717, 734 | **Delete only** | Extend |
| `products` | 810 | Yes | ERP and local columns mixed |
| `product_skin_types`, `_concerns`, `_beauty_goals`, `product_tags` | 940 onward | Yes | Reuse |
| `inventory` | 979 | Yes | Sellable = `erp_available - reserved_quantity` |
| `wishlist_items`, `cart_items`, `order_items`, `product_reviews` | 1174, 1158, 1697, 1885 | Yes | Behaviour signals |
| `app_settings` | 1936 | Yes | Weights and limits |
| `background_jobs` | 2053 | Yes | Precomputation, reminders |

---

## 2. ERP ownership boundary

```
INBUCO sync writes                        ORE Care writes
products (ERP columns)                    products.how_to_use, ingredients,
product_categories, product_images[0]       key_ingredient, is_featured
brands, categories, branches              product_skin_*, product_beauty_goals, product_tags
inventory.erp_available                   inventory.reserved_quantity
product_branch_stock                      [P] product_intelligence and all new tables
```

**[P] Rule: new intelligence goes in separate tables, not in new `products` columns.** Reasons:

1. Sync cannot overwrite a table it never touches.
2. `products.updated_at` changes on every stock sync. It therefore cannot be used to detect conflicting admin edits or to tell when safety data changed.
3. Flash deals are ordered by `products.updated_at`, so writing scores to `products` would reorder them.

---

## 3. Proposed minimal extension [P]

### Phase 01: Product intelligence

**`product_intelligence`** (one row per product, primary key `product_id`, cascade from product)

| Column | Type | Class |
|---|---|---|
| `step_type` | `RoutineStepType`, null | **Mandatory for routines** |
| `morning_allowed`, `evening_allowed` | boolean, null | **Mandatory for routines** |
| `usage_frequency` | enum `DAILY`, `ALTERNATE_DAYS`, `WEEKLY`; null | **Mandatory for routines** |
| `max_uses_per_week` | tinyint, null | Mandatory unless daily |
| `instructions_ar`, `instructions_en` | text, null | **Mandatory for routines** |
| `ingredients_status` | enum `UNKNOWN`, `PARTIAL`, `VERIFIED`; default `UNKNOWN` | **Mandatory: must be VERIFIED** |
| `sensitive_skin` | enum `UNKNOWN`, `SUITABLE`, `NOT_SUITABLE`; default `UNKNOWN` | **Mandatory for routines** |
| `warnings_ar`, `warnings_en` | text, null | Mandatory when a restriction applies |
| `review_status` | enum `DRAFT`, `APPROVED`, `NEEDS_REVIEW`; default `DRAFT` | **Mandatory: must be APPROVED** |
| `reviewed_by`, `reviewed_at` | | Set on approval |
| `routine_enabled` | boolean, default **false** | Admin switch |
| `recommendation_enabled` | boolean, default **true** | Admin switch |
| `admin_priority` | tinyint 0-100, default 0 | Enrichment |
| `version` | int | Rejects conflicting edits |

At least one skin type link is also mandatory for routines. Concerns, goals, tags, key ingredient, priority and relations are optional enrichment.

**Unknown never means safe.** Null and `UNKNOWN` exclude a product from routines. The admin must see the difference between "unknown" and "no restriction".

**Other Phase 01 tables**

| Table | Purpose | Key columns |
|---|---|---|
| `ingredient_groups` | Families used by rules, such as retinoids | `code` unique, `name_ar`, `name_en` |
| `ingredients` | Reusable library | `inci_name` unique, `name_ar`, `name_en`, `group_id`, `is_allergen`, `is_active` |
| `product_ingredients` | Structured composition | PK (`product_id`, `ingredient_id`), `is_key`, index on `ingredient_id` |
| `product_relations` | Admin links | PK (`product_id`, `related_product_id`, `type`), `type` = `SIMILAR` or `COMPLEMENTARY`, `sort_order` |
| `compatibility_rules` | Safety rules | see below |
| `intelligence_templates` | Reusable defaults | `name`, `step_type`, `defaults` JSON |

**`compatibility_rules`**: `kind` (`PAIR`, `SKIN_TYPE` or `SENSITIVITY`), `subject_group_id`, `object_group_id`, `skin_type_id`, `scope` (`SAME_PERIOD` or `SAME_ROUTINE`), `action` (`BLOCK` or `WARN`), `message_ar`, `message_en`, `is_active`, `approved_by`. Rule content must come from a qualified reviewer. It is not supplied by this audit.

**Arabic columns:** nullable `name_ar` on the three taxonomies, and `description_ar` on skin types and concerns.

Routine step templates and scoring weights need no table: they are stored in the existing `app_settings`.

Similar links are read in both directions. Complementary links are one-way.

### Phase 02: Questionnaire and profile

| Change | Detail |
|---|---|
| `skin_questionnaire_responses` | Nullable `sensitivity_level`, `routine_complexity`, `budget_amount`, `has_unlisted_allergy` |
| `questionnaire_response_allergies` | PK (`response_id`, `ingredient_id`), same shape as the existing concern join table |
| `customer_owned_products` | `user_id`, nullable `product_id`, `custom_name`, `step_type`, `is_active` |

`copyQuestionnaireResponse` in the skin-analysis repository lists columns by hand. It must copy the new fields too, or a repeated analysis would silently **drop allergies**.

### Phase 03: Routines

| Table | Change |
|---|---|
| `routines` | Add nullable `active_user_id` (**unique**), `questionnaire_response_id` (`SET NULL`), `profile_snapshot` JSON, `engine_version`, `status`, `morning_time`, `evening_time`, `reminders_enabled`, `estimated_cost`, `replaced_routine_id` |
| `routine_steps` | `product_id` becomes nullable; add `status` (`SELECTED`, `OWNED`, `UNAVAILABLE`), `frequency`, `instructions_ar`, `instructions_en`, `reasons` JSON, `warnings` JSON, `score`, `product_snapshot` JSON, `owned_product_id` |
| `routine_step_alternatives` | New: `step_id`, `product_id`, `rank`, `score`, `reasons` |

- `active_user_id` equals the user id on the active routine and is null on others. This is the pattern `account_deletion_requests.open_user_id` already uses.
- `engine_version IS NULL` identifies old seeded rows. The API ignores them.
- A product used morning and evening gets two steps but is priced once.

### Phase 04: Recommendations

| Table | Purpose | Size |
|---|---|---|
| `customer_product_interest` | PK (`user_id`, `product_id`): `view_count`, `last_viewed_at`, `search_open_count`, `last_search_at`, `dismissed_at` | One row per pair |
| `product_similarities` | PK (`product_id`, `similar_product_id`): `score`, `components` JSON | At most 20 per product |
| `product_copurchases` | PK (`product_id`, `related_product_id`): `order_count`, `lift` | Only pairs above minimum support |
| `product_stats` | `product_id`: 30- and 90-day units, `popularity_score`, `computed_at` | One per product |
| `recommendation_metrics_daily` | PK (`day`, `section`, `product_id`): `impressions`, `clicks` | No user id |

There is **no raw event log**. Aggregated rows give repeat counts, recency, recently viewed and deduplication while keeping less personal data. Purchases, ratings, wishlist and cart are read from their own tables, not copied.

---

## 4. Indexes

| Query | Index | Status |
|---|---|---|
| User's purchases | `idx_orders_user_placed`, `idx_order_items_order_id` | Exists |
| Product's sales | `idx_order_items_product_id` | Exists |
| Skin type to products | `idx_pst_skin_type`, `idx_psc_skin_concern`, `idx_pbg_beauty_goal` | Exists |
| Routine candidates | `product_intelligence (routine_enabled, review_status, step_type)` | [P] |
| Allergy exclusion | `product_ingredients (ingredient_id, product_id)` | [P] |
| Recently viewed | `customer_product_interest (user_id, last_viewed_at)` | [P] |
| Interest retention | `customer_product_interest (updated_at)` | [P] |
| Similar products | `product_similarities (product_id, score)` | [P] |
| Popular products | `product_stats (popularity_score)` | [P] |

---

## 5. Migration risks

| Risk | Evidence | Mitigation |
|---|---|---|
| MySQL cannot roll back schema statements | The local `_prisma_migrations` table records one failed, rolled-back attempt (`20261010123500_product_variant_discounts`) | Small additive migrations; rehearse on a copy as in `docs/release/production-migration-rehearsal.md` |
| Local database is behind the code | The last two migrations are not applied; `background_jobs` is missing locally | Apply them locally before Phase 01 testing |
| Making `routine_steps.product_id` nullable | Rebuilds the table | Small table; no reader exists today |
| Old routines in production | Seeded rows exist locally | Count them first; filter on `engine_version` |
| Restrictive foreign key to answers | Would break the existing `DELETE /skin-profile` | `SET NULL` plus snapshot |
| Seeds revert admin edits | Seeds update existing rows | Make taxonomy seeds create-only in Phase 01 |
| Permissions missing after deployment | Codes live in the database | Run the existing `permissions:sync` script |
| Production MySQL version | Local is 8.0.30; production **[NV]** | Confirm before relying on `CHECK` or instant DDL |

---

## 6. Backward compatibility rules

1. Migrations only add tables or nullable/defaulted columns. The single exception is making `routine_steps.product_id` nullable.
2. Existing columns keep their meaning. `how_to_use`, `ingredients` and `key_ingredient` stay as **display** text. They are never treated as approved safety data and are not copied automatically into approved fields.
3. No table or enum value is removed. `ai_recommendations`, `ai_analysis_metrics` and `purchase_count` stay in place.
4. A product without an intelligence row behaves as today in the catalogue, cart, orders and current recommendations. It is only excluded from routines.
5. Old code must keep running after each migration, so that a code rollback needs no schema rollback.

---

## 7. Account deletion and retention

`deleteAccount` anonymizes the user row (`modules/users/users.repository.ts:345`), so cascades from `users` do not run.

| New table | On account deletion | Proposed retention (needs approval, D7) |
|---|---|---|
| `customer_owned_products` | Delete explicitly | Until the customer deletes it |
| `customer_product_interest` | Delete explicitly | 180 days without activity |
| `routines` and children | Already deleted through `routine.deleteMany` | Until deleted by the customer |
| Allergies and new answers | Deleted with questionnaire responses | Same as the profile |
| Pending reminder jobs | Cancel explicitly | Not applicable |
| `recommendation_metrics_daily` | Holds no user data | 13 months |

No code that prunes finished `background_jobs` was found. Daily reminders would make that table grow, so Phase 03 must include a cleanup job.
