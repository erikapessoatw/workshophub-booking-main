# SPDD Analysis: Waitlist when a training session is full (WH-3)

## Original Business Requirement

Source: Trello card **WH-3: Waitlist when a training session is full** on the
"Workshop Hub - AIFSD" board (https://trello.com/c/xgChM1XB/7-wh-3-waitlist-when-a-training-session-is-full),
list "To Do", Type: Story, Priority: Medium.

### Context

After WH-2 is implemented, a session can fill up. When a session reaches capacity, subsequent
employees who want to attend should be placed on a waitlist rather than being turned away. This
ensures demand is captured and can be fulfilled if a registered employee cancels (WH-4 → WH-5).

This is a **trainee exercise story**. It is not implemented in the baseline template.

### Description

As an employee, I want to join a waitlist for a full training session so that I can attend if a
place becomes available.

When a session is full, an employee can join the waitlist. The system records their position and
informs them they are waitlisted, not confirmed.

### Acceptance Criteria

- [x] When `registered >= capacity`, new registrations are added to the waitlist
- [x] The waitlisted employee sees a message confirming they are waitlisted (not confirmed)
- [x] The session card shows a "Join Waitlist" option when the session is full
- [x] `POST /api/training-sessions/:id/registrations` returns HTTP 202 with
  `{ status: "waitlisted", position: N }` when full
- [x] Waitlisted registrations have status `waitlisted` in the database
- [x] Confirmed registrations have status `confirmed`

### Out of Scope

- Promotion from waitlist (WH-5)
- Cancellation (WH-4)
- Email notification (WH-8)
- Maximum waitlist size

### Suggested Tests

- `POST` when session is full → 202 with `status: "waitlisted"`
- `POST` when session has space → 201 with `status: "confirmed"`
- Waitlisted count is tracked separately from registered count
- Position in waitlist is correct (1st, 2nd, etc.)

### Data Model Hint

The `Registration` model should include a `status` field: `confirmed | waitlisted | cancelled`.

---

## Domain Concept Identification

### Existing Concepts (from codebase)

- **TrainingSession**: the bookable workshop entity — carries `capacity` and the denormalized
  `registered` counter that is the single source of truth for occupancy (list endpoint, admin
  route, card UI, and seed all read it). Unchanged by this story.
- **Registration**: the persisted record of one employee's claim on one session
  (`api/prisma/schema.prisma:32`). Introduced by WH-2 with a free-text `status` field defaulting
  to `"registered"` — the schema comment explicitly says "Lifecycle states arrive with WH-3/WH-4;
  reserved now to avoid schema churn." This story cashes in that reservation.
- **Capacity guard**: the conditional-update pattern in `createRegistration`
  (`api/src/services/trainingSessionService.ts:36-55`) — an `updateMany` with
  `registered < capacity` inside a `$transaction`; the affected-row count is the authorization to
  insert. Today a zero count means "throw 409"; under WH-3 it becomes the fork between the
  confirmed path and the waitlist path.
- **Route/service split**: routes translate service outcomes to HTTP; services own validation and
  Prisma access; failures are plain `{ status, error }` throws.
- **Inline registration form (UI)**: `TrainingSessionCard` reveals name/email fields on
  "Register", disables the flow when `spotsLeft <= 0`, and maps 400/409/404 to inline messages;
  `TrainingSessionsPage` refetches the list on success so counts stay server-authoritative.
- **Full-session seed fixture**: a purpose-made session with `registered === capacity` (plus two
  matching `Registration` rows) exists in `api/prisma/seed.ts:74-103` so full-session tests need
  no shared-state mutation. It becomes the natural waitlist test target.
- **Test suites**: supertest integration tests (`api/tests/integration/training-sessions.test.ts`)
  that clean up by `test-` email prefix, and mocked-Prisma unit tests
  (`api/tests/unit/trainingSessionService.test.ts`). Both currently pin the WH-2 contract
  (`status: 'registered'`, 409 when full).
- **Prior SPDD artifacts**: `spdd/analysis/GGQPA-XXX-...-employee-session-registration.md` and
  `spdd/prompt/GGQPA-XXX-...-api-employee-session-registration.md` define the WH-2 conventions
  this story extends (same endpoint, same transaction shape, same inline-form UI).

### New Concepts Required

- **Waitlist**: the ordered set of waitlisted registrations for one session. Not a new table —
  per the card's Data Model Hint it is the subset of `Registration` rows whose status is
  `waitlisted`, ordered by join time.
- **Waitlist position**: the 1-indexed ordinal (1st, 2nd, …) returned to the employee as
  `position: N`. New concept; needs a decision on whether it is derived at write time, computed
  on read, or persisted (see Strategic Approach).
- **Registration status lifecycle**: the value set `confirmed | waitlisted | cancelled`.
  `waitlisted` and `confirmed` arrive with this story; `cancelled` is reserved for WH-4. This
  **renames** the current confirmed-state value from `"registered"` to `"confirmed"` — a data
  and contract migration, not just an addition.
- **202 Accepted outcome**: a new success status code for the existing endpoint — semantically
  "accepted but not confirmed" — replacing WH-2's 409 conflict for the full-session case.
- **"Join Waitlist" interaction (UI)**: when a session is full, the card currently shows a "Full"
  badge and hides the form entirely; WH-3 requires an active join path instead — a "Join
  Waitlist" option that submits the same name/email flow and reports the waitlisted outcome.

### Key Business Rules

- **Full ⇒ waitlist, not rejection** (governs Registration, capacity guard): when
  `registered >= capacity`, a new valid registration is recorded with status `waitlisted`; it
  must **not** increment the session's `registered` counter.
- **Occupancy invariant unchanged** (governs TrainingSession): `registered` counts confirmed
  seats only and can never exceed `capacity`. The waitlist is intentionally outside this
  invariant.
- **Waitlisted count is separate** (governs Registration vs TrainingSession): the suggested
  tests state waitlisted entries are tracked separately from `registered` — i.e. no waitlist
  length leaks into the occupancy counter or the card's "N / M registered" display.
- **Position is per-session and ordered** (governs waitlist): positions are 1-indexed and follow
  join order (the AC example "1st, 2nd"). Ordering anchor is join time, consistent with WH-5's
  later "first waitlisted by `createdAt`" promotion rule.
- **Confirmed vs waitlisted is explicit** (governs Registration.status): a registration the
  employee sees must be unambiguously one or the other; the UI message must say "waitlisted",
  never a generic success.
- **Implicit — validation still applies**: name/email validation (non-empty, email format) and
  the 404-for-unknown-session rule carry over unchanged to the waitlist path.
- **Implicit — duplicates still allowed**: WH-2 left duplicate prevention out of scope; nothing
  in WH-3 changes that. The same email can hold a confirmed seat and a waitlist position, or
  multiple waitlist positions, for the same session.
- **Implicit — waitlist is unbounded**: "Maximum waitlist size" is explicitly out of scope, so
  the waitlist accepts unlimited joins.
- **Implicit — session `status` still display-only**: neither WH-2 nor WH-3 gates registration
  on the session's `status` field; waitlisting ignores it too.

## Strategic Approach

### Solution Direction

Extend the existing `POST /api/training-sessions/:id/registrations` flow — same endpoint, same
route/service/Prisma layering, same one-transaction shape — by reinterpreting the capacity fork
instead of adding a new endpoint. General data flow stays: route parses → service validates and
decides inside a `$transaction` → route maps the service outcome to 201 (confirmed, counter
incremented) or **202** (waitlisted, counter untouched, position returned) → frontend refetches
and shows the outcome inline on the card. On the frontend, the full-session branch of
`TrainingSessionCard` flips from "hide the form + show Full badge" to "show a Join Waitlist
entry point" reusing the existing name/email form and a waitlist-specific success message.

### Key Design Decisions

- **Reuse the conditional-update fork rather than adding a waitlist endpoint**: the existing
  `updateMany({ registered < capacity })` already atomically distinguishes "seat available" from
  "full" with zero race. Keeping one endpoint means the UI flow, validation, and 404/400
  handling stay single-sourced. Trade-off: WH-2's published contract changes (409 → 202) — but
  the WH-2 story itself pointed at WH-3 for exactly this, and the old behaviour has no other
  consumers in the repo. → **Recommendation: keep one endpoint; the zero-affected-rows branch
  becomes the waitlist path inside the same transaction.**
- **Waitlist representation: status value on `Registration` vs a separate `Waitlist` table**:
  a separate table duplicates the session relationship and forces a union view for WH-6's
  organiser list; the status field was reserved for precisely this in WH-2 (schema comment,
  story clarification 2, and the card's Data Model Hint all agree). → **Recommendation: keep
  one `Registration` table; waitlist membership = `status = 'waitlisted'`; order by
  `createdAt`.**
- **Position: computed inside the write transaction vs persisted column vs derived on read**:
  a persisted position column will develop gaps the moment WH-5 promotes someone, and needs
  rebalancing logic; deriving on read (`count of waitlisted rows joined before this one + 1`)
  is always gap-free but makes the response a computed join. Computing once at write time inside
  the same transaction (count current waitlisted rows, insert with that ordinal) is the least
  machinery that satisfies the AC's response shape, and SQLite's single-writer behaviour keeps
  the count-then-insert race negligible at this scale — a risk to note, not to engineer away.
  → **Recommendation: compute the position inside the existing transaction (count waitlisted
  rows for the session, then insert); do not persist a position column. Re-derive semantics can
  be revisited when WH-5 lands.**
- **Confirmed status value: migrate `"registered"` → `"confirmed"` now vs keep the old value**:
  the AC pins `confirmed`, and WH-5/WH-6/WH-9 all speak the `confirmed` vocabulary. The old
  value exists in three places: the schema default, the seed fixture rows, and the WH-2-pinned
  tests (`status: 'registered'` assertions in both test suites). Deferring the rename splits the
  vocabulary across stories. → **Recommendation: rename now — write `confirmed` for the
  confirmed path, update the schema default, update the seed fixture rows, and update the
  WH-2 tests that pin `'registered'`. The dev DB is disposable (`make reset-db`), so no data
  migration is needed beyond reseeding.**
- **Service→route outcome signalling: keep the `{ status, error }` throw convention vs a typed
  result**: the service currently returns the created registration (route always 201s it) or
  throws. With two success outcomes, the service must tell the route which one occurred.
  A result object carrying the outcome kind plus the registration/position keeps the route
  translation-only and stays unit-testable under the existing mocked-Prisma style. →
  **Recommendation: the service returns an outcome the route can map to 201/202 without
  re-deciding anything; exact shape belongs to the REASONS Canvas.**
- **Frontend: one form, two calls-to-action vs a separate waitlist form**: the waitlist join
  submits the identical `{ name, email }` payload to the identical URL; only the entry-point
  label ("Join Waitlist" when full) and the success message differ. Reusing the form keeps the
  card's state machine unchanged except at the isFull branch. → **Recommendation: reuse the
  existing form component/logic; treat 202 as a success with a waitlist-specific message, and
  replace the 409 error mapping (which can no longer occur) accordingly.**

### Alternatives Considered

- **Separate `POST .../waitlist` endpoint**: rejected — duplicates validation, 404 handling,
  and the frontend flow; the AC explicitly keeps waitlisting on the registration endpoint.
- **Denormalized `waitlistedCount` counter on `TrainingSession`** (mirroring `registered`):
  rejected — no AC or consumer needs a stored waitlist count; the count can be derived, and a
  second denormalized counter doubles the drift risk for WH-5/WH-6 to inherit.
- **Prisma enum for `Registration.status`**: viable (Prisma supports enums on SQLite) but the
  codebase convention is plain strings (`TrainingSession.status`, `deliveryMode` are strings),
  and string comparisons keep the unit-test mocks trivial. Revisit only if invalid states become
  a real risk.

## Risk & Gap Analysis

### Requirement Ambiguities

- **"Waitlisted count is tracked separately from registered count"** — it is unclear whether
  this only means "waitlisted rows must not touch the `registered` counter" (a persistence
  rule, testable via the counter staying flat) or also "the UI must display a waitlist length"
  (no AC requires that display). Needs clarification; the minimal reading (counter untouched) is
  recommended.
- **Position after future promotion** — WH-5 will promote "first by `createdAt`". Does
  `position` need to remain correct over time (e.g. 2nd becomes 1st after a promotion), or is it
  only a snapshot at join time? The AC only tests it at join time; a write-time snapshot is the
  recommended reading, but the decision affects whether WH-5 must re-derive positions.
- **Confirmation message wording for the waitlisted employee** — the AC requires "a message
  confirming they are waitlisted (not confirmed)" but gives no exact copy. WH-8 later suggests
  wording ("You're on the waitlist for [Session title]…"); aligning with it early is sensible but
  needs sign-off.
- **202 response body beyond `status`/`position`** — must it echo the full registration
  (`id`, `sessionId`, `name`, `email`, `createdAt`) like the 201 body, or only the two AC-named
  fields? Recommended: mirror the 201 shape plus `position` for client symmetry; needs
  confirmation in the Canvas phase.
- **Does the "Full" badge stay?** — with a "Join Waitlist" option required on full cards, the
  current "Full" badge (`session-badge--full`) may coexist ("Full — join waitlist") or be
  replaced. Cosmetic; decide in Canvas.

### Edge Cases

- **Exactly-at-capacity race** — two concurrent POSTs to the last seat: the conditional update
  lets exactly one through as confirmed; the loser must land on the waitlist (not 409), and its
  position must not collide with another concurrent waitlist join. SQLite's single-writer
  serialisation makes this near-impossible in practice, but the code path must not assume it.
- **Waitlist join on a session that becomes non-full between pre-check and transaction** — the
  existence pre-check reads `session.capacity` outside the transaction; the fork must be
  decided by the in-transaction `updateMany` result only, never by the pre-check's snapshot.
- **First waitlist join (position 1) vs subsequent joins** — position arithmetic must be
  per-session (count only that session's waitlisted rows), and 1-indexed.
- **Unknown session still 404s** — waitlisting must not swallow the existence check; a full
  *nonexistent* session is still 404.
- **Invalid input on a full session** — validation (400) runs before the capacity fork, so a
  malformed join-waitlist attempt must yield 400, not a waitlist entry.
- **Seed fixture integrity** — the full-session fixture gains waitlisted rows during waitlist
  tests; the existing `test-` email-prefix cleanup already removes them, but any test that
  asserts fixture-adjacent state must not depend on waitlist length left by earlier tests.

### Technical Risks

- **Breaking change to the WH-2 contract (409 → 202, `'registered'` → `'confirmed'`)** — two
  pinned integration tests and one unit test assert the old behaviour
  (`training-sessions.test.ts:172-186`, `trainingSessionService.test.ts:161-172`, and the
  `status: 'registered'` assertions). These must be updated as part of this story, not left
  failing; `make test` is a team norm. Mitigation: treat the test updates as in-scope deliverables
  of WH-3 and keep the seed fixture's status values in sync.
- **Position collision under concurrency** — the count-then-insert position computation is not
  guarded by a conditional update like the counter is. Under SQLite this is effectively
  serialized; if the project ever moves to Postgres, a unique constraint or conditional insert
  would be needed. Mitigation: compute inside the single transaction; note the boundary.
- **Counter/registration drift** — the confirmed path must keep the counter increment and row
  insert in one transaction exactly as today; the waitlist path must touch neither the counter
  nor any session row. Any accidental `registered` bump on waitlist joins would corrupt the
  occupancy invariant every later story trusts.
- **Frontend regression on the disabled-state** — the card currently hides all registration UI
  when full; the change must not accidentally re-enable the "Register" (confirmed) label on full
  sessions — full cards offer *only* "Join Waitlist".

### Acceptance Criteria Coverage

| AC# | Description | Addressable? | Gaps/Notes |
|-----|-------------|--------------|------------|
| 1 | When `registered >= capacity`, new registrations are added to the waitlist | Yes | Fork reuses the existing conditional-update transaction; confirmed path unchanged |
| 2 | The waitlisted employee sees a message confirming they are waitlisted (not confirmed) | Yes | New 202 success branch in the card; exact copy needs sign-off (see Ambiguities) |
| 3 | The session card shows a "Join Waitlist" option when the session is full | Yes | Replaces the hide-form branch at `isFull`; "Full" badge coexistence is cosmetic |
| 4 | `POST .../registrations` returns HTTP 202 with `{ status: "waitlisted", position: N }` when full | Yes | Replaces WH-2's 409; pinned 409 tests must be updated in the same change |
| 5 | Waitlisted registrations have status `waitlisted` in the database | Yes | Value written in the waitlist branch; no schema change needed (status already exists) |
| 6 | Confirmed registrations have status `confirmed` | Yes | Renames the current `'registered'` value; schema default, seed fixture, and WH-2 tests updated; `cancelled` reserved for WH-4 |
