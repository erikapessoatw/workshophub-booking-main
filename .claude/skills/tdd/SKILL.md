---
name: tdd
description: Run ONE red-green TDD slice for a WorkshopHub story — delegate the failing test to the test-writer agent, confirm RED, delegate implementation to the implementer agent, confirm green, stop. One acceptance criterion (or one Operation) per run.
---

# TDD slice – WorkshopHub

One red-green loop per invocation. ONE acceptance criterion (or ONE Operation), then stop.

## Hard rule

**ONE slice per skill run → stop.** Do not start the next slice, criterion, Operation, or story.

## Workflow

### 1. Ask the navigator which ONE slice we are implementing

Ask the navigator (the user) for exactly one slice: a story AC paste, or an Operation / canvas excerpt — whatever they provide. If they hand over several criteria or Operations, ask them to pick one. Do not choose for them and do not bundle slices.

### 2. Build the packet for the agents

Assemble a packet from what the navigator provides. It MAY include any of:

- AC / Operation text (verbatim)
- Requirements
- Entities
- Approach
- Structure
- Norms
- Safeguards
- Out-of-scope do-nots
- Intended module paths

Pass through what the navigator provides — do not strip Approach or Operations, do not summarise them away. Do not invent a whole-story suite or add criteria the navigator did not give.

### 3. Delegate to agent `test-writer`

Invoke the `test-writer` agent with the packet. The test-writer must not read `api/src` — its own boundaries enforce this; do not include implementation source in the packet or weaken its boundaries.

Wait for the test-writer's final reply before continuing.

### 4. Run `make test` — show RED — PAUSE

This skill runs `make test` itself (do not delegate this step). Show the failure output. The new test must be the failing one.

Then **PAUSE** for the navigator to confirm the failure is RED **for the right reason** — the right assertion failing in the right test, not a syntax error, a wrong import, or an unrelated test breaking. Do not implement anything yet. Do not proceed to step 5 without the navigator's explicit confirmation.

If the navigator says the RED is wrong: fix only the test (re-delegate to `test-writer` with the correction), and repeat this step.

### 5. Delegate to agent `implementer`

Only after RED is confirmed. Invoke the `implementer` agent with the **same packet** plus the failing-tests context: the test file path, the `it` case name, and the failure output from step 4.

### 6. Run `make test` again — confirm green

This skill runs `make test` itself. All tests must pass. If anything is still red, send the failure output back to `implementer` and repeat this step. Do not weaken the test to get green.

### 7. STOP

Report the slice that is now green (test file + case name, files changed) and **stop**. Do not start the next slice. If the navigator wants the next slice, they invoke this skill again.
