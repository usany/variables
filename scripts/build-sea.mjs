#!/usr/bin/env node
// Build a standalone envman executable for the current platform using
// Node's Single Executable Applications (SEA) feature.
//   node scripts/build-sea.mjs        ->  dist-bin/envman-<os>-<arch>[.exe]
// The binary embeds the Node that runs this script, so build each platform on
// that platform (see .github/workflows/release.yml).
import { build } from 'esbuild';
import { inject } from 'postject';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const work = path.join(root, 'build', 'sea');
const outDir = path.join(root, 'dist-bin');

const os = { linux: 'linux', darwin: 'darwin', win32: 'windows' }[process.platform];
const arch = { x64: 'x64', arm64: 'arm64' }[process.arch];
if (!os || !arch) throw new Error(`unsupported platform ${process.platform}-${process.arch}`);
const exe = path.join(outDir, `envman-${os}-${arch}${os === 'windows' ? '.exe' : ''}`);

const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });

rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
mkdirSync(outDir, { recursive: true });

// 1. Bundle the CLI and its dependencies into one CommonJS file.
const bundle = path.join(work, 'envman.cjs');
await build({
  entryPoints: [path.join(root, 'src', 'cli.ts')],
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: `node${process.versions.node.split('.')[0]}`,
  define: { 'import.meta.main': 'false' },
  logLevel: 'warning',
});

// 2. Generate the SEA blob.
const blob = path.join(work, 'sea-prep.blob');
const config = path.join(work, 'sea-config.json');
writeFileSync(config, JSON.stringify({
  main: bundle,
  output: blob,
  disableExperimentalSEAWarning: true,
  useCodeCache: false,
  useSnapshot: false,
}));
run(process.execPath, ['--experimental-sea-config', config]);

// 3. Copy the running Node binary and inject the blob into it.
rmSync(exe, { force: true });
copyFileSync(process.execPath, exe);
chmodSync(exe, 0o755);
if (os === 'darwin') run('codesign', ['--remove-signature', exe]);
await inject(exe, 'NODE_SEA_BLOB', readFileSync(blob), {
  sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  ...(os === 'darwin' ? { machoSegmentName: 'NODE_SEA' } : {}),
});

// 4. macOS refuses unsigned binaries on Apple Silicon: ad-hoc sign it.
if (os === 'darwin') run('codesign', ['--sign', '-', exe]);

console.log(`built ${path.relative(root, exe)}`);
