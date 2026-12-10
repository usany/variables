#!/usr/bin/env node

import { parseArgs } from 'node:util';
import { EnvManager } from './manager.ts';
import { logError, logSuccess, table, sectionTable } from './utils/logger.ts';
import { CONFIG_PATH, getSetting, setSetting, unsetSetting, listSettings } from './config.ts';
import { fetchVmEnv } from './vm.ts';

type Options = Record<string, string | boolean | undefined>;

// A string option given without a value parses as `true`; treat that as "not set"
const str = (value: string | boolean | undefined): string | undefined =>
  typeof value === 'string' ? value : undefined;

// Unknown flags are allowed (strict: false) because `vm` takes any `--<block>` flag
function parseCliArgs(argv: string[]): { command: string | undefined; params: string[]; options: Options } {
  const { values, positionals } = parseArgs({
    args: argv,
    strict: false,
    allowPositionals: true,
    options: {
      file: { type: 'string', short: 'f' },
      format: { type: 'string' },
      prefix: { type: 'string' },
      block: { type: 'string' },
      global: { type: 'boolean', short: 'g' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  const [command, ...params] = positionals;
  console.log(positionals)
  return { command, params, options: values as Options };
}

async function handleConfig(params: string[]): Promise<void> {
  const [action, name, value] = params;
  switch (action) {
    case 'set':
      if (!name || value === undefined) throw new Error('Usage: envman config set <setting> <value>');
      setSetting(name, value);
      logSuccess(`Set ${name} = ${value} (${CONFIG_PATH})`);
      break;
    case 'get': {
      if (!name) throw new Error('Usage: envman config get <setting>');
      const current = getSetting(name);
      console.log(current ?? '');
      break;
    }
    case 'unset':
      if (!name) throw new Error('Usage: envman config unset <setting>');
      unsetSetting(name);
      logSuccess(`Removed ${name}`);
      break;
    case undefined:
      if (process.stdin.isTTY) {
        const { runSettingsTui } = await import('./tui.ts');
        runSettingsTui();
        break;
      }
    // falls through: no terminal, so print the list instead
    case 'list':
      console.log(`Config file: ${CONFIG_PATH}`);
      listSettings().forEach(({ name: n, value: v }) => console.log(`  ${n.padEnd(14)} ${v ?? '(not set)'}`));
      break;
    default:
      throw new Error('Usage: envman config <set|get|unset|list> [setting] [value]');
  }
}

// Options that are not block names when given to `vm`
const VM_RESERVED = new Set(['file', 'f', 'format', 'prefix', 'global', 'g', 'help', 'h', 'version', 'v', 'block']);

/**
 * Block names for `vm`, taken from the input: every extra flag names a block
 * (`--practice` -> "# Practice", `--practicing` -> "# Practicing"), and `--block a,b` names more.
 */
function blocksFromOptions(options: Options): string[] {
  const names: string[] = [];
  for (const [key, value] of Object.entries(options)) {
    if (key === 'block') {
      if (typeof value !== 'string') throw new Error('Usage: --block <name>[,<name>...]');
      names.push(...value.split(',').map((n) => n.trim()).filter(Boolean));
    } else if (!VM_RESERVED.has(key)) {
      if (value !== true) throw new Error(`--${key} takes no value; use --block <name> to name a block`);
      names.push(key);
    }
  }
  return [...new Set(names.map((n) => n.toLowerCase()))];
}

async function handleVm(params: string[], options: Options): Promise<void> {
  const [outFile] = params;
  const blocks = blocksFromOptions(options);
  const { settings, file, added, written } = await fetchVmEnv(outFile, { blocks });
  const from = `${settings.user}@${settings.host}:${settings.envPath}`;
  if (added.length === 0) {
    logSuccess(`No new variables in ${from}; ${file} unchanged`);
  } else if (written) {
    logSuccess(`Added ${added.length} new variable(s) from ${from} to ${file}: ${added.join(', ')}`);
  } else {
    logSuccess(`${added.length} new variable(s) in ${from} not in ${file}: ${added.join(', ')} (not written; pass an output path to add them)`);
  }
  const sections = await new EnvManager(file).listSections();
  sectionTable(sections);
}

async function main(): Promise<void> {
  try {
    const args = parseCliArgs(process.argv.slice(2));
    const file = str(args.options.file) || '.env';
    const format = str(args.options.format) || 'table';
    const globalMode = Boolean(args.options.global);

    if (!args.command || args.options.help) {
      showHelp();
      return;
    }

    if (args.options.version) {
      console.log('envman 1.0.0');
      return;
    }

    if (args.command === 'config') {
      await handleConfig(args.params);
      return;
    }

    if (args.command === 'vm') {
      await handleVm(args.params, args.options);
      return;
    }

    const manager = new EnvManager(file, globalMode);
    const [p0, p1] = args.params;

    switch (args.command) {
      case 'set':
        if (p0 === undefined || p1 === undefined) throw new Error('Usage: envman set <key> <value>');
        await manager.set(p0, p1);
        logSuccess(`Set ${p0} = ${p1}`);
        break;

      case 'get':
        if (p0 === undefined) throw new Error('Usage: envman get <key>');
        const value = await manager.get(p0);
        console.log(value || '');
        break;

      case 'list':
      case 'ls':
        const vars = await manager.list();
        const prefix = str(args.options.prefix);
        const filtered = prefix ? Object.fromEntries(
          Object.entries(vars).filter(([k]) => k.startsWith(prefix))
        ) : vars;

        if (format === 'json') {
          console.log(JSON.stringify(filtered, null, 2));
        } else if (format === 'shell') {
          Object.entries(filtered).forEach(([k, v]) => {
            console.log(`export ${k}="${v}"`);
          });
        } else if (globalMode) {
          table(filtered);
        } else {
          const sections = (await manager.listSections()).map((section) => ({
            ...section,
            vars: section.vars.filter(({ key }) => !prefix || key.startsWith(prefix)),
          }));
          sectionTable(sections);
        }
        break;

      case 'delete':
      case 'del':
      case 'rm':
        if (p0 === undefined) throw new Error('Usage: envman delete <key>');
        await manager.delete(p0);
        logSuccess(`Deleted ${p0}`);
        break;

      case 'load':
        if (p0 === undefined) throw new Error('Usage: envman load <file>');
        const loaded = await manager.loadFromFile(p0);
        logSuccess(`Loaded ${loaded} variables from ${p0}`);
        break;

      case 'save':
        if (p0 === undefined) throw new Error('Usage: envman save <file>');
        await manager.saveToFile(p0);
        logSuccess(`Saved variables to ${p0}`);
        break;

      case 'copy':
        if (p0 === undefined || p1 === undefined) throw new Error('Usage: envman copy <source> <dest>');
        await manager.copyFile(p0, p1);
        logSuccess(`Copied ${p0} to ${p1}`);
        break;

      case 'validate':
        if (p0 === undefined) throw new Error('Usage: envman validate <file>');
        const result = await manager.validate(p0);
        if (result.valid) {
          logSuccess('File is valid');
        } else {
          console.log('Validation errors:');
          result.errors.forEach(e => logError(e));
        }
        break;

      case 'merge':
        if (p0 === undefined || p1 === undefined) throw new Error('Usage: envman merge <file1> <file2>');
        const merged = await manager.merge(p0, p1);
        if (format === 'json') {
          console.log(JSON.stringify(merged, null, 2));
        } else {
          table(merged);
        }
        break;

      case 'diff':
        if (p0 === undefined || p1 === undefined) throw new Error('Usage: envman diff <file1> <file2>');
        const diff = await manager.diff(p0, p1);
        console.log(diff);
        break;

      case 'export':
        const exported = await manager.list();
        Object.entries(exported).forEach(([k, v]) => {
          console.log(`export ${k}="${v}"`);
        });
        break;

      case 'help':
        showHelp();
        break;

      default:
        throw new Error(`Unknown command: ${args.command}`);
    }
  } catch (error) {
    logError((error as Error).message);
    process.exit(1);
  }
}

function showHelp(): void {
  console.log(`
envman - Environment Variables Management CLI

Usage:
  envman <command> [options]

Commands:
  set <key> <value>          Set an environment variable
  get <key>                  Get an environment variable
  list (ls)                  List all environment variables
  delete <key> (del, rm)     Delete an environment variable
  load <file>                Load variables from a file
  save <file>                Save variables to a file
  copy <source> <dest>       Copy variables from one file to another
  validate <file>            Validate a file
  merge <file1> <file2>      Merge two files
  diff <file1> <file2>       Compare two files
  export                     Export variables in shell format
  config                     Edit VM/SSH settings interactively (host, user, key path)
  config set|get|unset|list  Manage VM/SSH settings (vm.host, vm.user, vm.key, vm.env-path)
  vm [outputPath]            Add new remote variables to outputPath; without it, only report them
                             (VM_HOST/VM_USER/VM_KEY are read from that file if set)
  help                       Show this help message

Options:
  --file, -f <path>          Target file (default: .env)
  --format <format>          Output format: json, table, shell (default: table)
  --prefix <prefix>          Filter by prefix
  --global, -g               Use environment variables instead of file
  --help, -h                 Show help
  --version, -v              Show version
  --<block>                  vm: take only the "# <block>" block; repeat for more
                             (e.g. --practice --practicing). Existing values are kept,
                             only new keys are added
  --block <name>[,<name>]    vm: name blocks explicitly

Examples:
  envman set API_KEY "secret123" --file .env.production
  envman get API_KEY
  envman list --format json
  envman load .env.example
  envman validate .env
  envman diff .env .env.example
  envman export | bash
  envman config set vm.host 203.0.113.10
  envman config set vm.user ubuntu
  envman config set vm.key ~/.ssh/my_server_key
  envman vm
  envman vm .env --practice
  envman vm .env --practice --practicing
`);
}

main().catch((err: unknown) => {
  logError((err as Error).message);
  process.exit(1);
});
