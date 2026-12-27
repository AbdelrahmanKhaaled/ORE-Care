# Order lifecycle automation — implementation report

Date: 2026-12-26. Branch: `main` (uncommitted working tree). **Nothing was committed, pushed, deployed, migrated, registered
with a provider, or sent to a real provider.** All provider behaviour below is verified only against mocked fixtures.

Classification legend: **[TESTED]** implemented and tested locally · **[PROVIDER]** implemented, awaiting external-provider
verification · **[BUSINESS]** implemented, awaiting approved business configuration · **[BLOCKED]** missing documentation /
capability · **[NOT DONE]** not implemented (reason given).

## 1. Baseline findings and existing architecture

* Monorepo: `backend` (Express 5, Prisma 7, MySQL), `frontend` (admin, Next.js), `customer` (Next.js). Flutter app not in repo.
* Baseline (before changes): backend 78 files / 1846 tests ✅, frontend 24 / 175 ✅, customer 54 / 622 ✅, backend tsc ✅.
* Existing, reused: order state machine with compare-and-swap transitions and row locks (`OrdersService`), INBUCO notifications
  with HMAC + key auth and body-hash dedupe (`InbucoNotificationService`), Logestechs client / create / status / cancel / link
  (`ShipmentService`), idempotent notification store (UUIDv5 event keys), FCM push with multi-device and invalid-token cleanup,
  Socket.IO realtime, item-level refund requests with row locks and encrypted COD payouts, audit log, RBAC permissions.
* Gaps found: approval did not move orders; shipment creation required a removed quote form; push and post-commit
  notifications were process-local (lost on crash, no retry); no scheduler / outbox; no delivery-completion concept; no
  Logestechs webhook; only one carrier status mapped; customer order responses exposed internal integration errors and the
  carrier cost (`erpStatus.lastError`, `shipment.lastError`, `shipment.cost`); admin dashboard cancellation sent no `reasonCode`.

## 2. Root cause of the cancellation `reasonCode` issue

`PATCH /api/v1/admin/orders/:id/status` validates with `adminOrderStatusSchema`, which **requires** `reasonCode` (one of
`CUSTOMER_REQUEST, LATE_DELIVERY, PRODUCT_UNAVAILABLE, PRICE_OR_DATA_ERROR, SUSPECTED_FRAUD, CUSTOMER_UNREACHABLE`) when
`status=CANCELLED`. The dashboard's single status dialog (`order-status-dialog.tsx`, used by both the orders list compact actions
and the order details actions) only had a free-text "Cancellation reason" textarea and sent `{ status, note }`; the client type
`UpdateOrderStatusInput` had no `reasonCode`. The Postman "Status" request likewise lacked the field. The backend validation was
correct and is kept. Fix: `GET /admin/orders/cancellation-reasons` (codes + ar/en labels from the backend), a required reason
selector in the dialog (both entry points), body `{ status: "CANCELLED", reasonCode, note? }`, field-level API errors, disabled
submit when reasons cannot be loaded (nothing hardcoded), Postman examples. **[TESTED]**

## 3. Backend changes

| Area | Change | Class |
|---|---|---|
| Durable jobs | `modules/jobs/job-queue.ts`: DB queue/outbox/scheduler (`background_jobs`), idempotent enqueue (unique dedupe key, upsert-no-update), CAS claim + lease, backoff, dead letter, admin retry, worker (`JobWorker`, env `JOB_WORKER_*`) | [TESTED] |
| Notifications | ORDER_NOTIFICATION outbox in the same transaction as each notified status change; PUSH_DELIVERY job per stored notification with retry of all-device failures, no retry of partial success; strict publisher for jobs; new localized templates (expected delivery, postponed, completed, exchange, delay cancellation, inspection); PREPARING text per spec; `event` added to push data | [TESTED] (real FCM: [PROVIDER]) |
| Automatic PREPARING | `applyErpConfirmation` → `prepareAfterErpApproval` (same transaction: status, history, outbox, SHIPMENT_CREATE); deferred ORDER_AUTO_PREPARE; confirmation continues after an early approval | [TESTED] |
| Shipment creation | no quote prerequisite; city name + district + SPL short address in `addressLine1`; outstanding COD from the PENDING payment; shipment row auto-created; NOT_SENT outcome for unconfigured provider; exception fields; job handler with non-retryable provider outcomes | [TESTED] / real API [PROVIDER] |
| Expected delivery | `extractExpectedDelivery` (DATE / DATETIME / raw-only), persisted raw + normalized, timeline + notification once per date | [PROVIDER] (field not in supplied docs) |
| Status mapping | `logestechs-status-mapping.ts`, raw vs normalized, `shipment_events`, handover / delivered / postponed / exception effects, CAS change detection, polling fallback | [PROVIDER] (semantics unverified) |
| Logestechs webhook | `logestechs-webhook.service.ts`, raw-body route, configurable token transport (header or field), constant-time compare, persist-then-ack, body-hash dedupe, job processing via authoritative status read, UNRESOLVED handling, admin list/reprocess, registration script | [BLOCKED] for activation (inbound token transport + payload undocumented); code [TESTED] |
| 24-hour completion | `received_at`, `auto_complete_due_at`, `finalized_at`, `completion_source`, `delivery_event_ref`, `receipt_confirmed_at`; ORDER_AUTO_COMPLETE job; customer confirmation (idempotent) completes immediately and cancels the job; dispute/exception suspension; pickup completes on collection | [TESTED] |
| Event history | extended `order_status_history` (event type, source, actor type, reason code, provider event, related request, visibility, metadata, dedupe key); customer `timeline`, admin `operationalTimeline`, `GET /orders/:id/timeline`, `GET /orders/:id/tracking` | [TESTED] |
| Customer data exposure | internal errors, carrier cost, internal notes nulled/hidden for customers (keys kept) | [TESTED] |
| Cancellation | handover guard (`ORDER_HANDED_TO_CARRIER`), reason/attribution in history, cancellation reasons endpoint | [TESTED] |
| Policy engine | `after-sales/after-sales-policy.ts` (versioned, configurable override, pure) | [TESTED] / values [BUSINESS] |
| After-sales | eligibility API, private evidence upload/view, typed requests (REFUND / EXCHANGE / CANCELLATION) through the existing refund-request workflow with server-side revalidation, manual-review flag, replacement validation and price difference, inspection (restock recorded only for resellable, refund capped), exchange completion, price-difference settlement, admin filters | [TESTED] / policy values [BUSINESS] |

## 4. Admin dashboard changes
Cancellation reason selector (list + details); delivery & completion card; operational timeline card with dead-letter retry;
after-sales details (type, manual-review reasons, policy decision, replacements, price difference, inspection results, evidence
viewer), inspection dialog, complete-exchange action, type / manual-review filters, `EXCHANGED` status. **[TESTED]** (unit).

## 5. Customer web changes
Order details: expected delivery date (carrier only), tracking number, completion-window explanation, receipt confirmation driven
by `canConfirmReceipt` (legacy fallback). Full after-sales UI on the customer web: **[NOT DONE]** — the existing refund request UI
keeps working through the policy-checked legacy endpoint; the new typed endpoint is documented for the web/mobile teams.

## 6. Mobile changes required
See NOTIFICATIONS_MOBILE_HANDOFF.md (new tracking endpoint, timeline, completion, receipt confirmation, after-sales endpoints,
push `event` values, deep links). No Flutter code exists here; nothing was implemented or verified on a device.

## 7–8. Final flows
ORDER_STATE_MACHINE.md (delivery and pickup diagrams, guards, timestamps).

## 9. INBUCO invoice approval processing
ERP_INTEGRATION_CHANGES.md. Event `order.confirmed`; authenticated, persisted, idempotent, concurrency-safe, out-of-order safe;
never reopens cancelled / regresses advanced orders; no duplicate stock release, shipment, or notification.

## 10. Shipment trigger and request mapping
Single trigger: the `SHIPMENT_CREATE` job (dedupe `shipment-create:<orderId>`) enqueued by the automatic PREPARING transaction or
by `order.preparing` after a manual move; never inside a DB transaction. Body: receiverName/Phone (stored snapshot), `shipmentType
"COD"`, `cod` (outstanding), `destinationAddress { addressLine1 (street, building, floor, apartment, district, landmark, "Short
address (SPL): XXXX0000"), city (stored name), cityId/villageId only from an earlier verified quote }`, optional `pkg` ids from a
quote. Pickup never; non-COD refused (no documented shipmentType). Timeout/5xx/no-identifier → UNKNOWN (never re-created; link to
reconcile); 4xx → FAILED (admin retry). **[PROVIDER]**

## 11. Logestechs webhook URL and authentication
`POST https://<API_HOST>/api/v1/integrations/logestechs/webhook`; registration `PUT /secure/integration/webhook` with
`X-API-Key`, body `{ webhookUrl, webhookPassword }` (verified from the screenshot). Inbound token transport: **unverified →
endpoint disabled (503) until configured** (LOGESTECHS_WEBHOOK_SETUP.md).

## 12. Status mapping — LOGESTECHS_STATUS_MAPPING.md (all rows unverified semantics).

## 13. Expected delivery — absolute date shown as date; duration not interpreted; no invented estimate; separate notification when it
arrives after PREPARING. **[PROVIDER]**

## 14. 24-hour completion
Starts only at a verified delivery (carrier `DELIVERED_TO_RECIPIENT` or admin "Mark delivered"); job at `received_at + 24 h`
(UTC); duplicate deliveries never move it (dedupe + no update); restart-safe (DB rows, lease reclaim); multi-worker safe (CAS
claim + conditional `finalized_at IS NULL` + history dedupe); re-checks state; suspended while an after-sales request is open or a
carrier exception exists; customer confirmation completes immediately without fabricating a carrier event. COD: the existing
invariant (delivered → payment PAID) is kept; no settlement record is created. **[TESTED]**

## 15. Real-time notification architecture — NOTIFICATIONS_MOBILE_HANDOFF.md §Architecture.

## 16. History and status notes — ORDER_EVENT_HISTORY.md.

## 17. Policy matrix and unresolved decisions — POLICY_RULE_MATRIX.md, POLICY_DECISIONS_REQUIRED.md (17 decisions).

## 18–19. Partial returns, refunds, exchanges; safeguards — AFTER_SALES_API.md.

## 20. Database migration
`backend/prisma/migrations/20261226120000_order_lifecycle_automation/migration.sql` (generated with `prisma migrate diff`,
additive only, forward-only, not applied anywhere). Tables: `background_jobs`, `shipment_events`, `logestechs_webhook_events`,
`after_sales_evidence`. Columns: `orders` (6 lifecycle columns + index), `shipments` (9), `order_status_history` (10 + unique
`dedupe_key`), `refund_requests` (13 + index), `refund_request_items` (6). Enum `RefundRequestStatus += EXCHANGED`. **Not tested
against a real MySQL**: the isolated QA MySQL (127.0.0.1:3317) was not available in this session; validated with
`prisma validate` / `prisma generate` and the in-memory suites only.

## 21. New / modified endpoints
New: `GET /orders/:id/tracking`, `GET /orders/:id/timeline`, `GET /orders/admin/jobs`, `POST /orders/admin/jobs/:id/retry`,
`GET /orders/admin/logestechs/webhook-events`, `POST /orders/admin/logestechs/webhook-events/:id/reprocess`,
`POST /integrations/logestechs/webhook`, `GET /admin/orders/cancellation-reasons`, `GET /orders/:id/after-sales/eligibility`,
`POST|GET /orders/:id/after-sales/requests`, `POST /orders/:id/after-sales/evidence`, `GET /orders/:id/after-sales/evidence/:evidenceId`,
`GET /orders/admin/after-sales/policy`, `GET /orders/admin/after-sales/eligibility/:id`,
`POST /orders/admin/refund-requests/:id/inspection`, `/exchange/complete`, `/price-difference/settle`, `GET …/evidence/:evidenceId`.
Modified (additive): `GET /orders/:id` (timeline, tracking, completion, expectedDeliveryDate, canConfirmReceipt; customer
sanitization), `POST /orders/:id/received` (DELIVERED window, idempotent), `POST /orders/:id/cancel` + admin cancel (handover
guard), `GET /orders/admin/refund-requests` (filters), refund request responses (type, review, lines, evidence, price difference),
INBUCO `order.confirmed` result (`APPLIED`).

## 22. Environment / infrastructure
`JOB_WORKER_ENABLED`, `JOB_WORKER_POLL_SECONDS`, `ORDER_AUTO_COMPLETE_HOURS`, `PRIVATE_UPLOADS_DIR`, `LOGESTECHS_WEBHOOK_ENABLED`,
`LOGESTECHS_WEBHOOK_TOKEN`, `LOGESTECHS_WEBHOOK_TOKEN_HEADER` | `LOGESTECHS_WEBHOOK_TOKEN_FIELD`, `LOGESTECHS_WEBHOOK_URL`
(script), existing `LOGESTECHS_SHIPMENT_CREATION_ENABLED`, `LOGESTECHS_STATUS_POLL_MINUTES`. No new dependency, no new service:
the worker runs in the API process (PRODUCTION_DEPLOYMENT_CHECKLIST.md §4).

## 23. Test results
See the final section "Verification" below (exact commands and counts).

## 24. Files
Added: `backend/src/modules/jobs/job-queue.ts`, `backend/src/modules/integrations/logestechs-status-mapping.ts`,
`backend/src/modules/integrations/logestechs-webhook.service.ts`, `backend/src/modules/orders/order-timeline.ts`,
`backend/src/modules/orders/lifecycle.routes.ts`, `backend/src/modules/after-sales/{after-sales-policy,after-sales.service,after-sales.routes}.ts`,
`backend/scripts/register-logestechs-webhook.ts`, migration, tests (`tests/modules/jobs/job-queue.test.ts`,
`tests/modules/after-sales/after-sales-policy.test.ts`, `tests/modules/orders/order-lifecycle-automation.test.ts`),
`frontend/src/features/orders/hooks/use-cancellation-reasons.ts`, `frontend/src/features/orders/components/order-lifecycle-cards.tsx`,
`frontend/src/features/refund-requests/components/after-sales-details.tsx`, frontend tests (`order-cancellation.test.tsx`,
`after-sales-details.test.tsx`), `customer/src/features/orders/components/confirm-receipt.test.tsx`, the 12 docs in this folder.
Modified: Prisma schema; orders service/repository/module/types/notifications/cancellation; shipment service, Logestechs client,
provider-http; notifications service/module/templates/events/push provider; refund-requests service/repository/validation;
admin routes; app.ts, server.ts; `.env.example`, `.gitignore`, backend `package.json` script; existing tests updated for the
intended behaviour change (ERP gate, INBUCO notifications, shipment gateway, notification texts, push payload keys, receipt
idempotency); dashboard order dialog/API/types/badges/refund panel/view/detail view; customer types and receipt component;
Postman collections; `docs/integrations/logestechs-shipment-gateway.md`, `docs/integrations/inbuco-phase3.md` (update notes).
Deleted: none.

## 25–28. External dependencies and open questions
* INBUCO: ERP_INTEGRATION_CHANGES.md "Questions for INBUCO" (7).
* Logestechs: LOGESTECHS_STATUS_MAPPING.md "Questions" (5) + inbound token transport and payload schema (LOGESTECHS_WEBHOOK_SETUP.md).
* Business / legal: POLICY_DECISIONS_REQUIRED.md (D1–D17).

## 29. Deployment and rollback — PRODUCTION_DEPLOYMENT_CHECKLIST.md.

## Not production-ready yet
The code paths are complete and tested with mocks, but production readiness depends on: Logestechs create/status response
verification, the webhook token transport, status semantics, `expectedDeliveryDate` availability; real-device FCM verification;
the Flutter changes; legal approval of the policy values; a real-MySQL migration rehearsal.

## Review fixes (2026-12-27)

| # | Finding | Fix | Evidence (red → green) |
|---|---|---|---|
| 1 | Inspection accepted a duplicated line `[A, A]` (B never inspected, 100.00 approved); check outside the lock; claim APPROVED→APPROVED let concurrent inspections both win; item writes before the claim (loser writes committed) | `inspectionIssues` exact-set validation (service + zod), re-read under the order lock, claim `APPROVED AND inspected_at IS NULL` before writes, lost claim throws (rollback), money from line snapshots capped by remaining paid balance, nothing received → 0.00 + manual review | `tests/modules/orders/after-sales-inspection.test.ts` 7 red then 19/19; real MySQL: 10 concurrent inspections → 1 effective |
| 2 | Payout of returned goods possible before inspection (incl. FAILED retries); panel offered "Start payout" | service pre-check + atomic `inspected_at IS NOT NULL` guard (state error kept first); panel hides the button | inspection + panel tests red then green; legacy whole-order returns already gated (`returns.service.ts` `RETURNED`) |
| 3 | Exchange completed with 0 units received; replacement stock checked per line; pending price difference ignored | refuse `NOTHING_RECEIVED`, `PRICE_DIFFERENCE_NOT_SETTLED`, `PARTIAL_RECEIPT_NEEDS_REVIEW`; stock aggregated per replacement id; atomic claim | 3 red then green |
| 4 | Job completion fenced by worker id only (stale attempt under the same id could overwrite the reclaim); lease from batch start | unique claim token in `locked_by`, every finish/fail/reschedule fenced by it, lease at actual claim time, `ownsClaim()` checked before the shipment provider call | old module (from the previous ZIP) fails 4 tests; new passes; real MySQL fencing test green |
| 5 | `JOB_WORKER_ENABLED=false` did not stop immediate runs / retries | `JOBS_PAUSED=true` pauses every execution path (poller, kick, direct, admin retry) without losing work | pause/resume/restart/duplicate tests red then green |
| 6 | Jobs of an unhandled type at the head of the queue starved all others (found on real MySQL) | batch selection limited to registered types | unit test red then green; real MySQL green |
| 7 | Custom webhook body credential field (e.g. `customProof`) stored; admin list returned stored bodies; lost job row left an event stuck | explicit removal of the configured field + value scrubbing; minimal admin list; idempotent re-enqueue on duplicate delivery | synthetic-marker tests red then green; real MySQL: marker absent from all 1892 rows, logs, API |
| 8 | Carrier status saved but order effect interrupted → handover / postponement lost on re-observation | idempotent healing keyed by the same carrier event (no double transition / notification) | 2 red then green |
| 9 | Auto-completion re-checked disputes / exceptions outside the lock | single serialized decision under order + shipment row locks (due time, delivery type, disputes, exception, finalization) | dispute-race test red then green; real MySQL 20 trials green |
| — | ERP `order.confirmation` alias | already safe: only `order.confirmed` is handled (unknown events IGNORED); trusted collection defines only `order.confirmed` | test added, green on existing code |

## Verification (final code, 2026-12-27)

| Check | Result |
|---|---|
| Backend `npx vitest run` | **82 files, 1959 tests**, exit 0 |
| Admin `npx vitest run` | **26 files, 188 tests**, exit 0 |
| Customer `npx vitest run` | **55 files, 626 tests**, exit 0 |
| Typecheck backend / admin / customer | exit 0 / 0 / 0 |
| ESLint backend / admin / customer | exit 0 / 0 / 0 |
| Prisma validate / generate | exit 0 / 0 |
| Builds backend / admin / customer (`NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1`) | exit 0 / 0 / 0 |
| Real MySQL (isolated 8.0.30 on 127.0.0.1:3317, scratch datadir, restricted user `qa\_%` only) | upgrade rehearsal from `20261223120000` with synthetic legacy rows: backup → restore into a second DB (identical counts and checksums) → standalone status (exit 1, exactly the allowlisted migration pending) → deploy → status up to date → redeploy no-op → `migrate diff` no difference; legacy data and defaults verified. Real HTTP + Prisma + InnoDB suites: **2 files, 26 tests** (`tests/mysql/real-mysql.qa.ts`, `tests/mysql/order-lifecycle.qa.ts`), exit 0 |

Reproduce the real-MySQL run: start any disposable MySQL 8 bound to `127.0.0.1:3317` with a `qa_*` database and a restricted user,
deploy with a Prisma config whose `datasource.url` comes from `QA_URL` (never `.env`), then
`QA_DATABASE_URL=mysql://<user>:<pw>@127.0.0.1:3317/qa_<name> npx vitest run -c vitest.mysql.config.ts` (the config refuses any other URL).

Not verified (requires authorized real environments): physical FCM delivery, live INBUCO approval, live Logestechs create / status /
webhook / expected date, real refunds or payouts. All provider responses in tests are fixtures.

Overall: **PARTIAL** — code complete and verified locally (including real MySQL); live integrations, Flutter, the customer-web after-sales
UI and the legal/business policy decisions remain outstanding.
