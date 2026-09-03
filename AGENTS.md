After any code changes:

1. Make sure there are no typescript compilation errors
2. Make sure the server + client code builds and runs without any issues

Always first check the best way to structure a role-based UI component when a component is used/rendered in multiple roles.

Search the web for best practices for both server as well as client side.

Always think about the structure/low-level design of a component first, extract out common rendering components, just pass the input data for the component to render, keep the business logic separate from UI.

We should be able to change UI components easily without affecting the application.

Target: React Native + Expo with Expo Router for both iOS and Android (Android primary).

Use Expo and React Native related skills whenever possible.

For UI design use Stitch MCP to fetch app page designs.

Stitch project ID: 2048573934882273867

## State Management

- Use Zustand selectors (`useStore((s) => s.field)`) instead of destructuring (`const { field } = useStore()`). Selectors prevent unnecessary re-renders and keep the store extensible.
- Dedicated single-purpose stores (e.g., `uiStore` for UI state, `authStore` for auth) over one monolithic store.

## React Patterns

- Use a stable, unique data property as React `key` (`key={item.id}`), not array index. Index keys break on reorder/filter.
- Wrap event handlers in `useCallback` when they are dependencies of other hooks or passed as props to memoized children.
- Module-level constants and `require()` calls go at the top of the file, not inside component bodies.

## Accessibility

- Every animation must handle reduced motion. Use `useReducedMotion()` from `react-native-reanimated` and skip animations (duration: 0) when the user has the setting enabled.

## Consistency

- Before writing a new file, check patterns used in sibling files from the same feature. Consistency within a single feature is as important as consistency with the broader codebase.
- Check if a component/hook/utility already exists before creating a duplicate. Search the codebase for similar names.

## Tests & Database

- Server integration tests require PostgreSQL 17. Configure `DATABASE_URL` from `server/.env.example`; deployed runtimes should use the Neon pooled URL. Production migrations require `MIGRATION_DATABASE_URL` set to Neon's direct/unpooled URL and must use a distinct migration/admin role.
- Use the reusable local container `postgres-local`. Start it with `docker start postgres-local`. If it has not been created yet, create it once with `docker run --name postgres-local -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=sales_app_dev -p 5432:5432 -d postgres:17-alpine`.
- Apply the committed migration chain before server tests: `npm run db:migrate --workspace=server`. Built deployment/migration images can use `npm run db:migrate:compiled --workspace=server`. Never use `drizzle-kit push`; generate, review, and commit migrations, then apply them with `db:migrate` locally and in CI.
- Local DB integration tests currently require `DATABASE_URL` to be set before test discovery; without it, runtime config exits instead of reaching the intended availability skip (`FND-02` tracks the fix). Configure the local PostgreSQL URL from `server/.env.example`. CI starts a disposable PostgreSQL 17 service, applies committed migrations, and must never skip these suites.
- `npm run db:seed --workspace=server` deletes all rows. It requires `ALLOW_DESTRUCTIVE_SEED=true` and is hard-blocked for production, remote hosts, and database names that are not explicitly marked local/dev/test. Never run it against Neon.

## Branch Policy (main)

- **No direct pushes to `main`** — enforced by the `.husky/pre-push` hook. All changes land via a pull request with all three CI jobs green (Client / Server / Shared). To bypass the hook intentionally (e.g. emergency hotfix): `git push --no-verify`.

## Imported Claude Cowork project instructions
