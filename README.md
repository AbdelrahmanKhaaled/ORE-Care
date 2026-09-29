# ORÈ CARE

Beauty e-commerce web application based on the ORÈ CARE mobile app design.

| Layer    | Stack                                                                 |
| -------- | --------------------------------------------------------------------- |
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Zod    |
| Backend  | Node.js, Express 5, TypeScript, Prisma 7, MySQL 8, Zod, JWT, Swagger  |
| Testing  | Vitest, Supertest, Playwright                                         |

> Status: **project initialization complete**. Business database and features are not implemented yet.

## Requirements

- Node.js **22.12+** (LTS 22 or 24 recommended)
- npm 10+
- MySQL 8 running locally

## Getting started

```bash
# 1. Install all workspaces (also generates the Prisma client)
npm install

# 2. Environment files
cp backend/.env.example backend/.env          # set DATABASE_URL and JWT_ACCESS_SECRET
cp frontend/.env.example frontend/.env.local

# 3. Create the development database (once)
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS ore_care_v2 CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

# 4. Run both apps
npm run dev
```

- Frontend: http://localhost:3000
- API: http://localhost:4000/api/v1/health
- Swagger UI: http://localhost:4000/api/docs

## Scripts (root)

| Script                    | Description                                         |
| ------------------------- | --------------------------------------------------- |
| `npm run dev`             | Backend + frontend in watch mode (concurrently)     |
| `npm run dev:backend`     | Backend only (`node --watch --import tsx`)          |
| `npm run dev:frontend`    | Frontend only (`next dev`)                          |
| `npm run build`           | Build backend then frontend                         |
| `npm run build:backend`   | Prisma generate + `tsc` + `tsc-alias` → `backend/dist` |
| `npm run build:frontend`  | `next build`                                        |
| `npm run start:backend`   | Run compiled API (`node dist/server.js`)            |
| `npm run start:frontend`  | Run built Next.js app                               |
| `npm run typecheck`       | TypeScript check in all workspaces                  |
| `npm run lint`            | ESLint in all workspaces                            |
| `npm run test`            | Backend unit + integration tests (Vitest/Supertest) |
| `npm run test:e2e`        | Playwright e2e (run `npm run test:e2e:install -w @ore-care/frontend` once) |
| `npm run prisma:validate` | Validate the Prisma schema                          |
| `npm run prisma:generate` | Regenerate the Prisma client                        |

Workspace-specific scripts: `npm run <script> -w @ore-care/backend` / `-w @ore-care/frontend`.

## Documentation

- [Project structure](docs/architecture/project-structure.md)
- [Backend module conventions](docs/architecture/module-conventions.md)
- [Development plan](docs/architecture/development-plan.md)

## MVP decisions

Mock AI · Cash on Delivery only · development-only mock OTP · admin dashboard included · English only.
