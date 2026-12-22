---
name: commit
description: Create a local conventional commit for WorkshopHub, prefixed with the Jira/ticket key from the branch name (e.g. WH-2). Use when the user asks to commit, save work, or make a git commit. Never pushes.
---

# Commit – WorkshopHub

Safe, local commit only. This skill never pushes.

## Rules

- **Refuse on `main`.** If the current branch is `main` (or there is no branch, i.e. detached HEAD), explain that commits must go on a feature branch and stop.
- **Never push.** Stop after `git commit`.
- **Never bypass hooks.** No `--no-verify`, no `--no-gpg-sign`, no skipping hooks by any other means. If a hook fails, report the output and stop. Fix the cause, then commit again.
- **Never commit secrets or local config.** Do not stage `.env` / `.env.*` (except `.env.example`), `*.pem`, `*.key`, `database/*.sqlite*`, `api/database/*`, `.claude/settings.local.json`, `node_modules/`, or any file containing credentials or tokens. If one is already staged, unstage it and warn the user.
- **Do not amend** or rewrite history unless the user explicitly asks.
- **Do not invent a ticket number.** If the branch has none, ask the user.

## Workflow

### 1. Check the branch

```sh
git rev-parse --abbrev-ref HEAD
```

- `main` or `HEAD`: refuse and stop (see Rules).
- Extract the ticket key with a case-insensitive match on the branch name: `wh-(\d+)` at the start of the name. Normalise to uppercase, so `wh-2-employee-can-register-…` becomes `WH-2`.
- No match: ask the user for the ticket number (e.g. `WH-2`) before going further. Do not guess from other sources.

### 2. Show status and a diff summary

```sh
git status --short
git diff --stat
git diff --cached --stat
```

Show the user the output and a one-line summary of what changed. If there is nothing to commit (clean tree, nothing staged), say so and stop.

### 3. Check for secrets

Scan the files that would be committed, both staged and unstaged, for:

- Forbidden paths from the Rules above.
- Content patterns in the diff: `-----BEGIN`, `AKIA[0-9A-Z]{16}`, and assignments to names like `api_key`, `secret`, `token`, or `password` with a non-placeholder value.

If anything matches, stop, name the file and the reason, and ask the user what to do. Do not commit it.

### 4. Stage relevant files

- If something is already staged, leave the index as it is and commit only that. Ask before adding anything else.
- If nothing is staged, ask the user which files to include, then stage those paths only: `git add <path> …`. Never use `git add -A` or `git add .`.
- Re-run `git diff --cached --stat` to confirm the staged set.

### 5. Propose the message and confirm

Message format:

```
WH-<N> <type>(<scope>): <subject>
WH-<N> <type>: <subject>
```

- `<type>`: `feat`, `fix`, `docs`, `chore`, `refactor`, `test`, or `ci`.
- `<scope>` is optional. Use a short noun such as `ui`, `api`, `registration`.
- `<subject>`: imperative, lowercase first word, no trailing period, 72 characters or fewer for the whole first line.
- Example: `WH-2 feat(ui): add capacity progress bar to session card`

Show the exact message and the staged file list. Ask the user to confirm or revise the message (use AskUserQuestion). Do not commit until they approve.

### 6. Commit

```sh
git commit -m "<approved message>

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

- Use the approved subject as the first line. Keep the Co-Authored-By trailer.
- If a pre-commit hook fails, the Husky branch-name check or the REASONS lint on `spdd/prompt/` is the usual cause. Report the output and stop.

### 7. Report and stop

```sh
git log -1 --stat
git status --short
```

Show the commit hash, message, and file list, and say the commit is local only. Do not run `git push`, and do not offer to push unless the user asks.
