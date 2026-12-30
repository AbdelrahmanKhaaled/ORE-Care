# Phase 04 — Recommendation engine specification

For developers who maintain or check the engine. The code is in `backend/src/modules/recommendations/`. All examples use made-up data and were calculated with that code.

The engine uses fixed rules. The same data at the same moment always gives the same result.

## 1. Order of work

1. Read the settings, the customer's permission and, if allowed, their profile and activity.
2. Fetch a limited number of possible products from the database.
3. Remove what must not be shown. **No score can bring a removed product back.**
4. Score and sort what is left.
5. Spread brands and categories, and remove repeated products across sections.
6. Leave out sections without a real result and say why.

## 2. Who gets what

| Viewer | `personalization` | Result |
|---|---|---|
| Any, while the feature is not released | `NOT_AVAILABLE` | General sections |
| Guest | `SIGN_IN` | General sections |
| Customer without permission, or who withdrew it | `OFF` | General sections |
| Permission, but no profile and no activity | `ON` | General sections with their own titles |
| Profile only | `ON` | Personal, from the profile |
| Permission from before notice `draft-2026-12-b` | `ON` | Personal, from the profile only. Activity is neither recorded nor used |
| Activity only | `ON` | Personal, from activity. Skin and body care only if confirmed for general care, because the age is unknown |
| Profile and activity | `ON` | Personal, from all signals |
| Active routine | `ON` | Also the two routine sections |

Customers of the older form who never answered the privacy question still count as allowed for their profile. That is an [open legal decision](PHASE_04_IMPLEMENTATION_REPORT.md#release-conditions).

"Recommended for you" is personal only with **at least 3** personal products. Otherwise the first of these with a result takes its place, under its own title: popular (at least 3), featured, newest. On a page that already shows popular products, the substitute is left out.

## 3. Personal safety checks

Used for "Recommended for you", the personal form of "You may also like" and `GET /recommendations`.

| Left out when | Code |
|---|---|
| Inactive or deleted | `PRODUCT_UNAVAILABLE` |
| Switched off for recommendations | `RECOMMENDATION_DISABLED` |
| Nobody has said what kind of product it is | `NOT_CLASSIFIED` |
| Skin or body care whose data is incomplete, unapproved or changed since | `DATA_NOT_APPROVED` |
| The customer is "not sure" about allergies, or named one that is not in the list | `ALLERGY_INFORMATION_INSUFFICIENT` (every product) |
| It contains, or may contain, a declared allergen | `CONTAINS_DECLARED_ALLERGEN` |
| An allergy is declared and the product's ingredients or allergens are not completely known | `ALLERGENS_NOT_KNOWN` |
| Face care not approved for the skin type, or blocked for it by a rule. For "not sure": not approved for every type | `SKIN_TYPE_NOT_SUITABLE` |
| Face care not confirmed for sensitive skin, unless the customer's skin rarely reacts | `NOT_FOR_SENSITIVE_SKIN` |
| Under 18 or unknown age: skin or body care not confirmed for general care, or anything marked unsuitable for it | `GENERAL_CARE_NOT_CONFIRMED` |

Products that are not skin or body care need a classification, but no skin data.

**General sections** do not use these checks and make no claim about skin. For a customer who gave permission there are two exceptions: products they marked "Not interested" or rated 1 or 2 stars, and products **known** to contain a declared allergen, are hidden in every section that suggests something. Without permission the answers are not read at all, so general sections are the same as for a guest and can show such a product.

## 4. Possible products

| Source | Limit, with 300 products per customer |
|---|---|
| Approved face care for the skin type, most matching concerns and goals first | 150 |
| The 5 categories the customer uses most | 105 |
| The 3 brands the customer uses most | 45 |
| Popular | 60 |
| Bought together with what they liked | 30 |
| Highest store priority | 15 |
| Linked by an administrator to what they liked | 100 links |

Sources are joined without repeats and cut at 300. The number can be set from 50 to 500. Products already bought, in the cart, owned or rejected are not suggested again.

**Trade-off:** in a large catalogue a good product outside these lists is not seen. Sorting by matches in the database makes this unlikely for profile matches.

## 5. Interest from activity

Points of one product `p` for one customer:

```text
interest(p) = min(15, max over actions( points × 0.5 ^ (age in days ÷ half-life) ) + good rating)
```

| Action | Points | Half-life | Counted from |
|---|---|---|---|
| Bought and kept | 10 | 120 days | Completed orders |
| In the cart now | 7 | 30 | Cart |
| On the wishlist now | 6 | 30 | Wishlist |
| Rated 4 or 5 stars | 5, added on top | 120 | Reviews |
| Viewed in 2 or more visits | 3 | 14 | Events |
| Opened from search results | 2 | 14 | Events |
| Viewed once | 1 | 14 | Events |

- **Only the strongest action counts.** Viewing, saving and buying one product is one interest, so no action can pile up. Only a good rating adds something new.
- Several openings within the same half hour are one visit.
- Removing a product from the cart or wishlist ends that signal.
- Cancelled, refunded and returned items do not count, and are never read as dislike.
- "Not interested" (180 days) or a rating of 1 or 2 stars sets the interest to 0 and hides that product. Its category and brand lose up to 4 points, halved every 30 days. A group never goes below 0, so nothing else is hidden.
- Points become a value from 0 to 1: `n(x) = 1 − e^(−x/10)`. Each further point adds less.

**Example.** Today is day 0.

| Product | Activity | Points | n |
|---|---|---|---|
| A | Bought 60 days ago, on the wishlist 70 days ago, viewed often, 5 stars 50 days ago | 10 × 0.5^(60/120) + 5 × 0.5^(50/120) = 7.07 + 3.75 = **10.82** | 0.66 |
| B | On the wishlist 15 days ago, 3 visits, last one yesterday | max(6 × 0.5^(15/30), 3 × 0.5^(1/14)) = **4.24** | 0.35 |
| C | "Not interested" 10 days ago | 0, and −4 × 0.5^(10/30) = **−3.17** for its category | 0 |

If all three share a category, its value is n(10.82 + 4.24 − 3.17) = **0.70**.

## 6. Similarity

Compares what is known about the first product with the second:

| Category | Routine step | Concerns | Price | Brand | Skin types | Goals |
|---|---|---|---|---|---|---|
| 35 | 20 | 15 | 10 | 10 | 5 | 5 |

- Lists give the share of common entries. Price gives the lower divided by the higher price. Step and brand give 0 or 1.
- What is unknown about the first product is left out and the rest is scaled to 1. What is unknown only about the second earns nothing.
- **Ingredients are not compared**, because most lists are not verified.
- Below 0.3, products are not called similar.

**Example.** A serum compared with another serum of the same category, step and skin type, one of two concerns shared, another brand, 80 instead of 100 SAR: (35 + 20 + 7.5 + 8 + 0 + 5) ÷ 95 = **0.79**. Compared with a cleanser of the same brand for 40 SAR: (4 + 10) ÷ 95 = **0.15**, not similar.

**Substitute or not:** with both routine steps known, the step decides. Otherwise a common category does. A cleanser never appears as "similar" to a serum.

## 7. Ranking

Every signal is a value from 0 to 1.

| Signal | Share | Value |
|---|---|---|
| Profile | 35 | Skin type 45, concerns 35, goals 20, only for approved face care. Questions the customer did not answer are left out. A product approved for one or two skin types gets the full 45, for more types 80 % of it, for all types 60 % |
| Similarity | 25 | Highest of: similarity to a product they liked × n(interest). A link made by an administrator counts as 1 |
| Activity | 20 | 0.6 × category + 0.4 × brand |
| Popularity | 10 | See [popularity](#9-popularity) |
| Store priority | 10, never more | Priority of the product ÷ 100 |

`score = Σ share × value`, from 0 to 100. Ties are decided by the product ID.

**Missing signals.** If the *customer* has no profile or no activity, that share is divided among the other signals in proportion. **Store priority never takes part**: it keeps its 10. If something is unknown about one *product*, that signal is 0 for it.

| Shares used | Profile | Similarity | Activity | Popularity | Priority |
|---|---|---|---|---|---|
| Everything known | 35 | 25 | 20 | 10 | 10 |
| Profile only | 70 | 0 | 0 | 20 | 10 |
| Activity only | 0 | 40.9 | 32.7 | 16.4 | 10 |

**Example.** X suits the customer; Y is popular and has the highest priority.

| | Profile | Similarity | Activity | Popularity | Priority | Everything known | Profile only |
|---|---|---|---|---|---|---|---|
| X | 0.86 | 0.5 | 0.4 | 0.3 | 0 | **53.6** | **66.2** |
| Y | 0.4 | 0.2 | 0.4 | 0.9 | 1 | 46.0 | 56.0 |

A product with popularity or priority alone is not called personal and is not ranked.

**Variety:** at most 40 % of a section from one brand and 50 % from one category, while others are available.

**Scores are internal.** Customers get reasons, such as "Meant for your skin type". The trial run shows scores to administrators.

## 8. Sections

| Section | Content | Based on |
|---|---|---|
| `FOR_YOU` Recommended for you | §2 to §7 | Personal, or a named substitute |
| `SIMILAR` Similar products | Links by administrators first, then substitutes by similarity | The product |
| `COMPLEMENTARY` Goes with this product | Only links by administrators. A note says that joint use was not checked | The product |
| `BOUGHT_TOGETHER` | §10, with the same note | Completed orders |
| `ALSO_LIKE` You may also like | Same brand, neighbouring categories or common concerns, **never substitutes**. Personal order if allowed | The product or personal |
| `COMPLETE_ROUTINE` | Missing products of the current routine, and one for each empty **required** step, chosen by the routine module | The routine |
| `ROUTINE_PRODUCTS` | Products of the current routine, marked as owned or not | The routine |
| `BUY_AGAIN` | Bought and kept, still on sale, not in the cart and not rejected, most recent first. Nothing is said about being used up | Own orders |
| `RECENTLY_VIEWED` | Last views, newest first, at most 20 | Own views |
| `POPULAR` | §9 | Completed orders |

- A product appears once per page, in the first section that has it. The customer's own lists are an exception.
- "Goes with this" and "bought together" leave out pairs that an approved rule forbids in one routine.
- Routine sections need a routine that is active and up to date. One under review, or older than the customer's answers, gives none.

## 9. Popularity

```text
score = 0.7 × ln(1 + orders) ÷ ln(1 + most orders of any product)
      + 0.3 × (average × ratings + 3.5 × 5) ÷ (ratings + 5) ÷ 5
```

- Orders of the last 90 days that were completed and in which the product was kept. Orders are counted, not units.
- Five average ratings of 3.5 are added, so one review changes little.
- A product that was never sold is not "popular", whatever its rating.

**Example**, most orders 200: 50 orders and 4.6 stars from 40 ratings gives **0.79**. One order and one 5-star rating gives **0.32**.

### Completed purchases

One definition is used for popularity, "bought together", "buy again" and the sales counter (`purchase-evidence.ts`):

- **Counts:** items of orders that were delivered or collected.
- **Does not count:** open and cancelled orders, orders refunded or returned as a whole, and single items refunded, exchanged or sent back.

### The sales counter

`products.purchase_count` is calculated from these orders and corrected where it differs. Repeating the calculation gives the same number, so an order can never count twice. The first run fills it for all past orders. `updated_at` and all ERP times stay as they are.

## 10. Bought together

For two products in completed orders of the last 365 days:

```text
confidence(A→B) = orders with both ÷ orders with A
lift            = orders with both × all orders ÷ (orders with A × orders with B)
```

- Shown with at least **5 orders**, **3 customers** and a lift of **1.2**. Highest confidence first.
- Orders with more than 30 products are left out, because they connect everything with everything.
- Pairs seen once are not stored. At most 20 are kept per product.
- Without enough evidence there is no section and no substitute.

**Example.** 200 orders; 40 with A, 20 with B, 10 with both. Confidence A→B 0.25, B→A 0.5, lift 10 × 200 ÷ (40 × 20) = **2.5**.

## 11. Events and usage

Nothing at all is stored while the feature is not released.

| Stored | When |
|---|---|
| `PRODUCT_VIEW`, `SEARCH_OPEN` | Customer with permission for activity. One per product and half hour, at most 300 a day |
| `NOT_INTERESTED` | Customer with permission for activity |
| `IMPRESSION`, `CLICK` | Every visitor, once per section shown and once per product opened. Without permission they are stored without a customer |
| `CART_ADD` | Customer with permission, when they clicked the product in a section at most 24 hours earlier |

- Each row's ID is made from what happened, so repeated requests store nothing new.
- An impression or click needs the signed `contextId` of the section. It works for the same viewer and the products shown, for 24 hours.
- **Purchases** are linked when an order was placed at most 7 days after a click on the same product. The last click counts, on its day.
- **Limits of this:** a purchase after a click does not prove the click was the reason. Clicks of guests cannot be linked to orders. Blocked requests are missing.

## 12. Background calculation

Every 6 hours the job `RECOMMENDATION_REFRESH` calculates the sales counter, popularity, pairs, and the usage of the last 30 days. It starts with the server, also while the feature is off.

- Everything is calculated from the source again. A run that is repeated or interrupted does no harm.
- After an error the earlier numbers stay in use, and it tries again after 30 minutes.
- One read may take at most 2 minutes.
- Limits for "bought together" are applied when reading, so a change of the setting works at once. A new popularity period needs a refresh.

## 13. Known limits

- The weights are proposals and were not tested on customers.
- New products without sales or links appear mainly through the profile, categories and "newest".
- The engine cannot notice wrong product data.
