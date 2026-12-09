import { spawn } from 'node:child_process';
import { mkdir, writeFile, chmod } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { resolveVmSettings, type VmSettings } from './config.ts';
import { EnvManager } from './manager.ts';

/**
 * Run ssh with an argument array (no shell), resolving with stdout.
 */
function sshCat(settings: VmSettings, remote: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const args = [
      '-i', settings.keyPath,
      '-o', 'BatchMode=yes',
      '-o', 'ConnectTimeout=15',
      `${settings.user}@${settings.host}`,
      'cat', remote,
    ];
    const child = spawn('ssh', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(chunks).toString('utf8'));
      else reject(new Error(`ssh exited with code ${code}: ${stderr.trim()}`));
    });
  });
}

/**
 * Return the block (lines between blank lines) whose leading comment is `# <name>`.
 * The match ignores case but is otherwise exact, so "Practice" does not match "Practicing".
 */
export function extractBlock(content: string, name: string): string {
  const wanted = name.trim().toLowerCase();
  const block = content
    .split(/\r?\n[ \t]*\r?\n/)
    .map((b) => b.replace(/^\s+|\s+$/g, ''))
    .find((b) => {
      const first = b.split(/\r?\n/, 1)[0] ?? '';
      return first.startsWith('#') && first.replace(/^#+\s*/, '').trim().toLowerCase() === wanted;
    });
  if (block === undefined) throw new Error(`No "# ${name}" block found in the remote env file`);
  return `${block}\n`;
}

/**
 * Read VM_HOST, VM_USER, VM_KEY and VM_ENV_PATH from a local env file, if it exists.
 */
function settingsFromFile(file: string): Partial<VmSettings> {
  if (!existsSync(file)) return {};
  const vars = EnvManager.parse(readFileSync(file, 'utf8').replace(/\r/g, ''));
  return {
    host: vars.VM_HOST || undefined,
    user: vars.VM_USER || undefined,
    keyPath: vars.VM_KEY || undefined,
    envPath: vars.VM_ENV_PATH || undefined,
  };
}

export interface FetchOptions {
  /** Keep only the block headed `# <block>` from the remote file */
  block?: string;
}

/**
 * Download the remote env file over SSH and save it locally (mode 0600).
 * Connection settings are read from the local env file first (VM_HOST, VM_USER, VM_KEY,
 * VM_ENV_PATH), then the environment and config file.
 * Returns the settings used and the path written.
 */
export async function fetchVmEnv(
  outFile?: string,
  options: FetchOptions = {},
): Promise<{ settings: VmSettings; file: string }> {
  const target = outFile
    ? path.resolve(outFile)
    : path.join(homedir(), '.config', 'envman', 'vm.env');
  const settings = resolveVmSettings(settingsFromFile(target));

  const remote = await sshCat(settings, settings.envPath);
  let content = options.block ? extractBlock(remote, options.block) : remote;

  // Keep variables that exist only in the local file, so fetching never drops them
  if (existsSync(target)) {
    // Compare against the whole remote file, so other remote blocks are not kept as local-only
    const remoteKeys = new Set(Object.keys(EnvManager.parse(remote.replace(/\r/g, ''))));
    const localOnly = readFileSync(target, 'utf8')
      .split(/\r?\n/)
      .filter((line) => {
        const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
        return match !== null && !remoteKeys.has(match[1]!);
      });
    if (localOnly.length > 0) {
      content = `${content.replace(/\s*$/, '')}\n\n# Local only\n${localOnly.join('\n')}\n`;
    }
  }

  await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  await writeFile(target, content, { mode: 0o600 });
  await chmod(target, 0o600);

  return { settings, file: target };
}
