<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# ORE CARE customer website

- Customer-facing storefront. The admin dashboard lives in `../frontend` and must not be imported from here.
- Follow `docs/design-system.md` for tokens and primitives; do not hard-code brand colors in components.
- Access tokens stay in memory (`src/stores/auth.store.ts`); the refresh token is an httpOnly cookie owned by `src/app/api/auth/*`.
