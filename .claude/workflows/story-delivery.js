export const meta = {
  name: 'story-delivery',
  description: 'Deliver a WorkshopHub story end-to-end: kickoff, SPDD analysis/canvas/generate, sensor-and-fix, then sync and finish. Pass the story key via args, e.g. {storyId: "WH-3"} — never hard-coded.',
  whenToUse: 'Navigator asks to deliver / run / complete a WorkshopHub story (or ticket) end-to-end by its key.',
  phases: [
    {
      title: 'kickoff',
      detail: 'Read the Jira story, move it to In Progress, save the spec, create the feature branch',
    },
    {
      title: 'spdd',
      detail: 'spdd-analysis → spdd-reasons-canvas → spdd-generate, strictly sequential (each consumes the previous output)',
    },
    {
      title: 'sensor',
      detail: 'sensor-and-fix pass over the generated code',
    },
    {
      title: 'finish',
      detail: 'spdd-sync, then finish-dev',
    },
  ],
}

// storyId is a parameter, never hard-coded. Accept either a bare string
// ("WH-3") or an object ({storyId: "WH-3"}).
const storyId = typeof args === 'string' ? args : args?.storyId
if (!storyId) {
  throw new Error(
    'storyId is required. Invoke with args {storyId: "WH-<N>"} (e.g. {storyId: "WH-3"}).'
  )
}

log(`Delivering WorkshopHub story ${storyId} end-to-end`)

// ── Phase 1: kickoff ────────────────────────────────────────────────────────
phase('kickoff')
await agent(
  `Follow the command file .claude/commands/kickoff.md for WorkshopHub story ${storyId}. Read that file first, then execute its workflow for this story (read the Jira issue, move it to In Progress or comment, save the spec, create the branch). Your final text is data for the orchestrator, not a human-facing message: report the branch name, the spec/prompt file paths you created, and the story summary. If the command's clarification step cannot ask the navigator interactively, do NOT guess on ambiguous scope — record the ambiguities in your final reply and proceed only with what is unambiguous.`,
  { label: `kickoff:${storyId}` }
)

// ── Phase 2: spdd (strictly sequential: each step consumes the previous) ────
phase('spdd')
await agent(
  `Follow the command file .claude/commands/spdd-analysis.md for WorkshopHub story ${storyId}. Read that file first, then execute its workflow against the spec and codebase context left by kickoff. Report the enriched-context file path and key business/domain/strategic findings as raw data.`,
  { label: 'spdd-analysis' }
)
await agent(
  `Follow the command file .claude/commands/spdd-reasons-canvas.md for WorkshopHub story ${storyId}. Read that file first, then execute its workflow using the analysis output from the previous step. Report the canvas/prompt file path as raw data.`,
  { label: 'spdd-reasons-canvas' }
)
await agent(
  `Follow the command file .claude/commands/spdd-generate.md for WorkshopHub story ${storyId}. Read that file first, then execute its workflow using the REASONS Canvas prompt produced by the previous step. Report the files generated and their paths as raw data.`,
  { label: 'spdd-generate' }
)

// ── Phase 3: sensor ────────────────────────────────────────────────────────
phase('sensor')
await agent(
  `Follow the command file .claude/commands/sensor-and-fix.md for WorkshopHub story ${storyId}. Read that file first, then execute its workflow over the code this run just generated. Report what the sensor pass found and fixed as raw data.`,
  { label: 'sensor-and-fix' }
)

// ── Phase 4: finish ────────────────────────────────────────────────────────
phase('finish')
await agent(
  `Follow the command file .claude/commands/spdd-sync.md for WorkshopHub story ${storyId}. Read that file first, then execute its workflow to sync the code changes back into the structured SPDD prompt file. Report the updated prompt file path as raw data.`,
  { label: 'spdd-sync' }
)
await agent(
  `Follow the command file .claude/commands/finish-dev.md for WorkshopHub story ${storyId}. Read that file first, then execute its workflow to finish development for this story. Report what finish-dev did (checks run, results) as raw data.`,
  { label: 'finish-dev' }
)

return {
  story: storyId,
  phases: ['kickoff', 'spdd', 'sensor', 'finish'],
  status: 'complete',
}
