#!/usr/bin/env bash
# PostToolUse hook (Edit|Write|MultiEdit): commit the edited file on its own.
# Rules come from CLAUDE.md: one commit per path, "chore: update <path>",
# never commit secrets, never push. Other staged paths are committed one by one.
set -u

TRAILER='Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>'

input=$(cat)
file=$(printf '%s' "$input" | node -e '
let s = "";
process.stdin.on("data", d => (s += d)).on("end", () => {
  try { process.stdout.write((JSON.parse(s).tool_input || {}).file_path || ""); } catch {}
});')
[ -n "$file" ] || exit 0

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

commit_path() {
  local p=$1
  if is_forbidden "$p"; then
    git reset -q -- "$p" 2>/dev/null
    echo "auto-commit: skipped protected file $p" >&2
    return 0
  fi
  git commit -q --no-verify -m "chore: update $p" -m "$TRAILER" -- "$p" >/dev/null 2>&1 \
    || git commit -q -m "chore: update $p" -m "$TRAILER" -- "$p" >/dev/null 2>&1 \
    || echo "auto-commit: commit failed for $p" >&2
}

# Path of the edited file relative to the repo root (handles Windows paths).
rel=$(git ls-files --full-name --others --cached --modified -- "$file" 2>/dev/null | head -n1)
if [ -z "$rel" ]; then
  # Fall back to deriving it by hand.
  abs=$(cygpath -u "$file" 2>/dev/null || printf '%s' "$file")
  r=$(cygpath -u "$root" 2>/dev/null || printf '%s' "$root")
  rel=${abs#"$r"/}
  [ "$rel" != "$abs" ] || exit 0   # outside the repo
fi

# Ignored files are not committed.
git check-ignore -q -- "$rel" && exit 0

# Commit any other already-staged work first, one path per commit.
git diff --cached --name-only -z | while IFS= read -r -d '' p; do
  [ "$p" = "$rel" ] && continue
  commit_path "$p"
done

# Then the edited file itself, if it changed.
if is_forbidden "$rel"; then
  echo "auto-commit: skipped protected file $rel" >&2
  exit 0
fi
git add -- "$rel" 2>/dev/null || exit 0
git diff --cached --quiet -- "$rel" && exit 0
commit_path "$rel"
exit 0
