import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Runs the real CLI as a child process, the way a user would, so argument
// parsing, command wiring, output and exit codes are covered end to end.

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

let work: string; // working folder for each run (holds .env files)
let home: string; // fake home folder, so ~/.manenv/config.json is never the real one

before(() => {
  work = mkdtempSync(path.join(tmpdir(), 'envman-cli-'));
  home = mkdtempSync(path.join(tmpdir(), 'envman-cli-home-'));
});

after(() => {
  rmSync(work, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

// Strip ANSI colour codes so assertions can match plain text
const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '');

function run(...args: string[]): { code: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd: work,
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home, NO_COLOR: '1' },
    input: '', // no terminal on stdin, so `config` never opens the interactive menu
  });
  return { code: result.status, stdout: plain(result.stdout), stderr: plain(result.stderr) };
}

const file = (name: string) => path.join(work, name);

describe('help and version', () => {
  it('prints help with no command', () => {
    const r = run();
    assert.equal(r.code, 0);
    assert.match(r.stdout, /Usage:\s+envman <command>/);
  });

  it('prints help for help, --help and -h', () => {
    for (const args of [['help'], ['--help'], ['list', '-h']]) {
      const r = run(...args);
      assert.equal(r.code, 0, args.join(' '));
      assert.match(r.stdout, /Commands:/, args.join(' '));
    }
  });

  it('prints the version for --version and -v', () => {
    assert.equal(run('list', '--version').stdout.trim(), 'envman 1.0.0');
    assert.equal(run('list', '-v').stdout.trim(), 'envman 1.0.0');
  });

  it('fails on an unknown command', () => {
    const r = run('frobnicate');
    assert.equal(r.code, 1);
    assert.match(r.stderr, /Unknown command: frobnicate/);
  });
});

describe('set, get, delete', () => {
  it('writes to .env by default and reads the value back', () => {
    const r = run('set', 'API_KEY', 'abc123');
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /Set API_KEY = abc123/);
    assert.match(readFileSync(file('.env'), 'utf8'), /^API_KEY=abc123$/m);
    assert.equal(run('get', 'API_KEY').stdout.trim(), 'abc123');
  });

  it('uses the file given with --file and -f', () => {
    assert.equal(run('set', 'A', '1', '--file', 'long.env').code, 0);
    assert.equal(run('set', 'B', '2', '-f', 'short.env').code, 0);
    assert.match(readFileSync(file('long.env'), 'utf8'), /^A=1$/m);
    assert.match(readFileSync(file('short.env'), 'utf8'), /^B=2$/m);
    assert.equal(run('get', 'A', '-f', 'long.env').stdout.trim(), '1');
  });

  it('keeps comments and other lines when changing a value', () => {
    writeFileSync(file('keep.env'), '# Database\nHOST=db\nPORT=5432\n');
    run('set', 'PORT', '6543', '-f', 'keep.env');
    assert.equal(readFileSync(file('keep.env'), 'utf8'), '# Database\nHOST=db\nPORT=6543\n');
  });

  it('prints an empty line for a missing key', () => {
    const r = run('get', 'NOPE', '-f', 'keep.env');
    assert.equal(r.code, 0);
    assert.equal(r.stdout, '\n');
  });

  it('deletes with delete, del and rm', () => {
    writeFileSync(file('del.env'), 'A=1\nB=2\nC=3\nD=4\n');
    for (const [cmd, key] of [['delete', 'A'], ['del', 'B'], ['rm', 'C']] as const) {
      const r = run(cmd, key, '-f', 'del.env');
      assert.equal(r.code, 0, `${cmd}: ${r.stderr}`);
      assert.match(r.stdout, new RegExp(`Deleted ${key}`));
    }
    assert.equal(readFileSync(file('del.env'), 'utf8'), 'D=4\n');
  });

  it('fails with usage when arguments are missing', () => {
    for (const [args, usage] of [
      [['set', 'ONLY_KEY'], /Usage: envman set <key> <value>/],
      [['get'], /Usage: envman get <key>/],
      [['delete'], /Usage: envman delete <key>/],
      [['load'], /Usage: envman load <file>/],
      [['save'], /Usage: envman save <file>/],
      [['validate'], /Usage: envman validate <file>/],
      [['merge', 'one.env'], /Usage: envman merge <file1> <file2>/],
    ] as const) {
      const r = run(...args);
      assert.equal(r.code, 1, args.join(' '));
      assert.match(r.stderr, usage, args.join(' '));
    }
  });
});

describe('list', () => {
  before(() => writeFileSync(file('list.env'), '# App\nAPP_NAME=demo\nAPP_PORT=3000\n\n# DB\nDB_HOST=localhost\n'));

  it('prints JSON with --format json', () => {
    const r = run('list', '-f', 'list.env', '--format', 'json');
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), { APP_NAME: 'demo', APP_PORT: '3000', DB_HOST: 'localhost' });
  });

  it('filters by --prefix', () => {
    const r = run('ls', '-f', 'list.env', '--format', 'json', '--prefix', 'DB_');
    assert.deepEqual(JSON.parse(r.stdout), { DB_HOST: 'localhost' });
  });

  it('prints export lines with --format shell', () => {
    const r = run('list', '-f', 'list.env', '--format', 'shell', '--prefix', 'APP_');
    assert.deepEqual(r.stdout.trim().split(/\r?\n/), ['export APP_NAME="demo"', 'export APP_PORT="3000"']);
  });

  it('shows section names and keys in the default table', () => {
    const r = run('list', '-f', 'list.env');
    assert.equal(r.code, 0, r.stderr);
    for (const text of ['App', 'DB', 'APP_NAME', 'demo', 'DB_HOST']) assert.ok(r.stdout.includes(text), text);
  });

  it('reads process environment with --global', () => {
    const r = spawnSync(process.execPath, [CLI, 'list', '-g', '--format', 'json', '--prefix', 'ENVMAN_TEST_'], {
      cwd: work,
      encoding: 'utf8',
      env: { ...process.env, HOME: home, USERPROFILE: home, ENVMAN_TEST_X: 'from-env' },
    });
    assert.deepEqual(JSON.parse(r.stdout), { ENVMAN_TEST_X: 'from-env' });
  });

  it('prints an empty object for a file that does not exist', () => {
    assert.deepEqual(JSON.parse(run('list', '-f', 'missing.env', '--format', 'json').stdout), {});
  });
});

describe('load, save, merge, validate', () => {
  it('load adds the variables of another file', () => {
    writeFileSync(file('src.env'), 'X=1\nY=2\n');
    const r = run('load', 'src.env', '-f', 'loaded.env');
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /Loaded 2 variables from src\.env/);
    assert.deepEqual(JSON.parse(run('list', '-f', 'loaded.env', '--format', 'json').stdout), { X: '1', Y: '2' });
  });

  it('load fails for a missing file', () => {
    const r = run('load', 'nope.env');
    assert.equal(r.code, 1);
    assert.match(r.stderr, /File not found: nope\.env/);
  });

  it('save writes the variables to a new file, creating folders', () => {
    writeFileSync(file('save-src.env'), 'K=v\n');
    const r = run('save', path.join('out', 'nested', 'saved.env'), '-f', 'save-src.env');
    assert.equal(r.code, 0, r.stderr);
    assert.match(readFileSync(file(path.join('out', 'nested', 'saved.env')), 'utf8'), /^K=v$/m);
  });

  it('merge lets the second file win', () => {
    writeFileSync(file('m1.env'), 'A=1\nB=1\n');
    writeFileSync(file('m2.env'), 'B=2\nC=2\n');
    const r = run('merge', 'm1.env', 'm2.env', '--format', 'json');
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), { A: '1', B: '2', C: '2' });
  });

  it('merge fails when a file is missing', () => {
    const r = run('merge', 'm1.env', 'gone.env');
    assert.equal(r.code, 1);
    assert.match(r.stderr, /File not found: gone\.env/);
  });

  it('validate accepts a good file', () => {
    writeFileSync(file('good.env'), '# ok\nexport A=1\nB_2=x\n');
    const r = run('validate', 'good.env');
    assert.equal(r.code, 0);
    assert.match(r.stdout, /File is valid/);
  });

  it('validate reports bad lines with line numbers', () => {
    writeFileSync(file('bad.env'), 'A=1\nno equals here\n1BAD=x\n');
    const r = run('validate', 'bad.env');
    assert.match(r.stdout, /Validation errors:/);
    assert.match(r.stderr, /Line 2: No '=' found/);
    assert.match(r.stderr, /Line 3: Invalid key name: 1BAD/);
  });
});

describe('config', () => {
  it('set, get, list and unset a setting in the fake home folder', () => {
    assert.equal(run('config', 'set', 'vm.host', '203.0.113.10').code, 0);
    assert.equal(run('config', 'get', 'vm.host').stdout.trim(), '203.0.113.10');
    assert.ok(existsSync(path.join(home, '.manenv', 'config.json')));

    const list = run('config', 'list');
    assert.match(list.stdout, /vm\.host\s+203\.0\.113\.10/);

    assert.equal(run('config', 'unset', 'vm.host').code, 0);
    assert.equal(run('config', 'get', 'vm.host').stdout.trim(), '');
  });

  it('prints the list instead of the menu when stdin is not a terminal', () => {
    const r = run('config');
    assert.equal(r.code, 0);
    assert.match(r.stdout, /Config file:/);
  });

  it('rejects unknown settings and actions', () => {
    const unknown = run('config', 'set', 'vm.nope', 'x');
    assert.equal(unknown.code, 1);
    assert.match(unknown.stderr, /Unknown setting "vm\.nope"/);

    const action = run('config', 'explode');
    assert.equal(action.code, 1);
    assert.match(action.stderr, /Usage: envman config/);
  });
});

describe('vm (no SSH needed)', () => {
  it('fails clearly when no server is configured', () => {
    run('config', 'unset', 'vm.host');
    const r = run('vm', '-f', 'missing.env');
    assert.equal(r.code, 1);
    assert.match(r.stderr, /No server configured/);
  });

  it('rejects a block flag given a value', () => {
    const r = run('vm', '--practice=yes');
    assert.equal(r.code, 1);
    assert.match(r.stderr, /--practice takes no value; use --block <name>/);
  });

  it('rejects --block without a name', () => {
    const r = run('vm', '--block');
    assert.equal(r.code, 1);
    assert.match(r.stderr, /Usage: --block <name>/);
  });
});
