# Development Plan

## Approved MVP decisions

| Topic           | Decision                                                                  |
| --------------- | ------------------------------------------------------------------------- |
| AI              | None. Skin analysis summarises the customer's own answers                  |
| Payment         | Cash on Delivery only                                                     |
| OTP             | Development-only mock OTP (`OTP_PROVIDER=mock`, `MOCK_OTP_CODE`); rejected in production by env validation |
| Admin dashboard | Included in the first MVP                                                 |
| Language        | English only                                                              |

No external providers (payment gateways, SMS, AI APIs) are integrated during the MVP.
Provider-dependent features must sit behind a small interface so the mock can be swapped later.

## Phase 0 — Project initialization ✅ (current)

- npm workspaces monorepo, backend + frontend with independent build/run commands.
- Backend foundation: env validation, shared Prisma client, error handling, request validation,
  Swagger, `health` reference module, Vitest + Supertest.
- Frontend foundation: Next.js App Router, Tailwind CSS v4, env parsing, typed API client,
  development homepage with backend connectivity check, Playwright smoke tests.
- Development database `ore_care_v2` created (empty, `utf8mb4_unicode_ci`).

**Stop point: waiting for approval before designing the business database.**

## Phase 1 — Database design (requires approval)

1. Extract entities from the mobile app designs (`docs/designs/`) and requirements.
2. Write the ERD and table definitions in `docs/database/`.
3. Translate into Prisma models; first migration with `npm run prisma:migrate -w @ore-care/backend`.
4. Seed script for development data (categories, products, admin user).

## Phase 2 — Core backend modules

Suggested order (each one a flat module following `module-conventions.md`):

1. `auth` — registration/login with mock OTP, JWT access tokens, auth + role middlewares.
2. `users` — profile, addresses.
3. `categories`, `products` — catalog, search, filtering.
4. `cart` — server-side cart.
5. `orders` — checkout with Cash on Delivery, order status lifecycle.
6. `ai` — mock beauty/skin recommendations behind a provider interface.
7. `admin` — dashboard endpoints (products, orders, users management, basic stats).

## Phase 3 — Frontend

1. Design system from the mobile designs (tokens, typography, components).
2. Storefront: home, catalog, product details, cart, checkout (COD), auth, profile, orders.
3. Admin dashboard (protected routes).

## Phase 4 — Quality & release

- Expand unit/integration tests per module; Playwright flows for checkout and admin.
- CI pipeline (typecheck, lint, test, build).
- Production configuration review (security headers, rate limiting, logging).
