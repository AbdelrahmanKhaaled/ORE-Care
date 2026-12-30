# Phase 03 — Catalogue and release readiness

For the project owner, store administrators and the technical team. Written on 29 December 2026 during Phase 04, because this document was missing from the Phase 03 delivery. The other Phase 03 documents keep their original results.

**The skin routine is built and switched off. It is not ready for customers**, because no real product data has been approved and the conditions [below](#release-conditions) are open.

## What the routine needs from the catalogue

The routine uses only products whose data is complete and approved. An empty step is shown as empty, never filled with an unchecked product.

| For each product | Without it |
|---|---|
| Classified as face skincare, with a routine step and times of use | Not considered |
| Suitable skin types | Not used for the other types. A customer who is not sure of their type gets only products approved for all types |
| Complete ingredient list and a declaration about allergens | Not used in any routine |
| Suitability for sensitive skin | Not used for skin that reacts often, or when the customer is not sure |
| "Gentle general care" | Not used for customers under 18 or of unknown age |
| Instructions in Arabic and English, how often it may be used, restrictions and their warnings | Not used in any routine |
| Approval of the current version | Not used. A later change of a safety field ends the approval |
| Active, priced and in stock | Not chosen, unless the customer already owns it |

**Rules between products are needed as well.** Two different products are placed in one routine only when an approved rule allows it. No rule means no.

### Smallest useful catalogue

| Goal | Needed |
|---|---|
| One complete basic routine for one skin type | 1 cleanser, 1 moisturizer and 1 sunscreen for daily use, approved for that type, and approved rules for the 3 pairs |
| Every skin type covered | The same for each type. Products approved for several types reduce the number |
| Customers with sensitive skin | The same three, confirmed for sensitive skin |
| Under 18 or unknown age | The same three, confirmed for general care |
| Other products to choose from | At least 2 per step, better 3 or more, with rules for each combination |

## Checking the coverage

**Skin Intelligence → Skin routine** in the dashboard now shows a coverage card. It counts products only and reads no customer data.

| Shown | Meaning | Aim |
|---|---|---|
| Approved, per step | Products with complete and approved information | At least 1 in each required step, better 3 |
| In stock | Of these, how many can be chosen today | As above |
| Sensitive skin, general care | Of these, how many are confirmed for each group | At least 1 per required step |
| "Missing", per skin type | Core steps without a suitable product in stock: these customers would get a partly empty routine | None |
| Combinations of core products | Allowed, allowed with a warning, blocked, or without a rule | Few without a rule |

It compares up to 150 products per step and up to 40 per step for combinations, and says when it stopped there.

**State today:** the numbers for the real catalogue are unknown. No real product data was entered or read in any phase. All results so far use made-up products. Open the card after the first approvals.

### Order of work

1. Choose about 10 to 20 best-selling face products that cover the three required steps.
2. Have a qualified person complete and confirm their data.
3. Approve them, add the rules between them, and approve the rules.
4. Check the coverage card, then use **Try it out** for each skin type, for sensitive skin and for a customer under 18.
5. Continue with the next products.

## The switch

The server setting `SKIN_ROUTINE_ENABLED` is `false` unless someone sets it to `true`. While it is off:

- every customer request for routines answers 403 `FEATURE_NOT_AVAILABLE`, whichever app sends it. Only deleting a routine keeps working;
- the storefront hides the menu entries, and the page says that the feature is not available yet;
- reminders are not sent, even if some were planned earlier;
- the dashboard works fully, so everything can be prepared.

To release, set it to `true` on every server and restart them. To stop, set it back to `false`. Saved routines are kept.

## Release conditions

All are open. None can be decided by the software.

| Condition | Who decides | How to know it is met |
|---|---|---|
| Product data and rules approved | Qualified person and administrators | No missing step in the coverage card for the skin types you serve |
| Data-use notice approved; it is a draft (`draft-2026-12-b`) | Owner with legal advice | Final text and version stored |
| Rule for under 18, unknown age and a guardian's consent approved | Owner with legal advice | Written decision |
| Wording about consent of older customers and retention approved | Owner with legal advice | Written decision |
| Mobile app accepts empty values from Phase 02 | Mobile team | Tested on devices, before the backend is deployed |
| Arabic text reviewed | Native speaker | Sign-off |
| Banners and messages make no claim about AI or treatment | Content owner | Sign-off |
| Database change rehearsed on a recent copy of production | Technical team | Rehearsal report |
| Release authorised | Owner | Explicit approval |

The technical closure of Phase 03 is recorded in the [Phase 04 implementation report](../phase-04/PHASE_04_IMPLEMENTATION_REPORT.md#phase-03-closure).
