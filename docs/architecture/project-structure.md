# Project Structure

ORÈ CARE is an npm-workspaces monorepo with two independently buildable applications.

```
ore-care/                         (repository root = npm workspace root)
├── backend/                      @ore-care/backend — Express 5 REST API
│   ├── prisma/
│   │   └── schema.prisma         Prisma schema (MySQL). No business models yet.
│   ├── src/
│   │   ├── app.ts                createApp(): builds the Express app from explicit dependencies
│   │   ├── server.ts             Process entry point: wires real deps, listens, graceful shutdown
│   │   ├── config/
│   │   │   ├── env.ts            Zod-validated environment (fails fast on bad config)
│   │   │   ├── app-info.ts       Service name + version (read from package.json)
│   │   │   └── swagger.ts        OpenAPI definition built from route JSDoc (@openapi)
│   │   ├── database/
│   │   │   └── prisma.ts         Single shared PrismaClient (MariaDB/MySQL driver adapter)
│   │   ├── common/               Cross-cutting code shared by all modules
│   │   │   ├── errors/           AppError + ErrorCode
│   │   │   ├── middlewares/      validateRequest, error handler, 404 handler
│   │   │   ├── types/            API envelope types, Express Request augmentation
│   │   │   └── utils/            sendSuccess(), logger
│   │   ├── modules/              Feature modules (flat structure, see module-conventions.md)
│   │   │   └── health/           Reference module
│   │   └── generated/prisma/     Generated Prisma Client (git-ignored, `npm run prisma:generate`)
│   ├── tests/                    Vitest + Supertest (mirrors src/ layout)
│   ├── prisma.config.ts          Prisma 7 CLI config (schema path, migrations path, DATABASE_URL)
│   ├── vitest.config.ts
│   ├── eslint.config.js
│   ├── tsconfig.json             Type-checking config (src + tests)
│   ├── tsconfig.build.json       Emit config (src → dist)
│   └── .env.example
│
├── frontend/                     @ore-care/frontend — Next.js 16 App Router
│   ├── src/
│   │   ├── app/                  Routes, layouts, global styles (App Router)
│   │   ├── components/           Reusable, feature-agnostic UI (layout/, ui/)
│   │   ├── features/             Feature-specific UI + logic (e.g. system-status/)
│   │   ├── hooks/                Shared React hooks
│   │   ├── services/             Typed API client + per-resource service objects
│   │   ├── lib/                  Framework-agnostic helpers (env parsing, …)
│   │   └── types/                Shared TypeScript contracts (API envelope, DTOs)
│   ├── e2e/                      Playwright specs
│   ├── public/                   Static assets
│   ├── playwright.config.ts
│   ├── eslint.config.mjs
│   ├── next.config.ts
│   ├── postcss.config.mjs        Tailwind CSS v4 via @tailwindcss/postcss
│   └── .env.example
│
├── docs/
│   ├── architecture/             This folder
│   ├── api/                      API notes (live spec: GET /api/docs.json)
│   ├── database/                 Database design (pending approval)
│   ├── designs/                  Mobile app designs / references
│   └── requirements/             Product requirements
│
├── package.json                  Workspace root + orchestration scripts
├── .gitignore
└── README.md
```

## Path aliases

| App      | Alias | Target      | Resolved by                                                    |
| -------- | ----- | ----------- | -------------------------------------------------------------- |
| backend  | `@/*` | `src/*`     | `tsc` (types), `tsx` (dev), `tsc-alias` (build), Vitest alias  |
| frontend | `@/*` | `src/*`     | Next.js / TypeScript natively                                  |

Backend is native ESM (`"type": "module"`, `module: NodeNext`), so imports use the `.js`
extension even for `.ts` sources: `import { env } from '@/config/env.js'`.

## Runtime ports

| Service                  | Port |
| ------------------------ | ---- |
| Backend API              | 4000 |
| Frontend dev/prod server | 3000 |
| Playwright e2e server    | 3100 |
| MySQL                    | 3306 |

## Endpoints available after initialization

| Method | Path                    | Purpose                                       |
| ------ | ----------------------- | --------------------------------------------- |
| GET    | `/api/v1/health`        | Liveness (`?checks=true` adds DB check)       |
| GET    | `/api/v1/health/ready`  | Readiness — 503 if MySQL is unreachable       |
| GET    | `/api/docs`             | Swagger UI (when `SWAGGER_ENABLED=true`)      |
| GET    | `/api/docs.json`        | Raw OpenAPI 3 document                        |
