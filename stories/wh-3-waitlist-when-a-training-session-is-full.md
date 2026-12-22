# WH-3: Waitlist when a training session is full

## Story metadata

| Field | Value |
| --- | --- |
| Card ID | `6b2a7cc21c1eda28cf0b9cc6` |
| Card ARI | `ari:cloud:trello::card/workspace/6b22e2eeabcb6bf48207944b/6b2a7cc21c1eda28cf0b9cc6` |
| Card URL | https://trello.com/c/xgChM1XB/7-wh-3-waitlist-when-a-training-session-is-full |
| Title | WH-3: Waitlist when a training session is full |
| Status / column | In Progress |
| Board | Workshop Hub - AIFSD |
| Type / Priority | Story / Medium |
| Branch | `wh-3-waitlist-when-a-training-session-is-full` |
| SPDD analysis | `spdd/analysis/WH-3-202612221517-[Analysis]-waitlist-when-session-full.md` |
| SPDD prompt | `spdd/prompt/WH-3-202612221520-[Feat]-api-waitlist-when-session-full.md` |

## Summary

After WH-2, a session can fill up. When a session reaches capacity, subsequent employees who
want to attend should be placed on a waitlist rather than being turned away. This ensures demand
is captured and can be fulfilled if a registered employee cancels (WH-4 → WH-5).

As an employee, I want to join a waitlist for a full training session so that I can attend if a
place becomes available.

When a session is full, an employee can join the waitlist. The system records their position and
informs them they are waitlisted, not confirmed.

This is a **trainee exercise story**. It is not implemented in the baseline template.

## Acceptance Criteria

- When `registered >= capacity`, new registrations are added to the waitlist
- The waitlisted employee sees a message confirming they are waitlisted (not confirmed)
- The session card shows a "Join Waitlist" option when the session is full
- `POST /api/training-sessions/:id/registrations` returns HTTP 202 with
  `{ status: "waitlisted", position: N }` when full
- Waitlisted registrations have status `waitlisted` in the database
- Confirmed registrations have status `confirmed`

## Out of Scope

- Promotion from waitlist (WH-5)
- Cancellation (WH-4)
- Email notification (WH-8)
- Maximum waitlist size

## Suggested Tests

- `POST` when session is full → 202 with `status: "waitlisted"`
- `POST` when session has space → 201 with `status: "confirmed"`
- Waitlisted count is tracked separately from registered count
- Position in waitlist is correct (1st, 2nd, etc.)

## Data Model Hint

The `Registration` model should include a `status` field: `confirmed | waitlisted | cancelled`.

## Clarifications / Notes

Resolved with the requester before the branch was created:

1. **Confirmed status value** — the AC pins `confirmed`; WH-2 wrote the placeholder
   `"registered"`. **Rename now**: confirmed path writes `confirmed`; schema default, seed
   fixture rows, and the WH-2-pinned tests are updated in the same change. `cancelled` stays
   reserved for WH-4.
2. **202 response body** — full registration record (`id`, `sessionId`, `name`, `email`,
   `status`, `createdAt`) plus `position`, mirroring the 201 shape.
3. **Waitlist success message** — WH-8 wording: "You're on the waitlist for [Session title].
   We'll let you know if a spot opens up." No position shown (it is a join-time snapshot).
4. **Waitlist size display** — "waitlisted count tracked separately" means the counter is
   untouched AND full session cards **display the waitlist length** (e.g. "N on waitlist"),
   so the session list API returns a per-session waitlisted count (derived on read via a
   filtered count, not a denormalized counter).
5. **Capacity fork** — the existing conditional-update transaction in `createRegistration`
   stays the sole arbiter: affected rows > 0 → confirmed (counter +1, insert `confirmed`);
   affected rows = 0 → waitlist (count waitlisted rows, insert `waitlisted`, return
   `position = count + 1`, no session row touched). 409 is retired on this endpoint.
6. **Slug** — story file and branch use `wh-3-waitlist-when-a-training-session-is-full`.

## Repo touch points (for implementation)

- `api/src/services/trainingSessionService.ts` — capacity fork, waitlist branch, position.
- `api/src/routes/training-sessions.ts` — 201/202 mapping; 409 removal.
- `api/prisma/schema.prisma` — `status` default `confirmed`; comment update.
- `api/prisma/seed.ts` — fixture rows `confirmed`; full fixture serves waitlist tests.
- `api/src/app.ts` — no change (list endpoint change lives in the service).
- `app/src/types/index.ts` — `WaitlistedRegistration`; `TrainingSession.waitlistedCount`.
- `app/src/components/TrainingSessionCard.tsx` — Join Waitlist entry point, success
  messages, waitlist-size display.
- `api/tests/integration/training-sessions.test.ts`,
  `api/tests/unit/trainingSessionService.test.ts` — WH-2-pinned assertions updated to the
  new contract; new waitlist cases.
