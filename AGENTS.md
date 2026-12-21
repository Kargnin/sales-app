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

- Cloud Firestore is the only database. Use the Firebase SDK in React Native for scoped, rule-protected reads. The server uses the Admin SDK for transactional business writes. Deny direct client writes and require online acknowledgement. Never import, reset or delete prototype data.
- Better Auth with Google and Apple owns identity and sessions. Only a live session with active membership may authorize a Firebase read session. Test both server authorization and Firestore Security Rules. Keep credentials and sensitive data out of logs and Umami. Use the [client allowlist](client/README.md#umami-reporting) and [server relay](server/README.md#umami-reporting). Leave reporting off in development, demo environments and ordinary CI.
- Commit rules, indexes and data changes for review. Run fixture creation and resets only against an isolated local emulator. Keep hosted credentials out of ordinary CI. See [ADR 0006](docs/adr/0006-firestore-and-provider-auth.md).

## Verification and Git

- Run `npm run typecheck` and affected tests. Server changes also require `npm run build --workspace=server`; client bundle, routing, or configuration changes require `(cd client && npx expo export --platform android)`.
- Run `npm run test:emulator --workspace=server` for Firestore integration and rules checks. See [server setup](server/README.md). Required runs and CI must fail if the emulator or database tests are skipped.
- Keep implementation, independent review and independent testing separate. Record the demo path, checks and remaining device or provider verification for each task.
- Do not push directly to `main` or bypass hooks. Use a pull request with Client, Server, and Shared CI green.
