# Backend Module Conventions

The backend uses a **feature-based modular architecture**. Every business module lives in
`backend/src/modules/<name>/` and uses exactly this **flat** layout:

```
src/modules/<name>/
  <name>.controller.ts
  <name>.service.ts
  <name>.repository.ts
  <name>.routes.ts
  <name>.validation.ts
  <name>.types.ts
  <name>.module.ts
```

Forbidden inside a module: `domain/`, `application/`, `infrastructure/`, `presentation/`, or any
other sub-folders. Do not create files for modules that are not being implemented yet.

`src/modules/health/` is the reference implementation — copy its shape.

## File responsibilities

### `<name>.types.ts` — contracts
- Module-specific TypeScript types: DTOs, response shapes, repository contract
  (`<Name>RepositoryContract`), service options, and `<Name>ModuleDependencies`.
- Types only. No runtime logic, no Express, no Zod schemas.
- May import Prisma **types** (e.g. `Pick<PrismaClient, 'user'>`) to express what the repository needs.

### `<name>.validation.ts` — input schemas
- Zod schemas for `params`, `query` and `body` of each endpoint.
- Exports the inferred input types (`export type CreateXInput = z.infer<typeof createXSchema>`).
- No database access, no business rules that need I/O (e.g. "email already taken" belongs in the service).

### `<name>.repository.ts` — data access
- The **only** place where Prisma queries for this module are written.
- Receives its Prisma client (or a narrowed `Pick<>` of it) through the constructor.
- Returns plain data; does not throw HTTP errors and does not know about Express.
- Implements `<Name>RepositoryContract` so services can be unit-tested with fakes.

### `<name>.service.ts` — business logic
- Implements use cases and business rules; orchestrates repositories and other services.
- Receives dependencies (repository contract, options, other services, clock…) via the constructor.
- Throws `AppError` (`AppError.notFound()`, `.conflict()`, …) for expected failures.
- Never touches `req`/`res` and never imports Prisma directly.

### `<name>.controller.ts` — HTTP adapter
- Translates HTTP ⇄ service calls: reads validated input with `getValidated<T>(req, 'body' | 'query' | 'params')`,
  calls the service, and responds with `sendSuccess(res, data, status)`.
- Handlers are arrow-function class properties so they can be passed to the router unbound.
- No business logic and no Prisma. Errors are simply thrown — Express 5 forwards rejected
  promises to the central error handler (no `asyncHandler` wrapper needed).

### `<name>.routes.ts` — endpoint registration
- Exports `create<Name>Routes(controller): Router`.
- Declares paths **relative to the module mount point**, attaches `validateRequest({...})`
  and (later) auth middlewares, then the controller handler.
- Holds the `@openapi` JSDoc blocks for its endpoints; Swagger picks them up automatically.

### `<name>.module.ts` — composition root
- Exports `create<Name>Module(deps: <Name>ModuleDependencies)`.
- Wires `repository → service → controller → routes` with explicit `new` calls.
- Returns `{ router, service }` (expose the service only if another module needs it).
- This is the only file `app.ts` imports from the module.

## Dependency rules

```
app.ts ──► <name>.module.ts ──► routes ──► controller ──► service ──► repository ──► Prisma
                                   │            │             │
                                   └──── validation            └──── types (contracts)
```

- Dependencies point in one direction only; lower layers never import higher ones.
- Modules must not import another module's repository. Cross-module needs go through the other
  module's **service**, passed in explicitly via `<Name>ModuleDependencies` from `app.ts`.
- `common/` may be imported by any module; `common/` never imports from `modules/`.
- No DI container, no decorators, no service locator — composition is plain constructor injection.

## Wiring a new module

```ts
// app.ts
const catalogModule = createCatalogModule({ prisma });
apiRouter.use('/products', catalogModule.router);
```

## Responses and errors

- Success: `{ "success": true, "data": … }` via `sendSuccess()`.
- Error: `{ "success": false, "error": { "code", "message", "details?" } }`, produced only by the
  central error handler from `AppError`, Zod errors, or malformed JSON. Unknown errors become 500.
- Validation failures return **422** with `details: [{ location, path, message }]`.

## Testing

- `tests/modules/<name>/<name>.service.test.ts` — unit tests with a fake repository.
- `tests/modules/<name>/<name>.routes.test.ts` — Supertest against `createApp()` with a stubbed Prisma.
