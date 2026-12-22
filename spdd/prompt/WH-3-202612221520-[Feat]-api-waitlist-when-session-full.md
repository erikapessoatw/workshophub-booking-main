# Waitlist when a Training Session is Full (WH-3)

## Requirements

Implement waitlist capture on the existing registration flow so that a valid join attempt against a full session is recorded as a waitlisted registration with its queue position, rather than rejected — and the employee is told unambiguously that they are waitlisted, not confirmed.

Scope and boundaries:

- Extend the existing WorkshopHub three-layer shape (Express route → service → Prisma) by reinterpreting the capacity fork inside `createRegistration`; no new endpoint, router, or architectural layer.
- The full-session outcome on `POST /api/training-sessions/:id/registrations` changes from 409 to **202 `{ status: "waitlisted", position: N }`**; the confirmed outcome stays 201 with the same registration shape, now with `status: "confirmed"`.
- Migrate the registration status vocabulary from the WH-2 interim value `"registered"` to the lifecycle values `confirmed | waitlisted` (`cancelled` reserved for WH-4): schema default, seed fixture rows, and the WH-2-pinned tests are updated in the same change.
- The session's denormalized `registered` counter remains the single occupancy truth; a waitlisted join must leave it untouched.
- Attach the join path inline on each session card: full cards show a "Join Waitlist" entry point reusing the existing name/email form, with a waitlist-specific success message, and display the current waitlist size ("N on waitlist").
- The session list and detail APIs gain an additive, **derived** per-session `waitlistedCount` (filtered relation count computed on read) to serve that display; no persisted counter is added.
- Out of scope: promotion from waitlist (WH-5), cancellation (WH-4), email notification (WH-8), maximum waitlist size, duplicate-registration prevention, authentication, a separate waitlist endpoint or table.

Value: a full session stops turning demand away — every join attempt is captured in an ordered queue that WH-5's promotion and WH-6's organiser view can build on, while the occupancy invariant (`registered <= capacity`, confirmed seats only) stays intact.

## Entities

```mermaid
classDiagram
    direction TB

    class TrainingSession {
        +Int id
        +Int capacity
        +Int registered
        +Int waitlistedCount
    }

    class Registration {
        +Int id
        +Int sessionId
        +String name
        +String email
        +String status
        +DateTime createdAt
    }

    class CreateRegistrationRequest {
        +String name
        +String email
    }

    class RegistrationResult {
        +String kind
        +Registration registration
        +Int position
    }

    class RegistrationResponse {
        +Int id
        +Int sessionId
        +String name
        +String email
        +String status
        +DateTime createdAt
        +Int position
    }

    TrainingSession "1" -- "0..*" Registration : has
    CreateRegistrationRequest --> RegistrationResult : validated into
    Registration --> RegistrationResult : carried by
    RegistrationResult --> RegistrationResponse : maps to
```

Conservative design notes:

- `TrainingSession` is **unchanged as a persisted model** — no new columns, no denormalized waitlist counter. Its API payload gains only a **derived** `waitlistedCount` (filtered relation count, computed on read, never stored); `capacity`/`registered` keep serving the list endpoint, admin route, card UI, and seed exactly as before.
- `Registration` is **unchanged structurally** — the `status` column reserved by WH-2 ("Lifecycle states arrive with WH-3/WH-4") is simply given its intended values. No new column, no position column, no new table.
- `RegistrationResult` is a **service-to-route transport type only** (a discriminated union: `kind: 'confirmed' | 'waitlisted'`, with `position` present only on the waitlisted variant); it is not persisted and introduces no class hierarchy.
- `RegistrationResponse` is the wire shape: the existing registration payload; the `position` field appears **only** on the 202 response (mirroring the 201 body plus `position`). No DTO classes or mapper layers.
- Waitlist ordering anchor is `Registration.createdAt` — the same anchor WH-5's "first by `createdAt`" promotion will use. Position is computed at write time inside the transaction and returned; it is not stored.

## Approach

1. **API Design — reinterpret the capacity fork on the existing endpoint:**
   - `POST /api/training-sessions/:id/registrations` keeps its path, body `{ name, email }`, validation, and 404 semantics (non-numeric `:id` → 404, unknown id → 404) exactly as delivered by WH-2.
   - `GET /api/training-sessions` and `GET /api/training-sessions/:id` gain an additive, derived `waitlistedCount` per session (filtered relation count) so full cards can display the waitlist size; all existing fields are unchanged.
   - New status contract: **201** with the full registration record (`status: "confirmed"`) when a seat is available; **202** with the registration record plus `position` (`status: "waitlisted"`) when the session is full; 400 for missing/empty/malformed fields; 404 as above; 500 with `{ error: 'Failed to register for training session' }` on unexpected failure. **409 is retired on this endpoint** — full sessions now succeed with a waitlist entry.
   - Decision: the route stays translation-only — it maps a service-returned outcome kind to 201 vs 202 and never re-decides capacity. The deliberate `$queryRawUnsafe` SQL-injection exercise in `GET /search` is left untouched; session `status` remains display-only and does not gate joining.

2. **Data Processing — one transaction, two outcome branches:**
   - `createRegistration` keeps its WH-2 shape: validation before any DB access, existence pre-check (missing session → 404, never a misleading capacity response), then one `prisma.$transaction`.
   - Inside the transaction, the existing conditional update stays the sole arbiter of the fork: `tx.trainingSession.updateMany({ where: { id, registered: { lt: capacity } }, data: { registered: { increment: 1 } } })`. Affected rows > 0 ⇒ confirmed path: insert the registration with `status: 'confirmed'` (counter and row commit together, exactly as today). Affected rows = 0 ⇒ waitlist path: **no session update, no counter change** — count the session's existing `status: 'waitlisted'` rows via `tx.registration.count`, insert the new registration with `status: 'waitlisted'`, and return `position = count + 1`.
   - Atomicity: the fork is decided by the in-transaction conditional update only (never by the pre-check's snapshot), so a session that fills between pre-check and transaction still forks correctly. Both branches commit or roll back as one unit.

3. **Business Logic — status vocabulary migration:**
   - The confirmed-state value `"registered"` (the WH-2 interim default) becomes `"confirmed"`, matching the AC and the vocabulary of WH-5/WH-6/WH-9. The rename lands in the same change as the waitlist values so no story ships a split vocabulary.
   - `cancelled` is reserved in documentation/comments for WH-4; nothing writes it in this story.
   - Duplicates remain allowed: the same email can hold a confirmed seat and/or waitlist positions for the same session; the waitlist is unbounded (max size explicitly out of scope). Position is per-session, 1-indexed, ordered by join time.
   - Validation failures (400) still occur before any state change — including on full sessions, so a malformed join attempt yields 400, never a waitlist entry.

4. **Frontend — one form, two entry points:**
   - `TrainingSessionCard` reuses the existing inline name/email form for both flows. Non-full cards keep "Register"; **full cards show "Join Waitlist"** instead of hiding all registration UI. The "Full" badge stays (it explains why only the waitlist is offered). The submit button label follows the entry point ("Join Waitlist" / "Joining..."). Full cards also display the current waitlist size ("N on waitlist"), read from the list API's derived `waitlistedCount`.
   - The handler treats both 201 and 202 as success and branches on `res.status`: 201 → confirmed success message; 202 → waitlist success message ("You're on the waitlist for [title]. We'll let you know if a spot opens up." — aligned with WH-8's future copy). This adds a success-message state the current card lacks (AC requires the waitlisted message; the confirmed message restores WH-2's confirmation intent in the same state machine).
   - The 409 error mapping is removed (that status can no longer occur); 400/404/generic mappings stay. `onRegistered()` still refetches the list after either outcome so counts stay server-authoritative (waitlist joins leave them unchanged, and the refetch is harmless).

5. **Schema delivery and testing strategy:**
   - The schema change is only the `status` default (`"registered"` → `"confirmed"`) plus its comment; applied with `prisma db push` + `prisma generate`, then **re-seed** (`make reset-db` or `prisma db seed`) so existing dev-DB fixture rows carry the new value.
   - The seed's full-session fixture (`registered === capacity`) becomes the waitlist test target; waitlist tests join it two or more times and clean up via the existing `test-` email-prefix `afterEach`, restoring nothing on the session (waitlist joins touch no session row).
   - Update the WH-2-pinned tests as in-scope deliverables: the 409 integration test becomes the 202 waitlist test; the `'registered'` status assertions become `'confirmed'`; unit tests gain the waitlist branch (mocked `registration.count`). New tests pin position ordering, counter-untouched-on-waitlist, and 400-before-fork on a full session.

## Structure

### Inheritance Relationships
1. No new interfaces, abstract classes, or inheritance — the service layer stays plain exported functions and Express handlers, matching the codebase shape.
2. `RegistrationResult` is a TypeScript discriminated union type (transport-only), not a class; it lives beside the service functions it is returned by.
3. `Registration` remains a standalone Prisma model related to (not extending) `TrainingSession`; the frontend `Registration` interface in `app/src/types/index.ts` stays a plain type.

### Dependencies
1. `POST /:id/registrations` route handler in `training-sessions.ts` calls `createRegistration` from `trainingSessionService.ts` and maps the returned `RegistrationResult` to 201/202.
2. `createRegistration` depends on the shared Prisma client via `findUnique` + `$transaction` (`trainingSession.updateMany`, `registration.count`, `registration.create`).
3. `TrainingSessionCard` keeps its current props (`session`, `onRegistered`); the waitlist entry point and success messages are internal state, not new props.
4. `TrainingSessionsPage` is unchanged — it already refetches via `onRegistered`.
5. Integration tests depend on `src/app` + the shared SQLite database; unit tests mock `src/lib/prisma` at the service boundary (factory gains `registration.count`).

### Layered Architecture
1. Controller Layer (Express routes): parse `:id` (non-numeric → 404), parse JSON body, map the service outcome to 201 (confirmed) / 202 (waitlisted) / 400 / 404 / 500 with `{ error: string }` bodies on failures; no business rules in the route.
2. Service Layer (`trainingSessionService.ts`): input validation, session existence check, atomic capacity fork, waitlist position computation, and both registration inserts inside one transaction; throws `{ status, error }` for failures, resolves `RegistrationResult` for successes.
3. Repository Layer (Prisma client): `trainingSession.findUnique`, conditional `trainingSession.updateMany`, `registration.count`, `registration.create` — no raw SQL on this path.
4. Data Access Layer (SQLite via `prisma db push`): `training_sessions` unchanged; `registrations` revalues its `status` default and vocabulary.
5. Presentation Layer (`app/`): `TrainingSessionsPage` (data ownership + refetch, unchanged) → `TrainingSessionCard` (inline form with Register/Join Waitlist entry points, per-outcome success messages, inline errors) → existing CSS files for styling.
6. Error Handling: route-level try/catch with hand-written `{ error }` responses; the global handler in `app.ts` is intentionally not used for this endpoint (it exposes `err.stack`).

## Operations

### Update Schema - `api/prisma/schema.prisma`
1. Responsibility: migrate the `Registration.status` default to the WH-3 lifecycle vocabulary; change nothing else.
2. In the `Registration` model, change `status String @default("registered")` to `status String @default("confirmed")` and update the adjacent comment to document the lifecycle values (`confirmed | waitlisted` live now, `cancelled` reserved for WH-4) and that the default reflects the common (confirmed) path.
3. No new fields, no new models, no changes to `TrainingSession`.
4. Apply with `pnpm exec prisma db push` then `pnpm exec prisma generate` (from `api/`); re-seed afterwards (next task) so fixture rows carry the new values.

### Update Seed - `api/prisma/seed.ts`
1. Responsibility: keep seeding green under the new vocabulary and keep the full-session fixture valid as the waitlist test target.
2. Change the two fixture registration rows' `status: 'registered'` to `status: 'confirmed'` (they hold confirmed seats on the full fixture).
3. Update the fixture comment to state its dual role: 409-era full-session tests are gone; it now serves the 202 waitlist tests.
4. Verify: `pnpm exec prisma db seed` completes with no errors; `GET /api/training-sessions` still returns the expected shape and the fixture still reports `registered === capacity`.

### Update Service - `createRegistration` in `api/src/services/trainingSessionService.ts`
1. Responsibility: own validation, existence, the atomic capacity fork, the waitlist position, and both registration writes.
2. Add and export the transport type beside the function:
   ```ts
   export type RegistrationResult =
     | { kind: 'confirmed'; registration: Registration }
     | { kind: 'waitlisted'; registration: Registration; position: number }
   ```
   (importing Prisma's `Registration` type from `@prisma/client`).
3. Signature: `export async function createRegistration(sessionId: number, name: string, email: string): Promise<RegistrationResult>` — same parameter list as today; rejections remain `{ status: number, error: string }` throws.
4. Logic, in order:
   - **Input validation (before any DB access):** unchanged — trim `name`/`email`; empty-after-trim → `{ status: 400, error: 'Name and email are required' }`; email not matching `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` → `{ status: 400, error: 'Invalid email format' }`.
   - **Existence pre-check:** unchanged — `prisma.trainingSession.findUnique({ where: { id: sessionId } })`; `null` → `{ status: 404, error: 'Training session not found' }`.
   - **Atomic fork:** inside `prisma.$transaction(async (tx) => { ... })`:
     1. `const updated = await tx.trainingSession.updateMany({ where: { id: sessionId, registered: { lt: session.capacity } }, data: { registered: { increment: 1 } } })` — unchanged conditional update; it remains the only capacity decision.
     2. If `updated.count > 0` (confirmed path): `const registration = await tx.registration.create({ data: { sessionId, name: trimmedName, email: trimmedEmail, status: 'confirmed' } })`; return `{ kind: 'confirmed', registration }`.
     3. If `updated.count === 0` (waitlist path — session exists but is full): `const waitlistedCount = await tx.registration.count({ where: { sessionId, status: 'waitlisted' } })`; `const registration = await tx.registration.create({ data: { sessionId, name: trimmedName, email: trimmedEmail, status: 'waitlisted' } })`; return `{ kind: 'waitlisted', registration, position: waitlistedCount + 1 }`. **No session row is touched in this branch.**
   - **Failure handling:** transaction failures propagate to the route's catch → 500. The 409 throw is removed — the full branch no longer fails.
5. Constraints: never read-then-write the counter outside the transaction; never decide the fork from the pre-check snapshot; no `$queryRaw`/`$queryRawUnsafe`; the position is computed and returned, never persisted.
6. Annotations: none (plain exported async function, matching `getAllSessions` / `getSessionById`).

### Update Route - `POST /:id/registrations` in `api/src/routes/training-sessions.ts`
1. Responsibility: HTTP translation only — parameter parsing, outcome-to-status mapping, response bodies.
2. Handler logic (supersedes the current 201-always shape):
   - `const id = parseInt(req.params.id, 10)`; if `isNaN(id)` → `res.status(404).json({ error: 'Training session not found' })` (unchanged, pinned by test).
   - Destructure `{ name, email }` from `req.body ?? {}` (unchanged).
   - `const result = await createRegistration(id, name, email)`:
     - `result.kind === 'confirmed'` → `res.status(201).json(result.registration)`.
     - `result.kind === 'waitlisted'` → `res.status(202).json({ ...result.registration, position: result.position })`.
   - `catch (error)`: if it carries a numeric `status`, `res.status(err.status).json({ error: err.error })`; otherwise `console.error('Error creating registration:', error)` and `res.status(500).json({ error: 'Failed to register for training session' })` (unchanged).
3. Response contract: 201 = full registration record with `status: 'confirmed'`; 202 = the same record shape with `status: 'waitlisted'` plus `position` (a superset of the AC's `{ status: "waitlisted", position: N }`). The 409 mapping no longer exists on this endpoint.

### Update Service Reads - `getAllSessions` and `getSessionById` in `api/src/services/trainingSessionService.ts`
1. Responsibility: expose the per-session waitlist size to the list/detail APIs without persisting a counter.
2. In `getAllSessions`, change the `findMany` call to include a filtered relation count: `{ orderBy: { date: 'asc' }, include: { _count: { select: { registrations: { where: { status: 'waitlisted' } } } } } }`, then map each result so the returned object carries `waitlistedCount` (from `_count.registrations`) with the `_count` key stripped; all existing fields stay byte-identical.
3. Apply the same include + mapping in `getSessionById` so the detail endpoint stays symmetric (`null` still maps to `null`).
4. Constraints: derived on read only — never store or increment a waitlist counter; no changes to the `TrainingSession` table; no raw SQL.

### Update Frontend Types - `app/src/types/index.ts`
1. Add `waitlistedCount: number` to the `TrainingSession` interface (derived API field; keep all existing fields).
2. Keep the existing `Registration` interface unchanged.
3. Add a transport type for the 202 payload:
   ```ts
   export interface WaitlistedRegistration extends Registration {
     position: number
   }
   ```

### Update Component - `app/src/components/TrainingSessionCard.tsx`
1. Responsibility: both entry points (Register / Join Waitlist), per-outcome success feedback, inline errors.
2. Local state: keep `showForm`, `name`, `email`, `submitting`, `formError`; add `successMessage: string | null` (initial `null`).
3. Render changes:
   - The full-session branch (currently renders nothing but `formError`): show a "Join Waitlist" button (`className="session-card__register"`, label `Join Waitlist`) that sets `showForm(true)` — the same form then renders with submit label `Join Waitlist` (`Joining...` while in flight). Keep the existing `Full` badge; do **not** render the "Register" label on full cards. When full, also render the waitlist size near the join entry point: `session.waitlistedCount` with copy `N on waitlist` (e.g. "3 on waitlist"; show "0 on waitlist" is unnecessary — hide the label when the count is 0).
   - The non-full branch is unchanged: "Register" reveals the same form, submit label `Register`/`Registering...`.
   - Reset `successMessage` to `null` whenever the form is (re)opened.
   - When `successMessage` is set: render `<p className="session-card__success" role="status">{successMessage}</p>` in place of the form (both full and non-full branches).
4. Submit handler (`handleSubmit`, same fetch URL/method/body as today):
   - Guard `if (submitting) return`; `setSubmitting(true)`; `setFormError(null)`; keep `e.preventDefault()`.
   - On `res.status === 201`: `setSuccessMessage("You're registered! We'll see you there.")`, hide the form, clear `name`/`email`, call `onRegistered()`.
   - On `res.status === 202`: parse the body as `WaitlistedRegistration`; `setSuccessMessage(`You're on the waitlist for ${session.title}. We'll let you know if a spot opens up.`)`, hide the form, clear the fields, call `onRegistered()`. (The refetch keeps counts server-authoritative; waitlist joins leave them unchanged.)
   - Non-ok otherwise: keep the 400 (server `error` text) and 404 mappings; **delete the 409 branch**; anything else / network failure → `'Something went wrong. Please try again.'`. Wrap in `try/catch`; `finally { setSubmitting(false) }`.
5. Styling: add `.session-card__success` (and reuse existing button classes for the waitlist entry point) in `app/src/components/TrainingSessionCard.css`, reusing current colours/spacing; no new CSS framework.

### Update Page - `app/src/pages/TrainingSessionsPage.tsx`
1. No changes required — `fetchSessions(false)` via `onRegistered` already refreshes after any registration outcome. Verify only that nothing here assumes 201-only success.

### Update Integration Tests - `api/tests/integration/training-sessions.test.ts`
1. Responsibility: pin the new 201/202 contract, position ordering, and the counter invariant; leave the shared dev DB as found.
2. Update the existing WH-2-pinned cases:
   - "returns 201 with the created registration": change the `status` assertion from `'registered'` to `'confirmed'`.
   - "returns 409 when the session is full…" → replace with: **"returns 202 with a waitlisted registration when the session is full, and leaves registered unchanged"** — `POST { name: 'Test Attendee', email: 'test-waitlist1@example.com' }` against `getFullSession()` → `expect(res.status).toBe(202)`, body has `status: 'waitlisted'`, `position` is a number ≥ 1, `id`/`sessionId`/`name`/`email`/`createdAt` present; follow-up `GET` confirms `registered` equals the original value.
3. New cases (same `describe`, same `test-` email prefix + existing `afterEach` cleanup):
   - **Position ordering**: two POSTs to the full fixture with distinct `test-` emails → first returns `position: 1`, second `position: 2` (positions are per-session and 1-indexed; the cleanup `deleteMany` removes both rows so the fixture's waitlist is empty for the next test).
   - **Validation still precedes the fork on a full session**: `POST {}` to the full fixture → 400 with `error` defined (never a waitlist entry).
   - **Confirmed join when a seat exists**: `POST` to a non-full session → 201 with `status: 'confirmed'` (this is the updated 201 case; the existing counter-increment test stays and continues to assert `registered + 1`).
   - **Derived waitlist size**: after two waitlist joins on the full fixture, `GET /api/training-sessions` (and `GET /api/training-sessions/:id`) reports that session's `waitlistedCount` as 2 — asserted inside the same test before the `afterEach` cleanup, so it never depends on rows left by other tests.
4. All write tests keep the `test-` email prefix; no seeded session other than the full fixture is written to; no counter restoration is needed for waitlist tests (they never touch the counter).

### Update Unit Tests - `api/tests/unit/trainingSessionService.test.ts`
1. Extend the `jest.mock('../../src/lib/prisma')` factory: `registration: { create: jest.fn(), count: jest.fn() }` (both the top-level mock and the `mockTx` handed to `$transaction`).
2. Update the existing `getAllSessions` cases: the mock now resolves objects carrying `_count.registrations`; expect `findMany` to have been called with the new `include`/`_count` argument and the resolved sessions to carry `waitlistedCount` with `_count` stripped.
3. Update the confirmed-path case: `updateMany` → `{ count: 1 }`; `create` resolves a registration with `status: 'confirmed'`; expect `createRegistration(...)` to resolve `{ kind: 'confirmed', registration }` and `registration.count` **not** to have been called.
4. Replace the 409 case with the waitlist case: `updateMany` → `{ count: 0 }`, `count` → e.g. `2`, `create` resolves a registration; expect resolution `{ kind: 'waitlisted', registration, position: 3 }`, `create` called with `status: 'waitlisted'`, `count` called with `{ where: { sessionId, status: 'waitlisted' } }`, and no further session updates.
5. Add the first-in-queue case: `count` → `0` ⇒ `position: 1`.
6. Keep unchanged: the 400 validation cases (asserting zero Prisma calls) and the 404 case (`findUnique` → `null`).
7. `afterEach(() => jest.clearAllMocks())` per the existing file.

### Execution Order
1. Prisma schema (`status` default + comment) + `db push` + `generate` → 2. seed fixture status values + re-seed → 3. service (`RegistrationResult` type, waitlist branch, `waitlistedCount` reads) → 4. route (201/202 mapping, 409 removal) → 5. frontend types → 6. card component + CSS (Join Waitlist entry point, success messages, waitlist-size display, 409 mapping removal) → 7. unit tests → 8. integration tests → 9. run `make test` and `make lint` → 10. manually verify in the browser: register on a non-full session, fill a session, join its waitlist, confirm the messages, waitlist-size display, and untouched counts.

## Norms

1. **Annotation/typing standards**: no decorators; plain exported async functions in the service layer, explicitly typed `(req: Request, res: Response)` handlers, `interface`/union types on both sides of the wire. No `any` anywhere (team norm 1) — the 202 body is typed via the `WaitlistedRegistration` interface, the service result via the `RegistrationResult` union.
2. **Dependency injection**: import the singleton Prisma client from `api/src/lib/prisma.ts` (never instantiate `PrismaClient` in src); unit tests mock that module path exactly as the existing suite does.
3. **Exception handling**:
   - Service failures stay plain `{ status: number, error: string }` throws; successes now resolve a typed result — the route is still the only place that maps either to HTTP.
   - Error bodies are always `{ error: string }`; messages are user-safe (no stack traces, SQL, or Prisma internals); unexpected failures log via `console.error` with a generic client message.
   - All endpoint failures are handled inside the route handler; never rely on the global handler in `app.ts` (it exposes `err.stack`). No custom exception class hierarchy is introduced.
4. **Data validation**: validate in the service before any write; trim then check non-empty; the existing email regex; `parseInt(..., 10)` + `isNaN` for route params; never trust client-side button state.
5. **Write integrity**: all writes go through the single `$transaction`; the capacity fork uses the conditional `updateMany` with `increment` (never read-then-set); the waitlist branch performs `count` + `create` only — it must contain no `trainingSession` write. No `$queryRaw`/`$queryRawUnsafe` on any new code path.
6. **Status vocabulary**: the literal strings `'confirmed'` and `'waitlisted'` are the only values written in this story; `'cancelled'` is mentioned in comments only (WH-4). Keep values as plain strings (no Prisma enum) to match `TrainingSession.status`/`deliveryMode` conventions and keep unit-test mocks trivial.
7. **Logging**: `console.error('Error <action>:', error)` in route catch blocks only; no logging of attendee email contents.
8. **Documentation/comments**: comment only non-obvious intent (why the conditional update is the fork, why the waitlist branch must not touch the session row, why position is computed not stored, why the full fixture exists); update the schema's lifecycle comment to match reality; no JSDoc boilerplate.
9. **Styling**: extend the existing `session-card__*` BEM-ish naming and reuse current colour/spacing values; no new CSS framework or inline style objects.
10. **Testing conventions**: Jest + supertest for integration, mocked-Prisma for unit, `expect(response.body.error).toBeDefined()` on error statuses, `test-` email prefix cleanup, and the shared dev DB left as found. Never disable or loosen a test to get green (team norm 3) — the WH-2-pinned assertions are *updated to the new contract*, not deleted.

## Safeguards

1. **Functional Constraints**:
   - `POST /api/training-sessions/:id/registrations` returns exactly: 201 `{ id, sessionId, name, email, status: 'confirmed', createdAt }` when a seat is available; 202 with the same shape plus `status: 'waitlisted'` and `position` (1-indexed per session) when `registered >= capacity`; 400 for missing/empty/whitespace-only or malformed `name`/`email` (including on full sessions); 404 for non-numeric `:id` and unknown session ids; 500 `{ error: 'Failed to register for training session' }` otherwise. **409 is never returned by this endpoint.**
   - `registered` increments by exactly 1 per **confirmed** registration and never exceeds `capacity`; a waitlisted join changes **no** `TrainingSession` field.
   - Full cards offer only "Join Waitlist" (never a "Register" affordance); non-full cards offer "Register"; both use the same form and both outcomes show an explicit, distinct success message — the waitlist message must never read as a confirmation.
   - Full cards display the waitlist size ("N on waitlist") from the list API's derived `waitlistedCount`, hidden when 0; the value is computed on read and never stored or incremented as a counter.
   - Session `status` does not gate joining; duplicate registrations remain allowed; the waitlist is unbounded.
2. **Performance Constraints**: the write path stays one existence read plus one transaction (conditional update; then either one insert, or one count + one insert) — no full-table scans; the read endpoints add one filtered relation count (`_count`), batched by Prisma into the same query — no N+1 per session.
3. **Security Constraints**: no raw SQL on the new path; never modify the intentional `$queryRawUnsafe` exercise in `GET /search`; responses must not include stack traces, Prisma error details, or SQL; attendee name/email are stored as provided (trimmed) and never interpolated into queries.
4. **Integration Constraints**: `pnpm exec prisma db push` + `generate` must apply cleanly; `pnpm exec prisma db seed` must complete without error; existing GET endpoints, admin routes, and all existing payload fields must remain byte-compatible for current consumers — the session list/detail responses change only additively (the new derived `waitlistedCount`). The dev DB is re-seeded after the status migration (no in-place data migration is required — `make reset-db` is the sanctioned path).
5. **Business Rule Constraints**: full ⇔ `registered >= capacity` is evaluated by the in-transaction conditional update against the stored counter, never from a pre-check snapshot and never from counting registration rows; position = (existing `waitlisted` rows for that session) + 1, computed inside the same transaction as the insert; validation failures occur before any state change; a 400/404 request must leave `registered`, the `registrations` table, and the waitlist untouched.
6. **Exception Handling Constraints**: every non-2xx response from the endpoint is `{ error: string }` with a user-safe message; the endpoint must never fall through to the global error handler; unexpected errors log server-side and return the generic 500 body.
7. **Technical Constraints**: no new architectural layers, routers, endpoints, DI containers, or state libraries; no session detail page/modal/router; no changes to `TrainingSession` columns; no new Prisma models or columns (position is computed, never persisted); no `any` types (team norm 1); no direct Prisma imports in route files (team norm 2); UI double-submit protection via the existing `submitting` flag.
8. **Data Constraints**: `Registration` fields are `sessionId` (required FK), `name`/`email` (required, trimmed non-empty, basic email format), `status` ∈ { `'confirmed'`, `'waitlisted'` } (schema default `'confirmed'`; `'cancelled'` reserved for WH-4), `createdAt` server-generated; FK cascades on session delete; no unique constraint on `email` (duplicates allowed by scope); the position returned for a 202 is a snapshot at join time — no guarantee it stays current after future promotions.
9. **API Constraints**: endpoint path is exactly `POST /api/training-sessions/:id/registrations` under the existing router mount; request body is `{ name: string, email: string }`; responses are JSON with the statuses above; `position` appears only on 202; `waitlistedCount` appears on the session list and detail responses (derived, additive); no API versioning, pagination, or content negotiation.
10. **Test & Environment Constraints**: integration tests must leave the shared dev SQLite database as found (`test-` email prefix cleanup; only the seed's full fixture is written to); waitlist position tests must not depend on rows left by earlier tests; the deliberate SQL-injection exercise and other Workshop seed vulnerabilities remain untouched; only `api/tests/` suites change — no UI test-runner work in `app/`.
