# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

Prefer the `make` targets; they are the stable interface. Run from the repo root.

```bash
make setup          # pnpm install, copy .env, prisma generate + db push, seed (run once)
make dev            # frontend :5173 + API :3001 (concurrently)
make test           # all API tests (Jest); needs `make setup` first
make lint           # ESLint for app/ and api/
make format-check   # Prettier check (CI and the pre-push hook run this; not part of make lint)
make build          # tsc for api, vite build for app
make reset-db       # wipe SQLite and reseed
make smoke-test     # curl-based checks against a running `make dev`
```

Single tests (only `api/` has tests; the app has none):

```bash
cd api && pnpm exec jest tests/unit/trainingSessionService.test.ts          # one file
cd api && pnpm exec jest tests/unit -t "capacity"                           # by test name
cd api && pnpm exec jest tests/integration/training-sessions.test.ts        # one integration file
pnpm run test:unit        # from api/: unit tests only, no DB needed in practice
```

Prisma work runs from `api/`: `pnpm exec prisma db push`, `pnpm exec prisma db seed`, `pnpm exec prisma generate`. Schema edits need a `generate` before the TypeScript compiles.

## Team norms

These are required. Reviewers should reject changes that break them.

1. **No `any`.** Never write `any`, including `as any`. Use explicit types, `unknown` with narrowing, or generics. ESLint only warns on `any`, so `make lint` will not catch it; treat the warning as a failure.
2. **No direct Prisma in routes.** Files in `api/src/routes/` must not import or call Prisma. All database access goes through `api/src/services/`.
3. **All code must pass `make test` and `make lint`** before pushing or opening a PR. Do not disable lint rules, skip or delete tests, or loosen types to get green.

Some existing code predates these norms. Do not copy patterns from it that break them; flag them in your summary instead.

## Architecture

**Backend request flow.** `api/src/app.ts` mounts three routers: `/health`, `/api/training-sessions`, and `/api/admin`. Routes parse input and map errors to HTTP responses; services hold the logic and the Prisma calls. Services signal failures by throwing plain `{ status, error }` objects, and the route's `catch` turns them into a JSON response. Keep this shape for new services. Validate input before any database access so rejected requests never touch state.

**Capacity is enforced in the database write, not the pre-check.** `createRegistration` in `trainingSessionService.ts` first does a read to choose 404 over 409, then runs an `updateMany` with `registered < capacity` inside `prisma.$transaction`. The affected-row count decides whether the registration is inserted. Any new write that depends on a limit should use the same conditional-update pattern rather than check-then-write.

**Single process serves both halves in production.** `app.ts` serves `app/dist` and a catch-all `index.html` route when that directory exists, after the API routes. In dev, Vite (`app/vite.config.ts`) proxies `/api` and `/health` to port 3001 instead. The frontend always calls relative `/api/...` paths, so this works in both modes.

**Frontend.** `App.tsx` renders `TrainingSessionsPage`, which fetches the session list and passes a refetch callback to `TrainingSessionCard`, where registration happens. There is no router or global state library.

**Database.** SQLite through Prisma. The dev URL is `file:../database/workshophub.sqlite`, which resolves relative to `api/prisma/schema.prisma` to `api/database/`. Tests run against that same file, so integration tests write to the dev database; `tests/setup.ts` sets `NODE_ENV=test` and the URL before modules load. Integration tests clean up rows they create by filtering on the `test-` email prefix.

**Container and deploy.** `Dockerfile` is multi-stage (deps → builder → runner). The builder runs `prisma db push` and seed into the image. `docker-entrypoint.sh` runs `prisma db push` again on every start, so schema changes apply automatically to the persisted volume. `make prod-up` serves everything on :8080.

**Source of truth.** `README.md` and `Agent.md` are partly stale: the README lists registration as unimplemented and its endpoint table omits `POST /api/training-sessions/:id/registrations`, which exists in `routes/training-sessions.ts`. Trust the code over those docs.

**Process artifacts.** Feature work is tracked as user stories in `stories/` and as REASONS prompts in `spdd/prompt/`. The pre-commit hook lints staged prompt files and enforces a branch name of the form `wh-<segment>-<segment>`.

## Formatting and git

- Prettier: no semicolons, single quotes, 100-column lines, 2-space indent, ES5 trailing commas.
- Commit messages use Conventional Commits prefixes (`feat:`, `fix:`, `chore:`, `docs:`).
- `hooks/pre-push` (tests, lint, format check, Trivy) is not installed automatically; install it by hand if you want it.

## MCP Permissions

<!-- PLACEHOLDER: define the MCP servers and tools the agent may use, and the scope of each. -->

- TODO: list permitted MCP servers and tools.
- TODO: list read-only versus write-allowed scopes.
- TODO: list denied scopes (for example production writes and secret access).

## AGENT_BOUNDARY

<!-- PLACEHOLDER: define what the agent may change autonomously and what needs human approval. -->

- TODO: list paths and actions the agent may change without asking.
- TODO: list actions that require human approval (for example schema resets, production deploys, and secret or `.env` handling).
