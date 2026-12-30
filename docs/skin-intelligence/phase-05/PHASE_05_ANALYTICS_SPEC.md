# Phase 05 — Analytics specification

For whoever reads, checks or changes the numbers on the Skin Intelligence pages.

## Principles

- **A number is counted from something that was really stored.** What was never recorded is shown as not available, not estimated.
- **Nothing before the recording started is filled in.** Those days are empty, not zero.
- **Totals only.** No screen, answer of the API or file names a customer or shows an answer or an allergy.
- **"After a click" is not "because of".** The figures cannot show that a recommendation caused a purchase.
- All days are **UTC days**. In Riyadh and Cairo summer time a day starts at 03:00.

## Where the numbers come from

| Source | Kind | Exact? | Starts |
|---|---|---|---|
| `products`, `product_intelligence`, `compatibility_rules` | State now | Yes | – |
| `routines`, `routine_steps` | Saved routines that still exist | Yes, see [limits](#limits) | First routine made by the engine |
| `skin_questionnaire_responses`, `skin_profiles`, consents | Saved answers that still exist | Yes, the same limit | First questionnaire of the new form |
| `recommendation_sections_daily`, `recommendation_metrics_daily` | Calculated every six hours from `recommendation_events` and orders | Yes, for what was sent by the shop | First recorded section |
| `skin_intelligence_counters_daily` | Counted while requests are answered | **Approximately.** A server that is killed loses up to 10 seconds | Deployment of Phase 05 |

## Overview: the catalogue now

Counted when the page is opened. Deleted products are left out. A period does not apply. Each number opens the product list with the matching filter and the same length.

| Number | Definition |
|---|---|
| Products | All that are not deleted |
| Classified | Has a care class |
| Complete information | No required field is missing |
| Waiting for review, approved, needs revision | Review state. Products without any entry count as draft |
| Approval outdated | Was approved, then withdrawn by the system because the ERP, a shared list or an edit changed it, and is not approved again |
| Usable in routines | On sale, face care, switched on, approved, complete, and its step is active |
| Allowed in recommendations | On sale and not switched off. **Personal** suggestions also need the approval |
| Ingredients missing | No entry, or no complete ingredient list |
| Without a compatibility rule | Face product on sale with ingredients, none of which an approved rule names, directly or through a group |

## Recommendations

### Events

| Event | Recorded when |
|---|---|
| Section view (`IMPRESSION`) | At least part of a section became visible in the shop. Once per answer of the API |
| Click (`CLICK`) | A product of that section was opened. Once per product and answer |
| Cart addition (`CART_ADD`) | The customer added a product to the cart within **24 hours** after opening it in a section. Recorded by the server |

- **Who appears:** views and clicks are counted for every visitor. They carry a customer only for adults who agreed to the current notice. Everything after a click needs that link, so **cart additions and orders are known only for those customers**. The rates for them are therefore too low for the shop as a whole.
- While `PERSONALIZED_RECOMMENDATIONS_ENABLED` is off, the shop sends no events.

### Figures

| Figure | Formula | Denominator |
|---|---|---|
| `views` | Section views | |
| `clickedViews` | Different section answers with at least one click | |
| `clicks` | Products opened | |
| `productImpressions` | Products in the sections seen | |
| `viewClickRate` | `clickedViews / views` | Sections seen |
| `productClickRate` | `clicks / productImpressions` | Products shown |
| `cartAdds` | Cart additions after a click | |
| `cartAddRate` | `cartAdds / clicks` | Products opened, by everyone |
| `orders` | Different orders with at least one attributed line | |
| `items`, `units` | Attributed order lines, and units kept in them | |
| `revenue` | Unit price × units kept, in SAR | |

A rate without a denominator is `null`, never 0 %. A click counts on its own day; when the view was the day before, a day's rate can pass 100 %. Periods of a week or more are more reliable.

### Attribution

- An order line belongs to the **last click** by the same customer on the **same product**, in any section, at most **7 days** before the order was placed.
- So a line counts for one section only, and only once. An order with lines from two sections appears under both, and once in the total. **Orders per section must not be added up; lines, units and value may.**
- Only **completed and kept** units count: delivered or collected, minus units that were refunded, exchanged or returned. Cancelled orders never count.
- `revenue` is before discounts on the whole order and without shipping. It is not accounting revenue.
- In the section figures an order belongs to the day it was **placed**. In the product table, purchases belong to the day of the **click**, and count orders, not units.

### Personal or general

`PERSONAL`: chosen for this customer. `GENERAL`: the same for everyone, including a general list shown in place of a personal one. `UNKNOWN`: recorded before Phase 05.

### How "Recommended for you" was answered

| Figure | Definition |
|---|---|
| Requests | Every time the API was asked for this section |
| Personal | Answered with a personal list |
| General list instead (`general`) | Too few products suited the customer, or the visitor was not signed in or had no permission |
| `generalShare` | `general / (personal + general)` |
| Left out | Nothing could be shown |
| Products left out, by reason | Once per request, product and reason. These are decisions about products, not a number of customers |

An answer of the API is not proof that somebody saw it. For that, use section views.

### Data behind the sections

| Figure | Definition |
|---|---|
| Completed sales | Products on sale with at least one completed order |
| Bought together | Products on sale with a partner that reaches the limits in the settings (by default 5 orders, 3 customers, 1.2 times chance), and their share of the products on sale |
| "Not interested" | Given in the period and still stored |

## Routines

| Figure | Formula or definition | Source |
|---|---|---|
| Requests (`attempts`) | All requests for a new routine, without repetitions of the same request by the app | Counter |
| Success rate | `(COMPLETE + PARTIAL) / attempts` | Counter |
| Refused because | Reasons why products were not even looked at. A request can have two | Counter |
| Generated (`made`) | Saved by a request for a routine | Routines |
| Of these, new for the same customer (`regenerated`) | Replaced an earlier routine | Routines |
| A product was replaced (`replacements`) | Saved by swapping one product | Routines |
| Complete, partly filled | All required steps have a product, or not | Routines |
| Required steps with a product (`filledShare`) | `filled required steps / required steps`, for morning and evening | Routine steps |
| Products added to the cart | Units of one, added from a routine | Counter |
| Reminders | Runs of reminder tasks by outcome | Counter |
| Must be checked again | Active routines whose products, profile, structure or permission changed. Several reasons are possible | State now |

## Questionnaire

| Figure | Definition |
|---|---|
| Saved questionnaires | Submissions of the new form in the period |
| Customers, first questionnaire | Different customers, and those without an earlier submission |
| Later changes | Submissions minus first questionnaires |
| Everything a routine needs | Age, skin type, sensitivity, concerns and allergies are answered. "Not sure" and "none" are answers |
| Version, unanswered questions, permission | Current profiles |

**Not available:** how many opened the questionnaire, how many of them finished, and where they stopped. None of this is recorded. Recording it would mean more tracking, which is the owner's decision.

## Privacy

| Rule | How |
|---|---|
| Small groups | A count of 1 to 9 customers is shown as "fewer than 10". If only one count is hidden, the next smallest is hidden too, so it cannot be worked out from the total |
| Few profiles | With 1 to 9 profiles in all, every group is hidden |
| Answers | How many customers have a certain concern, allergy, skin type or age is never offered |
| Minors and unknown age | Nothing they do is linked to them, so they are in no figure that follows a click |
| Deletion | Deleting skin data removes the customer's events, answers and routines. Sections of the last 30 days are calculated again without them. Totals of older days stay; they hold no customer |
| Health page | Tasks are listed without their content |

The table of saved routines and submissions shows totals that can be small, such as "3 customers". They say that a routine was made, not by whom or with which answers.

## Calculation

- **When:** every six hours, by one task that starts with the server; also **Update now** on the health page. After a failure it is tried again after 30 minutes, and the earlier numbers stay.
- **What:** the last 30 days are calculated again each time, so returns and late deliveries correct them. **Older days are final.** A return after more than 30 days no longer changes them.
- **Repeating is safe:** a day is replaced, not added to, and only when it differs. Two servers at once give the same result; a run whose server stopped can no longer write.
- **Lost totals** come back for days within the last 30, as long as the events exist.
- **Outdated** is shown when nothing was finished for 12.5 hours, which means two missed runs.

## Worked example

Made-up data, from the test "counts views, clicks and orders with exact denominators".

**Day 1**

| Time | Event |
|---|---|
| 12:00 | "Popular" is seen twice, once with products A, B, C and once with A, B. "Recommended for you" is seen once with A, C |
| 12:01 | Customer 1 opens A from the first "Popular" |
| 12:02 | Customer 1 opens B from the same section |
| 12:03 | Customer 1 opens A from "Recommended for you" |
| 12:04 | Customer 1 adds A to the cart |
| 12:05 | Customer 2 opens C from "Similar products" |

**Day 2:** customer 1 orders 2 × A at 10.50, 1 × B at 30 and 1 × C at 99.

| | Popular | For you | Similar | Total |
|---|---|---|---|---|
| Views | 2 | 1 | 0 | 3 |
| Views with a click | 1 | 1 | 1 | 3 |
| Clicks | 2 | 1 | 1 | 4 |
| Products shown | 5 | 2 | 0 | 7 |
| `viewClickRate` | 1/2 = 50 % | 1/1 = 100 % | none | 3/3 = 100 % |
| `productClickRate` | 2/5 = 40 % | 1/2 = 50 % | none | 4/7 = 57.14 % |
| `cartAddRate` | 0/2 = 0 % | 1/1 = 100 % | 0/1 = 0 % | 1/4 = 25 % |
| Orders | 1 | 1 | 0 | **1**, not 2 |
| Lines, units | 1, 1 | 1, 2 | 0, 0 | 2, 3 |
| Value | 30 | 21 | 0 | 51 |

- **A** belongs to "Recommended for you": that click was later.
- **C** is not counted: customer 1 never opened it.
- Then one unit of A is refunded: 2 units, value 40.50.
- Then the whole order is cancelled: 0 orders, value 0. The views stay.

The view-click rate of 100 % shows the effect of a click whose view was not received ("Similar"). It happens only with very small numbers.

## Limits

- Saved routines and questionnaires are counted from what still exists. **When customers delete their data, the past shrinks too.**
- Clicks and views depend on the browser. Blocked requests and visits without JavaScript are missing.
- The mobile app sends nothing until it is updated.
- "Must be checked again" leaves out reasons that depend on allergies and combinations; these are decided when the customer opens the routine.
- The totals per product and per section use different days for purchases, see above.
- The limits of 24 hours, 7 days and 10 customers are fixed in the code. Changing them would make earlier and later days incomparable.
