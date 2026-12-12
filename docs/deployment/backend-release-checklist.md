# Backend release checklist (GitHub -> server -> website/mobile testing)

Node `>= 22.12`, MySQL 8, `API_PREFIX=/api/v1` by default. Never commit `.env`; `backend/.env` is git-ignored (verified).

## 1. Environment variables
Validated at boot (`src/config/env.ts`); the process refuses to start on an invalid value.

| Variable | Required | Notes |
|---|---|---|
| `NODE_ENV` | yes | `production`. Masks internal error text; forbids `OTP_PROVIDER=mock` and `OTP_RATE_LIMIT_ENABLED=false`. |
| `PORT`, `API_PREFIX` | no | defaults `4000`, `/api/v1`. |
| `DATABASE_URL` | yes | `mysql://USER:PASSWORD@HOST:3306/DB`. Dedicated least-privilege user. |
| `CORS_ORIGINS` | yes in practice | comma-separated website origins. The default is `http://localhost:3000`: set it explicitly. |
| `JWT_ACCESS_SECRET` | yes | >= 32 random chars. |
| `JWT_REFRESH_SECRET` | strongly advised | >= 32 chars, different from the access secret (otherwise the access secret is reused). |
| `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN` | no | `15m`, `30d`. |
| `SWAGGER_ENABLED` | no | set `false` in production. |
| `ORDER_IDEMPOTENCY_REQUIRED` | no | `false` until every client sends `Idempotency-Key`; then `true`. |
| `UPLOADS_DIR`, `PUBLIC_BASE_URL` | yes | persistent volume; public https origin (no path, no trailing slash) used in image URLs. |
| `OTP_PROVIDER` | yes | `whatsapp_cloud` in production + `WHATSAPP_CLOUD_ACCESS_TOKEN`, `WHATSAPP_CLOUD_PHONE_NUMBER_ID` (+ template vars). |
| `OTP_RATE_LIMIT_ENABLED` | yes | keep `true`. |
| `AI_PROVIDER` | no | only `mock` exists: AI skin analysis is a mock in every environment. |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | for push | file outside Git (`backend/.secrets/`). Unset = push disabled. |
| `INBUCO_BASE_URL`, `INBUCO_STORE_API_KEY`, `INBUCO_CONNECTION_ID` | for ERP | outbound orders + catalog. |
| `INBUCO_WEBHOOK_SECRET`, `INBUCO_NOTIFY_KEY` | for ERP | inbound notifications (503 while any of the three is empty). |
| `INBUCO_COD_PAYMENT_METHOD`, `INBUCO_UNPAID_ORDER_STATUS`, `INBUCO_PICKUP_ORDER_TYPE` | for COD/pickup orders | INBUCO-side values; empty = refused (`INBUCO_CONTRACT_GAP`). Do not guess. |
| `ERP_RECONCILIATION_ENABLED/TIME/UTC_OFFSET` | no | catalog/stock safety net, default off. |
| `LOGESTECHS_BASE_URL`, `LOGESTECHS_API_KEY` | for shipping | quotes and lookups. |
| `LOGESTECHS_SHIPMENT_CREATION_ENABLED` | no | **keep `false`** until the create response is verified on the Logestechs test server. |
| `LOGESTECHS_QUOTE_TTL_MINUTES`, `LOGESTECHS_STATUS_POLL_MINUTES` | no | `1440`, `0` (polling off). |

Legal policies need no variable: they are loaded from the extracted policy content shipped with the code (`npm run legal:extract` regenerates it).

## 2. Database migrations
20 migrations; verified on a scratch MySQL 8: `migrate deploy` from empty succeeds, `migrate status` = up to date, `migrate diff` against `schema.prisma` = no difference. No migration was added in Phases 6B-9 hardening.
```
cd backend
npx prisma migrate status
npx prisma migrate deploy        # never `migrate dev` / `reset` on a server
```
Back up the database first (section 7).

## 3. Build
```
cd backend && npm ci && npm run build      # prisma generate + tsc + tsc-alias -> dist/
```
## 4. Start
```
NODE_ENV=production node dist/server.js    # npm start; run under a process manager (pm2/systemd/Docker) behind HTTPS
```
`trust proxy` is set to 1: run behind exactly one reverse proxy.

## 5. Health check
`GET /api/v1/health` (liveness), `GET /api/v1/health?checks=true` or `/api/v1/health/ready` (readiness incl. database; 503 when down), `GET /api/health` (database ping). No secrets are returned (asserted by a test).

## 6. Smoke tests (after deploy)
1. `curl -f https://HOST/api/v1/health/ready` -> 200.
2. `GET /api/v1/legal/refund?language=ar` -> 200.
3. Customer sign-in (real OTP provider) -> `GET /api/v1/orders` with the token -> 200; the same call without a token -> 401.
4. Customer token on `GET /api/v1/orders/admin/refunds` -> 403.
5. Admin token: `GET /api/v1/orders/admin/integration-operations` -> 200 (empty list on a fresh system).
6. Place an order with `Idempotency-Key`, repeat the identical request -> same order id, header `Idempotency-Replayed: true`.
7. With INBUCO configured: confirm one test order; check one `order.created` reached INBUCO and the submission is `SUCCEEDED`.
8. Do **not** enable Logestechs creation or any refund payout in smoke tests.

## 7. Rollback
1. Before deploy: `mysqldump --single-transaction DB > backup.sql` and keep the previous `dist/` (or image tag).
2. Roll back code: redeploy the previous build; migrations are additive, so the previous build runs on the migrated schema.
3. Restore the database only if a migration or data change must be undone (stop the app first).
4. Never run `prisma migrate reset` or `db push` on a server.

## 8. External credentials needed
INBUCO store key / webhook secret / notify key / connection id and the three order values; Logestechs API key; WhatsApp Cloud token + phone id (+ approved OTP template); Firebase service account; (later) payment gateway credentials.

## 9. Provider configuration
- INBUCO must be configured to POST notifications to `https://HOST/api/v1/integrations/inbuco/notifications` with `x-api-key = INBUCO_NOTIFY_KEY` and HMAC `x-signature` (secret `INBUCO_WEBHOOK_SECRET`).
- Open items per provider: `docs/api/provider-contract-blockers.md`.

## 10. Production security requirements
- HTTPS only; HSTS and security headers come from `helmet`; restrict `CORS_ORIGINS` to the real website origins.
- Secrets only in the server environment / secret manager; rotate anything ever pasted in chat or committed.
- `SWAGGER_ENABLED=false`; `NODE_ENV=production`; separate `JWT_REFRESH_SECRET`.
- **Refund payout destinations (IBAN / e-wallet) are stored in plaintext in `refunds.payout_destination` until payout, then cleared.** The repository has no key-management mechanism and none was invented. They are never returned by an API, written to audit logs, notifications or logs (server logs are redacted), and only a masked value (`•••• 1234`) is shown. Production requires encryption at rest for the database volume/backups (or application-level encryption backed by KMS) and restricted DB access: a deployment/business decision.
- Database user with only the required privileges; backups encrypted; the uploads volume persistent.
- Restrict admin accounts; grant `ORDERS_UPDATE_STATUS` (also gates integration reconciliation) deliberately.
- Run the process as a non-root user; ship logs to a store with access control (5xx logs contain stack traces).
