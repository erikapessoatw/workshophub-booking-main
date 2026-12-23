---
name: /finish-dev
id: finish-dev
category: Development
description: Finish development for a WorkshopHub story - full check gate, local conventional commit (never push), Jira transition with summary
---

Finish development for WorkshopHub story `$ARGUMENTS` (e.g. `WH-3`).

**Steps**

1. **Branch check.** The current branch must be a `wh-<segment>-<segment>` feature branch. If it is `main` (or detached HEAD), refuse and stop — work must be committed on a story branch.

2. **Full gate.** Run, from the repo root, and require all green:
   ```sh
   make test
   make lint
   make format-check
   ```
   If anything fails, fix it properly (see the project norms in CLAUDE.md) and re-run. Never bypass a hook, never skip a test, never loosen a type to get green.

3. **Review the diff.**
   ```sh
   git status --short
   git diff --stat
   ```
   Scan for secrets and forbidden paths (`.env*`, `*.sqlite*`, `api/database/*`, `*.key`, `*.pem`, `.claude/settings.local.json`, anything containing credentials). If found, stop and report; do not commit them.

4. **Commit — local only.**
   - Stage only the files belonging to this story. Never `git add -A` or `git add .`.
   - Message: `WH-<N> <type>(<scope>): <subject>` per Conventional Commits (`feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `ci`; optional short scope; imperative lowercase subject, ≤72 chars). Derive `WH-<N>` from the branch name (e.g. `wh-2-...` → `WH-2`), not from guesswork.
   - End the message with the attribution trailer:
     ```
     Co-Authored-By: Claude Code <noreply@anthropic.com>
     ```
   - **Never push.** Never use `--no-verify`. If a pre-commit hook fails, report the output and stop; fix the cause and commit again.

5. **Jira transition.** Using the Atlassian MCP tools:
   - Read the story's current status.
   - If it is `In Progress`, transition it to the board's completion column (e.g. `Done`). If no completion transition is available or several look plausible, do NOT guess — leave a summary comment instead and report the options.
   - Add a summary comment: branch name, commit hash, what shipped, which checks passed.

6. **Report and stop.** Report the branch, commit hash and message, the Jira status now, and the files in the commit. Do not push, do not open a PR, do not start the next story.
