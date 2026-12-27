# Policy rule matrix

Source: `docs/references/order-lifecycle/ORE_Care_Policies_KSA_v1.1.docx` — "مسودة للمراجعة القانونية – الإصدار 1.1": a KSA
**legal-review draft**, not an approved policy ("يجب مراجعتها واعتمادها من مستشار قانوني سعودي مرخص قبل النشر"). Bracketed
values are placeholders to be completed by management. Engine: `backend/src/modules/after-sales/after-sales-policy.ts`,
version `KSA-v1.1-draft`, override through app setting `after_sales.policy` (validated; invalid → defaults).

Legend — **Status**: VERIFIED (unambiguous + already enforced), DRAFT (placeholder value), CONFLICT, UNDETERMINABLE (data missing).
**Engine**: what the code does today.

| § | Operation | Order state / fulfilment / payment | Window & anchor | Restrictions / evidence | Financial consequence | Status | Engine |
|---|---|---|---|---|---|---|---|
| 1.1 | Withdrawal (change of mind) | Received (DELIVERED / PICKED_UP), paid | **3 days** from receipt (`received_at`) | product unused | refund of product + its VAT (1.6) | CONFLICT (with 1.2) | REQUIRES_MANUAL_REVIEW |
| 1.2 | Return request conditions | Received | request within **2 days** of receipt | original condition, packaging, seals | — | CONFLICT (2 vs 3 days) | REQUIRES_MANUAL_REVIEW (both candidate deadlines shown) |
| 1.2 | Personal hygiene & skin-care exclusion | any | — | "لا يُقبل إرجاع المنتج" — covers essentially the whole catalogue; no product classification field exists | no change-of-mind return | CONFLICT (with 1.1 statutory right) / UNDETERMINABLE | flag `PERSONAL_CARE_EXCLUSION_TO_CONFIRM`, admin decides |
| 1.3 | Defective / damaged / non-conforming / wrong item | Received | report within **[24] h** of receipt (a request, "without prejudice to statutory rights") | photos | replacement or **full** refund; store pays shipping both ways | DRAFT (placeholder) | ELIGIBLE ≤ 24 h, REQUIRES_MANUAL_REVIEW after (never rejected); evidence REQUIRED on the new API, flagged on the legacy endpoint |
| 1.4 | Excluded products (customized, regulation exclusions) | any | — | no "customized" flag exists | — | UNDETERMINABLE | not enforced (documented) |
| 1.5 | Return shipping cost | — | — | — | change of mind: customer pays; defect / our error: store pays | VERIFIED (existing `shippingBearerFor`) | recorded on legacy returns; fee refundability for refund requests = decision |
| 1.6 | Refund timing | after receipt + inspection of the returned product | **[15] days** | — | e-payment → original method; COD → [IBAN / e-wallet]; includes product VAT | DRAFT | `refund_due_at` SLA indicator; COD payout = existing manual encrypted IBAN/e-wallet workflow |
| 1.7 | Exchange | Received | **7 days** from receipt, "with the conditions above" | same as 1.2 | price differences calculated | VERIFIED value / CONFLICT via 1.2 | ELIGIBLE ≤ 7 days (REVIEW after; ENFORCE configurable); difference recorded, settled manually |
| 3.4 | Order data correction | before shipping | within **24 h** of sending the order | — | — | VERIFIED | REQUIRES_MANUAL_REVIEW via customer service (no self-service edit) |
| 3.6 / 5.5 | COD refusal | — | — | repeated refusal may disable COD | — | DRAFT, not implemented | `RETURNED_BY_RECIPIENT` tracked as exception only |
| 4.2 | Preparation 1–2 / delivery 1–7 business days | — | estimates | — | — | DRAFT | not used: only the carrier's own `expectedDeliveryDate` is shown |
| 4.3 / 5.3 | Delay cancellation | not delivered | > **21 days** from contract date (confirmation) **or** agreed delivery date | unless force majeure | full refund of what was paid | VERIFIED value / anchor + force majeure need decision | delay > 21 days from confirmation → REQUIRES_MANUAL_REVIEW request (type CANCELLATION) |
| 4.4 | Shipping fees by city / weight; free above [X] | — | — | — | — | DRAFT | **ignored on purpose**: dynamic shipping settings (20 SAR / 150 SAR) stay authoritative |
| 4.5 | Inspect on receipt, 2–3 delivery attempts | — | — | — | — | DRAFT | carrier `POSTPONED_DELIVERY` shown to the customer |
| 4.6 | Lost / damaged in transit | — | — | — | reship or full refund at customer's choice | VERIFIED intent, no carrier status | admin exception path + after-sales |
| 5.1 | Cancellation before handover | PENDING / CONFIRMED / PREPARING, **not handed over** | until physical handover | — | free; refund paid amount in **[_7_] business days** | VERIFIED / DRAFT (days) | ELIGIBLE (self-service); a created package is cancelled at the carrier first |
| 5.2 | After shipping | OUT_FOR_DELIVERY or handed over | — | — | use the return right | VERIFIED | INELIGIBLE (409 `ORDER_HANDED_TO_CARRIER` / `ORDER_LEFT_THE_STORE`) |
| 5.4 | Store cancellation grounds | before handover | — | product unavailable, price/data error, fraud, unreachable | full refund of any paid amount | VERIFIED | admin reason codes (required) |
| 6.5 | Contract concluded on confirmation message | — | — | — | — | VERIFIED | confirmation time = delay anchor |

Additional operational requirements found in the document: VAT-inclusive prices and shipping shown before checkout (3.2 —
existing), tracking number and status sent by message / account (4.5 — tracking API + notifications), Arabic version prevails (6.10).

## Time anchors used

Receipt-based windows (1.1, 1.2, 1.3, 1.7) use `orders.received_at` (verified delivery, admin delivery, customer-declared
receipt, pickup collection). Historical orders without it use the really recorded delivery / collection / legacy completion
time, labelled `receipt.source` in the eligibility response; with nothing recorded → manual review. `updated_at` and the
automatic completion time are **never** used, so the 24-hour completion delay cannot shorten any window.

## Reason codes

`CHANGE_OF_MIND` (1.1/1.2), `DEFECTIVE`, `DAMAGED`, `WRONG_ITEM` (1.3) — the existing `ReturnReason` enum. Cancellation:
`CUSTOMER_REQUEST` (5.1), `LATE_DELIVERY` (5.3), `PRODUCT_UNAVAILABLE`, `PRICE_OR_DATA_ERROR`, `SUSPECTED_FRAUD`, `CUSTOMER_UNREACHABLE` (5.4).
No `OTHER` code exists, so no "meaningful note for OTHER" rule applies (a reason may be flagged `requiresNote` later).
