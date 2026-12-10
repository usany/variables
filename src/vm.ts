import { spawn } from 'node:child_process';
import { mkdir, writeFile, chmod } from 'node:fs/promises';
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
  /** Keep only the blocks headed `# <name>` from the remote file (all of it when empty) */
  blocks?: string[];
}

const KEY_LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/;
const headerName = (line: string): string => line.replace(/^#+\s*/, '').trim().toLowerCase();

/**
 * Add the variables of each remote block to the local file content, without touching
 * any variable that is already there. A missing key goes at the end of the local block
 * with the same `# <name>` header; when the local file has no such block, the block is
 * appended with only the missing keys. Returns the new content and the keys added.
 */
export function mergeNewKeys(local: string, remoteBlocks: string[]): { content: string; added: string[] } {
  const lines = local.replace(/\r/g, '').replace(/\s*$/, '').split('\n');
  if (lines.length === 1 && lines[0] === '') lines.length = 0;
  const known = new Set(Object.keys(EnvManager.parse(lines.join('\n'))).map((k) => k.replace(/^export\s+/, '')));
  const added: string[] = [];

  for (const block of remoteBlocks) {
    const blockLines = block.replace(/\r/g, '').trim().split('\n');
    const header = blockLines[0]?.trim().startsWith('#') ? blockLines[0].trim() : undefined;
    const missing = blockLines.filter((line) => {
      const match = KEY_LINE.exec(line);
      if (!match || known.has(match[1]!)) return false;
      known.add(match[1]!);
      added.push(match[1]!);
      return true;
    });
    if (missing.length === 0) continue;

    const at = header === undefined
      ? -1
      : lines.findIndex((line) => line.trim().startsWith('#') && headerName(line) === headerName(header));
    if (at === -1) {
      if (lines.length > 0) lines.push('');
      if (header !== undefined) lines.push(header);
      lines.push(...missing);
    } else {
      // Insert after the last non-blank line of the local block
      let end = at + 1;
      while (end < lines.length && lines[end]!.trim() !== '') end += 1;
      lines.splice(end, 0, ...missing);
    }
  }

  return { content: lines.length > 0 ? `${lines.join('\n')}\n` : '', added };
}

/**
 * Download the remote env file over SSH and add its variables to the local file (mode 0600).
 * Variables already in the local file keep their values; only new keys are added.
 * Connection settings are read from the local env file first (VM_HOST, VM_USER, VM_KEY,
 * VM_ENV_PATH), then the environment and config file.
 * Without `outFile` this is a dry run (status): `.env` is only read, to find the
 * connection settings and the keys that would be new, and is never written.
 * Returns the settings used, the path compared against, the new keys and whether it wrote.
 */
export async function fetchVmEnv(
  outFile?: string,
  options: FetchOptions = {},
): Promise<{ settings: VmSettings; file: string; added: string[]; written: boolean }> {
  const target = path.resolve(outFile || '.env');
  const settings = resolveVmSettings(settingsFromFile(target));

  const remote = await sshCat(settings, settings.envPath);
  const blocks = options.blocks && options.blocks.length > 0
    ? options.blocks.map((name) => extractBlock(remote, name))
    : remote.replace(/\r/g, '').split(/\n[ \t]*\n/).filter((b) => b.trim() !== '');

  const local = existsSync(target) ? readFileSync(target, 'utf8') : '';
  const { content, added } = mergeNewKeys(local, blocks);

  // Write only when an output file was given and something was added
  const written = Boolean(outFile) && added.length > 0;
  if (written) {
    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await writeFile(target, content, { mode: 0o600 });
    await chmod(target, 0o600);
  }

  return { settings, file: target, added, written };
}
