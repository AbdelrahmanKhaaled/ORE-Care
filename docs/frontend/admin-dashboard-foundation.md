# ORÈ CARE — Admin dashboard foundation

Phase 20.1 ships the admin shell only. Catalog, orders, inventory, users, reviews, and analytics pages are not part of this phase.

## Stack

The frontend workspace (`frontend/`) already ran Next.js 16.3.6, React 19, and Tailwind CSS 4. This phase stays on that stack. Downgrading to Next.js 15 would fight the installed App Router, TypeScript config, and ESLint preset.

| Concern | Choice |
| --- | --- |
| Framework | Next.js 16 App Router, TypeScript strict |
| Styling | Tailwind CSS 4, brand tokens in `globals.css` |
| UI | shadcn/ui (`base-nova`, `@base-ui/react`, Lucide) |
| Server state | TanStack Query (`QueryProvider`) |
| Client session | Zustand, memory only |
| Forms | React Hook Form + Zod |
| HTTP | Axios (`services/api.ts`) |
| Charts | Recharts, used only as a zero-data preview |
| Toasts | Sonner |
| Theme | `next-themes` (`class` strategy) |

Next.js 16 replaced `middleware.ts` with `src/proxy.ts` and an exported `proxy()` function. The route gate lives there. The build output still labels it `Proxy (Middleware)`.

## Folder structure

```text
frontend/src/
├── app/
│   ├── (auth)/login/page.tsx
│   ├── (dashboard)/layout.tsx
│   ├── (dashboard)/page.tsx
│   ├── api/auth/login/route.ts
│   ├── api/auth/session/route.ts
│   ├── api/auth/logout/route.ts
│   └── layout.tsx
├── components/
│   ├── ui/            shadcn primitives
│   ├── layout/        sidebar, header, shell, theme toggle
│   └── shared/        page chrome and empty dashboard cards
├── features/auth/     login form
├── services/          axios client and auth calls
├── hooks/
├── stores/auth.store.ts
├── types/
├── lib/               env, constants, permissions, server cookie helpers, toasts
├── providers/
└── proxy.ts
```

`features/` is the home for later modules. Navigation items for those modules are present and disabled so the shell does not link to routes that do not exist yet.

English is the active locale. `APP_LOCALE` and `APP_DIRECTION` in `src/lib/constants.ts` are the switch for a later Arabic RTL pass. The sidebar already receives `dir`.

## Authentication flow

Admin sign-in never stores the refresh token in JavaScript.

1. `/login` validates email and password with Zod, then `POST /api/auth/login` on the Next.js origin.
2. That route forwards the body to the backend `POST /auth/admin/login` (base `NEXT_PUBLIC_API_URL`, default `http://localhost:4000/api/v1`).
3. Only `ADMIN` and `SUPER_ADMIN` continue. The route sets the refresh token in the httpOnly cookie `ore_refresh` (`SameSite=Lax`, `Secure` in production, 30 days, path `/`).
4. The JSON response contains `{ user, accessToken }` only. Zustand keeps the access token in memory.
5. `proxy.ts` treats a present refresh cookie as a session. Missing cookie redirects to `/login`. A cookie on `/login` redirects to `/`.
6. On load, `AuthProvider` calls `GET /api/auth/session`. That route reads the cookie, calls backend `POST /auth/refresh`, rotates the cookie, and returns a new access token plus a user decoded from the JWT.
7. Axios attaches `Authorization: Bearer <accessToken>` from the store. A 401 retries once through the same session route. A failed refresh clears the cookie and the store.
8. Logout calls `POST /api/auth/logout`, which best-effort notifies the backend and always deletes the cookie.

Session restore is deduplicated so React Strict Mode cannot present the same refresh token twice and trip backend reuse detection.

Role helpers live in `src/lib/permissions.ts`:

- `hasRole(role, ...allowed)`
- `hasPermission(role, permission)`
- `isAdminRole(role)`

`ADMIN` receives dashboard, catalog, orders, inventory, users, reviews, and analytics permissions. `SUPER_ADMIN` also receives `users.manage_admins`. These checks are ready for later pages; the shell does not hide menu items by permission yet.

## State management

| State | Where | Why |
| --- | --- | --- |
| Access token and current admin | Zustand `useAuthStore` | Lost on full reload, restored from the cookie |
| Refresh token | httpOnly cookie | Not readable by XSS scripts |
| Server data (later modules) | TanStack Query | Cache, retries, and invalidation stay out of the store |
| Theme | `next-themes` | `light` default, `dark` class already styled |
| Form state | React Hook Form | Login only in this phase |

`AuthStatus` is `unknown` until the session request finishes, then `authenticated` or `anonymous`. The dashboard shell shows a spinner during `unknown` and sends anonymous users to `/login`.

## API integration

`services/api.ts` is the client for future admin calls:

- `baseURL` is `NEXT_PUBLIC_API_URL`, with `NEXT_PUBLIC_API_BASE_URL` accepted as a fallback so existing env files keep working.
- Failures become `ApiError` (`status`, `code`, `message`, `errors[]`) from the backend envelope `{ success: false, message, errors[] }`.
- `notify.error` / `notify.success` wrap Sonner. The login form uses the error toast today.

Do not call the backend refresh endpoint from the browser. Refresh stays on the same-origin route handlers in `src/app/api/auth/`.

## Brand

Light theme tokens: deep emerald `#0F766E`, luxury gold `#C8A951`, ink `#111827`, canvas `#F8FAFC`, white `#FFFFFF`. Dark theme overrides the same CSS variables. Geist Sans is the UI face.

## Verification

From `frontend/`:

- `npm run lint` — passed
- `npm run build` — passed (Next.js 16.3.6)

Routes emitted by the build: `/`, `/login`, `/api/auth/login`, `/api/auth/session`, `/api/auth/logout`, plus the proxy gate.

## Next phase

Phase 20.2 — Dashboard Core Modules Implementation. That phase owns the real Products, Categories, Brands, Orders, Inventory, Users, Reviews, and Analytics pages and wires them to the admin APIs.
