# Phase 03 — Routine engine specification

For developers and reviewers. Describes engine `rules-v1` and structure version 1, as built. Code: `backend/src/modules/skin-routine/`.

The engine uses fixed rules and approved data. It uses no AI, no random choice and no outside service. The same answers and the same data always give the same routine. Customers see it as "My Skin Routine / روتين العناية ببشرتي".

## 1. How a routine is made

| Stage | What it does | Code |
|---|---|---|
| 0. Readiness | Decides whether anything may be chosen for this customer | `blockReasons` |
| 1. Hard filters | Removes products. A removed product cannot come back through a score | `exclusionReasons` |
| 2. Scoring | Orders the products that are left | `scoreCandidate` |
| 3. Assembly | Picks a combination in which every pair is allowed and the budget holds | `assembleRoutine` |

The stages are pure functions without database or clock. `RoutinePlanner` reads the data for them. Customers and the dashboard's trial run use the same planner.

## 2. Structure (template)

The structure holds the steps, their order and their wording. It never holds usage instructions; those come from the approved product. Every change makes a new version, and a routine keeps the version it was made with.

Version 1:

| Step | Morning | Evening | Basic | Complete | Under 18 or unknown age |
|---|---|---|---|---|---|
| Cleanser | 1 | 1 | Required | Required | Yes |
| Toner | 2 | 2 | – | Optional | No |
| Serum | 3 | 3 | – | Optional | No |
| Moisturizer | 4 | 4 | Required | Required | Yes |
| Sunscreen | 5 | – | Required | Required | Yes |

Rules checked before a version can be saved:

- Cleansing comes first and sunscreen last.
- Core steps stay required, so a missing product shows as an empty step with a reason.
- Only core steps may be offered to customers under 18 or of unknown age.
- At most 8 steps per period, 6 of them required.
- A complete routine never has fewer steps than a basic one.

A customer gets the complete routine only after choosing it. Without a choice, and in general care, it is the basic one.

## 3. Readiness

| Reason | When |
|---|---|
| `NO_PROFILE` | No saved answers |
| `PERSONALIZATION_NOT_ALLOWED` | Suggestions are not allowed. The answers are not looked at any further |
| `PROFILE_INCOMPLETE` | A required answer is missing |
| `ALLERGY_INFORMATION_INSUFFICIENT` | Allergy "not sure", or an ingredient that is not in the list |

Nothing is saved in these cases, and an earlier routine stays as it is.

## 4. Hard filters

A product must pass all of them.

| Filter | Passes only when |
|---|---|
| On sale | Active and not deleted |
| Meant for routines | Face skincare, allowed in routines, its step is switched on |
| Complete information | All safety fields are filled in and the usage is valid |
| Approved | Approved, and unchanged since then |
| Allergens | No declared allergen in the ingredients **or** in "may contain" |
| Skin type | Approved for the customer's type, with no rule against it. "Not sure": approved for **every** active skin type |
| Sensitive skin | Marked suitable, unless the customer said their skin **rarely** reacts |
| General care | For customers under 18 or of unknown age: marked "Gentle general care: suitable". Unknown is not enough |
| Stock | In stock, or already owned |
| Step and time | Approved for this step and this half of the day |
| Frequency | Required steps need a product for daily use. A product with a limit is used in one step only |

Owned products pass the same filters. Only price and stock do not apply to them.

## 5. Compatibility

- Every two different products in a routine need an approved rule that allows them together. **No rule means not used together.**
- `BLOCK` prevents the combination. `WARN` allows it and shows the rule's text to the customer.
- Products used in the same half of the day need a rule for the same period. For products half a day apart, a rule for the same routine applies; without one, a rule that allows them side by side is enough.

**Consequence for the store:** without approved rules, most routines stay partly empty. How many rules are needed depends on the ingredients. See the [guide](PHASE_03_ADMIN_AND_STOREFRONT_GUIDE.md#before-customers-can-get-a-routine).

## 6. Scoring

The score only orders products that passed every filter. It is stored nowhere and never shown to customers, because it says nothing about effectiveness. Administrators see it in the trial run.

| Signal | Weight | Value from 0 to 1 |
|---|---|---|
| Skin type | 30 | 1 for a product meant for one or two skin types, 0.8 for more, 0.6 for all. No value when the customer's type is unknown |
| Concerns | 25 | Matching concerns ÷ the customer's concerns; × 0.9 for a product tagged with more than four |
| Ingredients | 20 | Only approved rules between an ingredient and the customer's skin type: 1 when all allow, 0 when one warns. No value without a rule |
| Preferences | 10 | Matching goals ÷ the customer's goals |
| Budget | 10 | 1 − price ÷ budget, not below 0; 1 for an owned product. No value without a budget |
| Priority | 5 | The administrator's priority ÷ 100 |

```text
score = 30·skinType + 25·concerns + 20·ingredients + 10·preferences + 10·budget + 5·priority
```

**A signal without verified data adds nothing, and its weight is not given to the others.** A product with little data therefore never looks better than it is.

### Worked examples

Customer: oily skin, two concerns, one goal, budget 200 SAR.

| | A: focused product | B: product for everyone |
|---|---|---|
| Skin type | Meant for oily skin: 1 → 30 | All types: 0.6 → 18 |
| Concerns | 1 of 2: 0.5 → 12.5 | None: 0 |
| Ingredients | Approved positive rule: 1 → 20 | No rule: – |
| Preferences | Goal matches: 1 → 10 | No match: 0 |
| Budget | 50 SAR: 0.75 → 7.5 | 200 SAR: 0 |
| Priority | 40: 0.4 → 2 | 0 |
| **Score** | **82** | **18** |

Example A is an automated test. A second one confirms the 18 points of a product with no other verified data. Texture, fragrance and product style have no approved product data yet. They are not scored, and the customer is told so.

## 7. Choosing the combination

Required steps are searched together. A combination is better when it, in this order:

1. fills more steps;
2. needs fewer warnings;
3. uses more products the customer already uses;
4. has a higher total score;
5. uses fewer different products;
6. costs less.

Optional steps are added afterwards, one at a time, and only when a product matches a concern or goal or is already in use. They can never take the place or the budget of a required step. Remaining ties are decided by price, then by product ID.

**Bounds.** At most 150 approved products per step are read, those with the highest priority first. The search looks at a shortlist per step: the 5 best, 3 already in use, the 2 cheapest and the 3 that fit most other steps. It stops at 200,000 steps. A test with 60 products per step stays inside this limit. For small catalogues, 150 random cases were compared with a full search and gave the same result.

A combination outside the shortlist can be missed. The result is still safe, because the filters, rules and budget apply to whatever is chosen.

## 8. Budget

- It covers everything to buy for the routine, each product once. Owned products cost nothing.
- It is never exceeded. When a required step does not fit, it stays empty with `BUDGET_LIMIT`.
- Prices are those of the store at that moment. The cart decides what is charged.

## 9. Results

| Outcome | Meaning | Saved |
|---|---|---|
| `COMPLETE` | Every required step has a product | Yes |
| `PARTIAL` | At least one product; every empty step has a reason | Yes |
| `NO_ELIGIBLE_PRODUCTS` | Nothing passed | No |
| `BLOCKED` | The customer is not ready, see section 3 | No |

Reasons for an empty step: `NO_APPROVED_PRODUCT`, `NO_SUITABLE_PRODUCT`, `GENERAL_CARE_RESTRICTION`, `OUT_OF_STOCK`, `PRODUCTS_NOT_COMPATIBLE`, `COMPATIBILITY_NOT_CONFIRMED`, `BUDGET_LIMIT`.

## 10. Saved routines

- A customer has at most one active routine. The database enforces it.
- A new routine, a swap or an earlier routine used again replaces the active one. **Earlier routines are never changed.**
- Every step keeps a copy of the approved instructions, warnings, price and versions of that moment. Answers and scores are not copied.

Each time the active routine is read, it is checked against today's data:

| State | When | Effect |
|---|---|---|
| `CURRENT` | Everything still holds | – |
| `OUTDATED` | Products still pass, but the answers or the structure changed | A new routine is offered |
| `NEEDS_REVIEW` | A product, a combination or the customer no longer passes, or a product was approved again after a safety change | Instructions hidden; no cart, no reminders |
| `ARCHIVED` | Not active | Shown as history |

Warnings stay visible in every state. Price and stock never change the state.

### Simultaneous changes

Saving locks the customer first, then checks again that the answers, permission, owned products, structure and approvals are those the choice was based on. If not, it chooses again, at most three times, then answers 409.

## 11. Other products for a step

The rest of the routine stays, and every filter, pair rule and the budget apply again. Products an administrator linked as similar come first, then the usual order, at most 10. When the same product is used in the morning and evening, the customer can replace it in both.

Nothing is offered after the answers changed, because the rest of the routine was chosen for the earlier ones. A new routine is needed first.

## 12. Times, days and reminders

The brief's section on scheduling arrived incomplete. The cautious reading was used: **the system chooses no days and turns no reminder on.**

| Frequency | Days the customer may choose |
|---|---|
| Daily | Always every day |
| Every other day | No two days in a row, Saturday and Sunday included |
| Weekly limit | Up to the approved number |
| As needed | None |

- Reminders need a time and a time zone, and follow daylight saving.
- The text is general: "It is time for your morning routine". It names no product and nothing about the skin.
- One per routine, period and day. Later than one hour is skipped.
- None is sent when nothing is due that day, the routine needs review, or suggestions were turned off.

## 13. Limits

| Limit | Value |
|---|---|
| New routines and swaps together, per customer | 30 in 24 hours |
| Other products shown | 10 |
| Attempts after a simultaneous change | 3 |

## 14. Known limits of the engine

- The store has no product variants. A size or shade is its own product.
- An ingredient list is only as good as what was entered and approved. INBUCO sends none.
- Texture, fragrance and product style cannot be checked.
- When no combination fills every step, the reason shown is the most useful one, not every reason.
- The weights and the values in section 6 are proposals. They were not tested on customers.
