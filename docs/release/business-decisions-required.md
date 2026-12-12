# Business decisions required before release

Source: `docs/legal/ORE_Care_Policies_KSA.docx` v1.1 (a legal **draft** "for legal review"; bracketed values are unfilled).
Nothing here is a reinterpretation: each row quotes the conflict as it exists and what the code does today.
Owner: **B** Business, **L** Legal, **O** Operations, **P** Provider.

## A. Policy conflicts and placeholders

| # | Decision needed (exact) | Current implementation | If left unresolved | Owner |
|---|---|---|---|---|
| 1 | Return window: 1.1 says right of withdrawal "3 days from receipt"; 1.2 says request within "(2) days"; 5.2 says "3 days". Defects: report within "[24] hours" (1.3). Which applies to which case? | **Not enforced.** `policyFlags.returnWindow = UNRESOLVED_POLICY_CONFLICT`; elapsed hours since delivery are stored for the reviewer (`returns.policy.ts`, `docs/api/returns.md`). Also 1.7: replacement "within 7 days". | Any return is accepted for review at any time after delivery; the reviewer applies the policy by hand. | L + B |
| 2 | Skin-care exclusion: 1.2 says skin-care / personal-hygiene products "are not accepted for return" while 1.1 grants withdrawal for any unused product and 1.3 allows defective returns. Does the exclusion cover unopened products? Defective ones? | Not decided by the system: `personalCareExclusion = ADMIN_MUST_CONFIRM` is stored for CHANGE_OF_MIND requests; defect claims are flagged `NOT_APPLICABLE_TO_DEFECT_CLAIMS`. The administrator confirms on approval. | Most of the catalogue could be excluded or none; reviewer decides case by case. | L + B |
| 3 | Refund deadline: "[15] days" after receiving and inspecting the return (1.6) vs "[_7_] business days" for cancellations (5.1); "[__] days" for failed online payments (3.5). Values are placeholders. | No deadline is enforced or displayed. | No SLA for customers or support. | B + O |
| 4 | Refund amount composition: 1.6 = product value + related VAT. Silent on delivery fee, COD fee, coupons, loyalty redemption, partial returns. 1.5: who pays return shipping. | Admin types the amount; validated only as `0 < amount <= paid`. | Inconsistent refunds; disputes. | B + L |
| 5 | COD payout channel: "[bank transfer to the customer's IBAN / e-wallet]" is unresolved. | Customer chooses IBAN or E-wallet; only length bounds are validated; destination stored until payout then cleared. | Cannot validate destinations or automate payout. | B + O |
| 6 | Evidence: 1.3 asks for photos for defects; no rule for other reasons, count, size, retention. | `evidence = NOT_COLLECTED`: the backend stores no photos or attachments. | Weak proof for defect claims. | B + O |
| 7 | Restock: when returned stock is sellable again (inspection result). | Return `restock` is an admin choice when marking `RETURNED`. | Inventory accuracy depends on staff discipline. | O |
| 8 | Loyalty: reversal of earned points / return of redeemed points on return or refund. | No loyalty effect on return/refund (verified by the lifecycle test). | Customers keep points for refunded orders. | B |
| 9 | Coupons: reuse or reversal when an order is returned/cancelled. | No coupon effect on return/refund. | Coupon exploitation or customer complaints. | B |
| 10 | Replacement/exchange: 1.7 allows exchange "within 7 days" with price differences; 1.3 allows replacement for defects. | `REPLACEMENT` resolution only moves `RETURNED -> COMPLETED` (no replacement order, no price difference); `REFUND` is implemented end to end. | Exchange requests need manual handling outside the system. | B + O |
| 11 | Pickup orders: how returns work when the customer collected in a branch (no courier). | Return requests exist; no return shipment is needed; the admin advances statuses manually. | Branch handling is undefined. | O |
| 12 | Logestechs return shipment contract (customer to store). | Disabled, answers 503. | Returns requiring courier pickup cannot be automated. | P |
| 13 | Late delivery: 4.3 cancel/refund after 21 days. | Not implemented as an automatic rule. | Manual handling only. | B |
| 14 | Retention period "[__] years", data-protection contacts, DPO, store/CR/VAT numbers, gateway name. | Legal pages are served as written; placeholders are shown as-is. | Cannot publish the policies. | L |

## B. Phase 9 engineering decisions (the safe default is implemented; each is reversible)

| # | Decision | Current implementation | If unresolved | Owner |
|---|---|---|---|---|
| 15 | May an administrator attest `SUCCEEDED` for an INBUCO `UNKNOWN` create/cancel? | Allowed with a mandatory note and one audit row; nothing is sent; `acceptedAt` records the attestation time. | Operators may mark success without proof. Alternative: allow only FAILED. | B + O |
| 16 | Platform-wide `PROCESSING` timeout? | None. Stale rows are listed with `ageSeconds` and an `olderThanMinutes` filter chosen by the caller; resolving needs `confirmNoInFlightRequest`. | Stuck rows wait for a human. | O |
| 17 | Stronger permission than `ORDERS_UPDATE_STATUS` for reconciliation? | Reuses `ORDERS_UPDATE_STATUS` (+ `ORDERS_VIEW` to list); the permission catalog was not changed. | Anyone who can update order status can reconcile. | B |
| 18 | Account deletion: which orders block deletion; open returns counted. | Reuses "current orders" + open returns (see `docs/api/account-deletion.md`). | Customers may be blocked longer or shorter than policy intends. | B + L |
| 19 | Payout destination at rest: no key-management service exists in the repository, so the destination is stored in plaintext in `refunds.payout_destination` until payout. It is never returned, audited, notified or logged and is cleared on success. | See `docs/deployment/backend-release-checklist.md` section 10. | Database access exposes pending destinations. Needs encryption at rest / KMS (deployment). | B + O |
