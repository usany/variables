#!/usr/bin/env bash
# Stop hook: when Claude finishes a turn, commit everything it changed in ONE commit.
# Rules come from CLAUDE.md: "chore: update <path>" message, never commit secrets,
# never push. Catches edits made by any tool (Edit, Write, Bash, sed...).
set -u

TRAILER='Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>'

cat >/dev/null   # hook input is not needed

root=${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}
[ -n "$root" ] || exit 0
cd "$root" || exit 0
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || exit 0

is_forbidden() {
  local base
  base=$(basename "$1" | tr '[:upper:]' '[:lower:]')
  case "$base" in
    .env*|*.pem|*.key|*secret*|*credential*) return 0 ;;
  esac
  return 1
}

# Stage all changes (ignored files stay out), then drop protected files.
git add -A -- . 2>/dev/null || exit 0
git diff --cached --name-only -z | while IFS= read -r -d '' p; do
  if is_forbidden "$p"; then
    git reset -q -- "$p" 2>/dev/null
    echo "auto-commit: skipped protected file $p" >&2
  fi
done

git diff --cached --quiet && exit 0

# Read the file list with a loop: macOS ships bash 3.2, which has no mapfile.
files=()
while IFS= read -r f; do files+=("$f"); done < <(git diff --cached --name-only)
if [ "${#files[@]}" -le 3 ]; then
  list=$(printf '%s, ' "${files[@]}")
  subject="chore: update ${list%, }"
  body=""
else
  subject="chore: update ${#files[@]} files"
  body=$(printf -- '- %s\n' "${files[@]}")
fi

if [ -n "$body" ]; then
  git commit -q -m "$subject" -m "$body" -m "$TRAILER" >/dev/null 2>&1
else
  git commit -q -m "$subject" -m "$TRAILER" >/dev/null 2>&1
fi || echo "auto-commit: commit failed" >&2
exit 0
