---
description: Kick off a Jira story - read issue, move to In Progress (or comment), save spec, create branch
allowed-tools: AskUserQuestion, Bash, mcp__atlassian__getJiraIssue, mcp__atlassian__addCommentToJiraIssue, mcp__atlassian__transitionJiraIssue
---

# Kick off a Jira story – WorkshopHub

Kick off Jira issue `$ARGUMENTS` (e.g. `WH-2`) using the Atlassian MCP tools.

The issue key is `$ARGUMENTS`. If no argument was given, use AskUserQuestion to ask for the issue key and stop until answered.

## Workflow

1. **Read the issue:**
   - Use `mcp__atlassian__getJiraIssue` to read the issue content.
   - Show the key, title, current status/column, description, and acceptance criteria to the user.

2. **Check and update the status:**
   - Check the current status of the card.
   - If it is **not** already in the `In Progress` column, use the transition tool (`mcp__atlassian__transitionJiraIssue`) to move it to `In Progress`. Confirm the new status afterwards.
   - If it is **already** in the `In Progress` column, do not transition. Instead leave a comment on the issue via `mcp__atlassian__addCommentToJiraIssue` noting the kickoff attempt (e.g. "Kickoff started from this card; already In Progress, no transition needed.").
   - Do not move the issue to any other column.

3. **Clarify:**
   - Use the AskUserQuestion tool for clarifications (scope, acceptance criteria, approach) before creating any files or the branch. Do not assume ambiguous requirements.

4. **Save the story:**
   - Save the story as a markdown file in `./stories`, named `wh-{id}-{desc}.md` (lowercase, hyphen-slug of the issue title, e.g. `./stories/wh-2-employee-can-register-for-an-available-training-session.md`).
   - Include: issue key, title, status, issue URL/key as source reference, summary, acceptance criteria, and any clarification notes from step 3.
   - Create `./stories` if it does not exist.

5. **Create branch and stop:**
   - Create and checkout branch `wh-{id}-{desc}`, matching the story file slug and the pre-commit branch pattern `wh-<segment>-<segment>`:
     ```sh
     git checkout -b wh-2-employee-can-register-for-an-available-training-session
     ```
   - Confirm the branch name with `git branch --show-current` and show it to the user.
   - Stop. Do not implement, commit, or push.
