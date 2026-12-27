# Policy decisions required from ORE CARE (business and legal)

The draft (v1.1) cannot be applied automatically where it conflicts with itself or uses placeholders. Until each decision is
made, the engine routes the case to the **manual-review queue** (it never auto-rejects). Resolve a decision by updating the
`after_sales.policy` app setting (shape: `policyConfigSchema` in `after-sales-policy.ts`) **after** legal sign-off.

| # | Decision | Draft text | Today | Setting once decided |
|---|---|---|---|---|
| D1 | Change-of-mind return window: 2 or 3 days (or the statutory period confirmed by counsel) | 1.1 "3 أيام" vs 1.2 "خلال مدة الـ(2) يوم" vs 5.2 "3 أيام" | manual review, both candidate deadlines shown | `changeOfMind.windowDays`, `enforcement: ENFORCE` to reject expired requests |
| D2 | Personal-hygiene / skin-care exclusion: which products? (it covers nearly the whole catalogue and conflicts with 1.1) | 1.2 | admin confirms per request | `changeOfMind.personalCareExclusion` = OFF / REVIEW / ENFORCE (+ a product classification field would be needed for per-product enforcement) |
| D3 | Defect reporting window value ([24] h) and whether evidence is mandatory | 1.3 | 24 h request, late = review; evidence required on the new API | `defect.reportWithinHours`, `defect.evidenceRequired` |
| D4 | Refund processing period ([15] days) | 1.6 | SLA indicator | `refundSlaDays` |
| D5 | Cancellation refund period ([_7_] business days) and the business-day calendar (weekend, public holidays) | 5.1 | documented, not enforced | `cancellationRefundBusinessDays` (+ calendar decision) |
| D6 | COD refund channel: IBAN bank transfer and/or e-wallet; who executes; evidence | 1.6 "[تحويل بنكي … / محفظة إلكترونية]" | existing manual payout workflow (encrypted destination, audited reveal) | — |
| D7 | Are delivery fee and COD fee refundable on full returns / defect claims / delay cancellations? | 1.3 "full amount", 1.6 "product + VAT", 5.3 "full amount" | product value only for returns; delay cancellation = full paid amount | code change (fee allocation rule) |
| D8 | Delay anchor: contract date (confirmation) vs agreed delivery date; who decides force majeure | 4.3 / 5.3 | 21 days from confirmation → review | `delayCancellation.thresholdDays` (+ anchor rule) |
| D9 | Exchange "conditions above": does the 1.2 exclusion / 2-day limit apply to exchanges? | 1.7 | ≤ 7 days eligible, inspection decides | `exchange.windowDays`, `exchange.enforcement` |
| D10 | Price-difference settlement for exchanges (collect from customer / refund to customer, how) | 1.7 "تُحسب فروق الأسعار" | recorded, settled manually (`price-difference/settle`) | needs an authorized payment workflow |
| D11 | Customized products: do any exist? | 1.4 | not enforced | product flag needed |
| D12 | Pickup orders: may a customer cancel once READY_FOR_PICKUP? | 5.1 speaks of the shipping company only | refused in app (existing rule), customer service | code rule |
| D13 | COD refusal policy (disable COD after repeated refusals) | 3.6 / 5.5 | not implemented | — |
| D14 | Lost / damaged in transit remedy workflow (reship vs refund choice UI) | 4.6 | admin exception + after-sales | — |
| D15 | Is "delivered" proof of COD settlement, or must carrier remittance be reconciled before completion? | — | existing invariant kept: delivered → payment PAID; no settlement record | product decision; carrier remittance contract needed |
| D16 | Restock of resellable returned goods: who updates INBUCO stock (credit note / return document)? | — | resellable units recorded (`restock_quantity`), no local stock movement | INBUCO contract |
| D17 | Confirm the statutory periods in the E-Commerce Law implementing regulation with counsel before publishing any window | header note | — | — |
