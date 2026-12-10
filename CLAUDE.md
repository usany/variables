# CLAUDE.md

## Git: auto-commit on change

- Commit once per turn: when Claude finishes responding, a Stop hook (`.claude/hooks/auto-commit.sh`, wired in `.claude/settings.json`) commits every change made in the turn, by any tool, in a single commit. Do not commit by hand on top of it.
- Commit message: `chore: update <path>[, <path>...]` for up to three files, else `chore: update <n> files` with the paths listed in the body (Conventional Commits: type, colon, lowercase imperative subject), ending with `Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>`.
- Never commit `.env*`, `*.pem`, `*.key`, or files with "secret" or "credential" in the name.
- Do not push. Pushing, amending, rebasing or force-pushing needs an explicit request.
- The commit includes all uncommitted, non-ignored changes in the working tree, staged or not; protected files above are left out.
