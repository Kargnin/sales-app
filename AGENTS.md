# Repository instructions

## Source of truth

- Read `CONTEXT.md` and `PRODUCT.md` before changing domain behavior or scope.
- Follow `docs/audit/2026-08-31/final-implementation-plan.md` for execution order and `docs/audit/2026-08-31/admin-first-backlog.md` for acceptance criteria. Work on one numbered task at a time; Salesman UI starts only after the Admin gate passes.
- Record settled behavior in the decision log or an ADR. Put deliberately deferred capabilities in `docs/future-enhancements.md`; do not expand v1 implicitly.

## Engineering

- Inspect sibling code and search for existing components, hooks, schemas, and utilities before adding an abstraction.
- Keep business rules out of presentation components. Shared components receive data and callbacks; server modules own authorization, Tenant scope, actors, state transitions, timestamps, and totals.
- For cross-stack work, define executable shared contracts and implement/test server behavior before wiring the client.
- Keep changes focused. Preserve unrelated work and avoid speculative refactors.

## Client

- Use React Native, Expo SDK 56, and Expo Router. Android is primary; Admin web support follows the documented non-map boundary. Do not introduce Ionic or React Router.
- Follow the existing NativeWind v5, design-token, and shared-component patterns. Avoid a second styling system and scattered hard-coded colours.
- Use focused Zustand stores and selectors. Use stable entity keys; use `useCallback` only when referential stability matters.
- Preserve accessibility: labels, touch targets, contrast, keyboard behavior, and reduced-motion handling.
- For approved UI designs, use Stitch project `2048573934882273867`.

## Server and database

- PostgreSQL 17 through Drizzle is authoritative. Use `DATABASE_URL` for runtime; production `MIGRATION_DATABASE_URL` must be direct/unpooled and use the distinct migration/admin role. See `server/.env.example`.
- Generate, review, and commit migrations. Apply them with `npm run db:migrate`; never use `drizzle-kit push`.
- `npm run db:seed --workspace=server` is destructive. Run it only against an explicitly disposable local/test database with `ALLOW_DESTRUCTIVE_SEED=true`; never against Neon.

## Verification and Git

- Run `npm run typecheck` and affected tests. Server changes also require `npm run build --workspace=server`; client bundle, routing, or configuration changes require `(cd client && npx expo export --platform android)`.
- Database integration tests currently require `DATABASE_URL` before discovery; `FND-02` tracks the bootstrap fix. CI must never skip database tests.
- Do not push directly to `main` or bypass hooks. Use a pull request with Client, Server, and Shared CI green.
