# qqq-frontend-next

Level: Installed by others

## Before editing

Read [README.md](README.md), [CONTRIBUTING.md](CONTRIBUTING.md) for setup and conventions on this branch.
Apply the existing project instructions in [AGENT-NOTES.md](AGENT-NOTES.md) and [CLAUDE-NOTES.md](CLAUDE-NOTES.md).
Edit the notes when project rules change. Keep `CLAUDE.md` as the single `@AGENTS.md` import.

## Where to work

Key files and directories include `src/`, `dynamic-components/`, `tests/`, `standalone/`.
For a UI change, check affected routes with an isolated browser profile and fixture data.

## Checks

For `package.json`, run `pnpm run lint`, then `pnpm run typecheck`, then `pnpm run test`.
Run `git diff --check` and report failed or skipped checks, including any missing prerequisites.

## Differences

Check `.gitea/workflows/` and `.github/workflows/` separately before changing automation.
