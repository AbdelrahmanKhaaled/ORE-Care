# External sandbox verification checklist (INBUCO and Logestechs)

Run only against the providers' **test/sandbox** environments with test credentials, an isolated ORE Care database (see `docs/release/production-migration-rehearsal.md`) and `ERP_RECONCILIATION_ENABLED=false`. No production credentials, no real customer data, no real payout. Tick each line, attach logs, and keep the answers in the release record.

## A. INBUCO (ERP)

### A1. Written clarifications required from INBUCO (blockers)
1. **Approval signal.** Is the `order.confirmed` notification the company's approval of an `order.created` that was `PROCESSED`? Is there any other event (approved/rejected/invoiced) we must treat as approval? Is `order.cancelled` the only rejection?
2. **`branchId` in `order.confirmed`.** Is it the same identifier space as `order.branch_id` we send in `order.created` (the branch `id` of `GET /storefront/branches`)? Can it legitimately differ from the branch we sent (e.g. the company fulfils from another branch)? Until answered we only store it.
3. **Delivery / redelivery.** Does INBUCO retry a notification that we answered 5xx/409? How many times, at which intervals? Does it ever resend an already-processed `order.confirmed`? Is the same body byte-identical (we de-duplicate by body hash because there is no event id) and does `sentAt` change on retry?
4. **Ordering.** Can `order.confirmed` arrive before our `order.created` response (race)? Can it arrive for an order we later cancel?
5. **Returns/refunds.** API or webhook for return, credit note, restock (none documented). Required for refund requests to touch stock.
6. **Idempotency of `order.created`.** Behaviour when the same `order.id` is resent after a timeout (we resend the same id).

### A2. Scripted sandbox scenarios (each asserts DB + API state, not just HTTP codes)
| # | Step | Expected request / event | Expected ORE Care result |
|---|---|---|---|
| 1 | Place + confirm a DELIVERY order in the admin | `POST order.created` with `x-webhook-token`, body `order.id`=ORE order uuid, `number`, `branch_id` = default INBUCO branch, `shipping`, SPL address; answer `{received:true,status:"PROCESSED"}` | `erp_order_submissions.status=SUCCEEDED`, order `CONFIRMED`, `erp_confirmed_at` NULL, admin sees "Pending Approval", PREPARING attempt → 409 `ERP_ORDER_APPROVAL_REQUIRED` |
| 2 | INBUCO approves in the sandbox UI | signed `order.confirmed` (`x-api-key`, `x-signature`, `x-webhook-event`, `storeId`=connection id) with `orderId`, `orderNumber`, `branchId`, `invoice` | webhook answer `PROCESSED`/`RECORDED`; `erp_confirmed_at`, `erp_invoice`, `erp_approval_branch_id` set; **status still CONFIRMED**; reservation released once (`ERP_CONFIRMED` movement); no customer notification |
| 3 | Admin moves to PREPARING | — | 200, one history row, one `ORDER_PREPARING` notification, one `order.preparing` event |
| 4 | Repeat 2 with the identical body | same bytes | `duplicate:true`, nothing changes |
| 5 | Repeat 2 with a new `sentAt` | new body | outcome `ALREADY_APPLIED`, first approval time/invoice kept |
| 6 | Same flow for a PICKUP order (branch assigned in admin) | `branch_id` = pickup branch | identical gate behaviour |
| 7 | Approval before local confirmation (pause the admin confirm after `order.created`) | `order.confirmed` while order PENDING | `RECORDED`, status PENDING, reservation untouched, released at confirmation |
| 8 | Wrong credentials / signature / storeId / event header | — | 401 / 401 / 403 / 400; nothing recorded |
| 9 | `order.confirmed` with unknown id, wrong `orderNumber`, never-submitted order | — | `FAILED` items `UNKNOWN_ORDER` / `ORDER_MISMATCH` / `ORDER_NOT_SUBMITTED`; nothing recorded |
| 10 | `order.cancelled` from INBUCO for CONFIRMED / PREPARING; and for READY/OUT/DELIVERED | — | cancelled with side effects / `IGNORED ORDER_NOT_CANCELLABLE` |
| 11 | Admin cancels an approved CONFIRMED order | `POST order.cancelled` out | INBUCO `PROCESSED` → local cancel; INBUCO 5xx → order untouched, 503 |
| 12 | `order.created` timeout (sandbox blackhole) | resend same `order.id` on retry | `UNKNOWN` blocks cancellation; retry does not double-create at INBUCO |
| 13 | Race: approve in INBUCO at the instant the admin clicks PREPARING (script both) | — | either 409 then success after the approval, or success after it; never PREPARING without `erp_confirmed_at` |
| 14 | Run the legacy audit: `npm run erp:approval-audit` on the sandbox DB | — | counters match the manual expectation; `--apply` idempotent |
| 15 | Stock: after approval send `product.updated` / `stock.updated` | — | `erp_available` follows INBUCO, no double deduction |

## B. Logestechs (carrier) — shipment creation stays disabled until all lines pass
Prerequisite answers: (1) response schema of `POST /packages` (identifier field names), (2) the complete `status` vocabulary and which are final, (3) whether `GET /packages/status` is rate-limited, (4) cancellation window, (5) webhook availability (none documented), (6) idempotency of `POST /packages` (unique reference/duplicate behaviour), (7) COD amount semantics (`cod` = order total incl. COD fee).

| # | Step | Expected request | Expected result |
|---|---|---|---|
| 1 | `LOGESTECHS_SHIPMENT_CREATION_ENABLED=true` on the sandbox host; DELIVERY order with a VALID quote (`POST /orders/:id/shipment-cost`), approve via `order.confirmed`, admin → PREPARING | `POST /packages` with `receiverName`, `receiverPhone`, `shipmentType:"COD"`, `cod`=order total, `destinationAddress{addressLine1,cityId,villageId}`, `pkg` | `shipments.operation_status=SUCCEEDED`, `external_id`/`barcode`/`invoice` stored, `create_attempts=1`, exactly one package in the sandbox panel |
| 2 | Admin clicks PREPARING twice / two admins at once / webhook replay | — | still one `POST /packages` (transition is single; creation claim is compare-and-swap) |
| 3 | PREPARING without a quote | — | no call (skipped, info log), order unaffected |
| 4 | Provider timeout/5xx/malformed answer on create | — | `UNKNOWN`/`FAILED`, **no automatic retry**; admin links the real package via `/shipment/link` after verifying in the Logestechs panel |
| 5 | Dispatch: PREPARING → OUT_FOR_DELIVERY | requires a persisted package | 409 without it |
| 6 | Status sync (`GET /packages/status`) through the sandbox lifecycle | one identifier per call | each status stored; only `DELIVERED_TO_RECIPIENT` on an OUT_FOR_DELIVERY order moves ORE to DELIVERED (payment PAID, loyalty) |
| 7 | Cancel before dispatcher assignment / after | `PUT /packages/cancel` | accepted / provider rejection returned, order unchanged |
| 8 | PICKUP orders | — | never reach the provider |
| 9 | Failure handling | wrong API key, 429, network drop | clear admin error, no state corruption, audit entry written |
| 10 | Refund of a shipped-and-delivered order | no Logestechs return endpoint for post-delivery returns | refund requests stay manual; confirm that is acceptable |

## C. Evidence to attach
Request/response pairs (secrets redacted), DB row snapshots before/after, the audit log entries, timing of each webhook, and the answer sheet for A1/B-prerequisites.
