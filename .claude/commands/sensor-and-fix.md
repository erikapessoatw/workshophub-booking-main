---
name: /sensor-and-fix
id: sensor-and-fix
category: Quality
description: Run WorkshopHub's quality sensors (tests, lint, format, build, norms greps) over the current changes and fix what they surface, properly
---

Run every quality sensor over the current branch's changes, then fix what they surface.

**Input**: The argument after `/sensor-and-fix` is optional — the story key (e.g. `WH-3`) or branch name. With no argument, sensor the working tree as it is.

**Sensors** — run in this order, from the repo root, and record each result:

| # | Sensor | Command / check |
|---|--------|-----------------|
| 1 | Tests | `make test` |
| 2 | Lint | `make lint` |
| 3 | Format | `make format-check` |
| 4 | Build | `make build` |
| 5 | No-`any` | grep the changed TypeScript files for `\bany\b` / `as any` (CLAUDE.md norm; ESLint only warns, so lint alone misses it) |
| 6 | Prisma-in-routes | `api/src/routes/` must not import or call Prisma (grep `prisma` in `api/src/routes/`) |
| 7 | Limit-write pattern | any new write that depends on a limit uses the conditional-update pattern (`updateMany` with the condition inside `prisma.$transaction`, affected-row count decides), not check-then-write — see `createRegistration` in `api/src/services/trainingSessionService.ts` |

**Fix rules**

- Fix failures PROPERLY, following the project patterns: logic in `api/src/services/`, routes only parse input and map errors, services throw plain `{ status, error }` objects, input validated before any database access.
- **Never weaken, skip, or delete tests.** Never disable lint rules, never loosen types. If a test seems wrong, report it and stop — do not edit it to pass.
- Scope: the current story's changes only. An unrelated pre-existing failure is flagged in the report, not fixed.
- After fixing, re-run the sensors from the top until all are green.

**Output**

Report a table: sensor → result (pass/fail) → what was fixed. List anything flagged but not fixed (out-of-scope issues, pre-existing failures) explicitly — do not silently drop them.
