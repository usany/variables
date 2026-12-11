#!/bin/sh
# envman installer: downloads a standalone binary (Node.js is NOT required).
#   curl -fsSL https://raw.githubusercontent.com/usany/variables/main/install.sh | sh
# Options (env vars):
#   ENVMAN_VERSION=v1.2.3          install a specific release (default: latest)
#                                  bravo-latest = newest build of the bravo branch
#   ENVMAN_INSTALL_DIR=/some/dir   where to put the binary (default: ~/.local/bin)
#   ENVMAN_DOWNLOAD_BASE=<url>     download from a mirror instead of GitHub Releases
set -eu

REPO="usany/variables"
VERSION="${ENVMAN_VERSION:-latest}"
INSTALL_DIR="${ENVMAN_INSTALL_DIR:-$HOME/.local/bin}"

say() { printf '%s\n' "envman: $*"; }
die() { printf '%s\n' "envman: error: $*" >&2; exit 1; }

if command -v curl >/dev/null 2>&1; then
  fetch() { curl -fsSL "$1" -o "$2"; }
elif command -v wget >/dev/null 2>&1; then
  fetch() { wget -qO "$2" "$1"; }
else
  die "curl or wget is required"
fi

# Detect platform.
case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  MINGW* | MSYS* | CYGWIN*) os=windows ;;
  *) die "unsupported OS: $(uname -s)" ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) die "unsupported CPU architecture: $(uname -m)" ;;
esac
# An x64 shell under Rosetta on Apple Silicon: prefer the native binary.
if [ "$os" = darwin ] && [ "$arch" = x64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = 1 ]; then
  arch=arm64
fi
if [ "$os" = linux ] && ldd --version 2>&1 | grep -qi musl; then
  die "musl-based Linux (e.g. Alpine) is not supported by the prebuilt binary; install from source instead"
fi
[ "$os" = windows ] && [ "$arch" != x64 ] && die "only x64 Windows is supported"

asset="envman-${os}-${arch}"
bin_name="envman"
if [ "$os" = windows ]; then asset="${asset}.exe"; bin_name="envman.exe"; fi

if [ "$VERSION" = latest ]; then
  base="https://github.com/${REPO}/releases/latest/download"
else
  base="https://github.com/${REPO}/releases/download/${VERSION}"
fi
base="${ENVMAN_DOWNLOAD_BASE:-$base}"

tmp=$(mktemp -d 2>/dev/null || mktemp -d -t envman)
trap 'rm -rf "$tmp"' EXIT INT TERM

say "downloading ${asset} (${VERSION}) ..."
fetch "${base}/${asset}" "$tmp/${asset}" || die "download failed: ${base}/${asset}"

# Verify the checksum.
if fetch "${base}/SHA256SUMS" "$tmp/SHA256SUMS" 2>/dev/null; then
  expected=$(grep -E "[ *]${asset}\$" "$tmp/SHA256SUMS" | cut -d' ' -f1 | tr -d '\r')
  if command -v sha256sum >/dev/null 2>&1; then
    actual=$(sha256sum "$tmp/${asset}" | cut -d' ' -f1)
  elif command -v shasum >/dev/null 2>&1; then
    actual=$(shasum -a 256 "$tmp/${asset}" | cut -d' ' -f1)
  else
    actual=""
    say "warning: no sha256sum/shasum found, skipping checksum verification"
  fi
  if [ -n "$actual" ]; then
    [ -n "$expected" ] || die "no checksum listed for ${asset}"
    [ "$expected" = "$actual" ] || die "checksum mismatch for ${asset}"
    say "checksum verified"
  fi
else
  say "warning: SHA256SUMS not found in the release, skipping checksum verification"
fi

mkdir -p "$INSTALL_DIR" || die "cannot create ${INSTALL_DIR}"
mv "$tmp/${asset}" "$INSTALL_DIR/${bin_name}" || die "cannot write to ${INSTALL_DIR} (try ENVMAN_INSTALL_DIR=...)"
chmod 755 "$INSTALL_DIR/${bin_name}"
say "installed ${INSTALL_DIR}/${bin_name}"

case ":${PATH}:" in
  *":${INSTALL_DIR}:"*) say "run 'envman --help' to get started" ;;
  *)
    say "${INSTALL_DIR} is not on your PATH. Add this to your shell profile:"
    printf '\n    export PATH="%s:$PATH"\n\n' "$INSTALL_DIR"
    ;;
esac
