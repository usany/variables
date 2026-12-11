#!/bin/sh
# envman installer
#   curl -fsSL https://raw.githubusercontent.com/usany/variables/main/install.sh | sh
# Options (env vars):
#   ENVMAN_REF=<branch|tag|commit>   install a specific ref (default: main)
set -eu

REPO="usany/variables"
REF="${ENVMAN_REF:-main}"
MIN_NODE_MAJOR=22

say() { printf '%s\n' "envman: $*"; }
die() { printf '%s\n' "envman: error: $*" >&2; exit 1; }

for cmd in node npm tar; do
  command -v "$cmd" >/dev/null 2>&1 || die "'$cmd' is required (Node.js >= ${MIN_NODE_MAJOR}: https://nodejs.org)"
done
if command -v curl >/dev/null 2>&1; then
  fetch() { curl -fsSL "$1" -o "$2"; }
elif command -v wget >/dev/null 2>&1; then
  fetch() { wget -qO "$2" "$1"; }
else
  die "curl or wget is required"
fi

node_major=$(node -p 'process.versions.node.split(".")[0]')
[ "$node_major" -ge "$MIN_NODE_MAJOR" ] || die "Node.js >= ${MIN_NODE_MAJOR} required, found $(node -v)"

tmp=$(mktemp -d 2>/dev/null || mktemp -d -t envman)
trap 'rm -rf "$tmp"' EXIT INT TERM

say "downloading ${REPO}@${REF} ..."
fetch "https://codeload.github.com/${REPO}/tar.gz/${REF}" "$tmp/src.tar.gz" \
  || die "download failed (does ref '${REF}' exist?)"
mkdir "$tmp/src"
tar -xzf "$tmp/src.tar.gz" -C "$tmp/src" --strip-components=1

say "building ..."
(
  cd "$tmp/src"
  npm install --no-audit --no-fund --loglevel=error --ignore-scripts
  npm run build --silent
  npm pack --silent --pack-destination "$tmp" >/dev/null
) || die "build failed"

say "installing globally ..."
if ! npm install -g --no-audit --no-fund --loglevel=error "$tmp"/envman-*.tgz; then
  die "global npm install failed. If it was a permissions error, use an npm prefix you own:
    npm config set prefix \"\$HOME/.npm-global\" && export PATH=\"\$HOME/.npm-global/bin:\$PATH\"
  then re-run this installer."
fi

if command -v envman >/dev/null 2>&1; then
  say "installed: $(command -v envman)"
  say "run 'envman --help' to get started"
else
  say "installed, but 'envman' is not on your PATH; add the npm global bin dir (see 'npm prefix -g') to PATH"
fi
