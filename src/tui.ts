#!/usr/bin/env node

import readline from 'node:readline';
import { CONFIG_PATH, listSettings, setSetting, unsetSetting, type SettingName } from './config.ts';
import { LIONS, renderLion } from './lionCharacter.ts';

const ESC = '\x1b[';
const c = {
  reset: `${ESC}0m`,
  bold: `${ESC}1m`,
  dim: `${ESC}2m`,
  cyan: `${ESC}36m`,
  green: `${ESC}32m`,
  yellow: `${ESC}33m`,
};

const HINTS: Record<SettingName, string> = {
  'vm.host': 'Server IP or hostname',
  'vm.user': 'SSH user (default: local username)',
  'vm.key': 'Path to SSH private key (default: ~/.ssh/id_rsa)',
  'vm.env-path': 'Remote env file path (default: ~/.env)',
};

type Item = ReturnType<typeof listSettings>[number];

let selected = 0;
let items: Item[] = [];
let message = '';

function refresh(): void {
  items = listSettings();
  if (selected >= items.length) selected = Math.max(0, items.length - 1);
}

const LION_GAP = '   ';
const LION_TEXT_WIDTH = 40;

/** Word-wraps text to the given width. Words longer than the width are split across lines. */
function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    let rest = word;
    while (rest.length > width) {
      if (line) {
        out.push(line);
        line = '';
      }
      out.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    if (line && line.length + 1 + rest.length > width) {
      out.push(line);
      line = rest;
    } else {
      line = line ? `${line} ${rest}` : rest;
    }
  }
  if (line) out.push(line);
  return out;
}

/** Lion sprite with its description set to the right, wrapped to the space left in the terminal. */
function lionBlock(): string[] {
  const sprite = renderLion('main');
  const spriteWidth = LIONS.main.grid[0]!.length;
  const available = (process.stdout.columns || 80) - spriteWidth - LION_GAP.length;
  const width = Math.max(1, Math.min(LION_TEXT_WIDTH, available));
  const text = wrap(LIONS.main.description, width);
  const rows = Math.max(sprite.length, text.length);
  return Array.from({ length: rows }, (_, i) => {
    const left = sprite[i] ?? ' '.repeat(spriteWidth);
    const right = text[i] ? `${c.dim}${text[i]}${c.reset}` : '';
    return `${left}${LION_GAP}${right}`;
  });
}

function render(): void {
  const lines: string[] = [];
  lines.push(...lionBlock());
  lines.push('');
  lines.push(`${c.bold}envman settings${c.reset}  ${c.dim}${CONFIG_PATH}${c.reset}`);
  lines.push('');
  items.forEach((item, i) => {
    const marker = i === selected ? `${c.cyan}›${c.reset}` : ' ';
    const name = i === selected ? `${c.bold}${item.name.padEnd(14)}${c.reset}` : item.name.padEnd(14);
    const value = item.value === undefined
      ? `${c.dim}(not set)${c.reset}`
      : `${c.green}${item.value}${c.reset}`;
    lines.push(` ${marker} ${name} ${value}`);
    lines.push(`     ${c.dim}${HINTS[item.name]}${c.reset}`);
  });
  lines.push('');
  lines.push(`${c.dim}↑/↓ move   enter edit   d unset   q quit${c.reset}`);
  if (message) lines.push(`${c.yellow}${message}${c.reset}`);

  process.stdout.write(`${ESC}2J${ESC}H${lines.join('\n')}\n`);
}

function ask(question: string, initial = ''): Promise<string> {
  return new Promise((resolve) => {
    process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stdout.write(`${ESC}?25h`);
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write(`${ESC}?25l`);
      resolve(answer.trim());
    });
    rl.write(initial);
  });
}

async function edit(): Promise<void> {
  const item = items[selected];
  if (!item) return;
  const current = item.value ?? '';
  const answer = await ask(`${c.cyan}${item.name}${c.reset} > `, current);
  if (answer === '') {
    message = 'Empty value ignored. Use "d" to unset.';
  } else if (answer !== current) {
    setSetting(item.name, answer);
    message = `Saved ${item.name}`;
  } else {
    message = 'No change';
  }
  refresh();
}

function unset(): void {
  const item = items[selected];
  if (!item) return;
  if (item.value === undefined) {
    message = `${item.name} is already unset`;
    return;
  }
  unsetSetting(item.name);
  message = `Unset ${item.name}`;
  refresh();
}

function exit(code = 0): never {
  process.stdout.write(`${ESC}?25h\n`);
  if (process.stdin.isTTY) process.stdin.setRawMode(false);
  process.exit(code);
}

async function onKey(_str: string | undefined, key: readline.Key = {}): Promise<void> {
  if (key.ctrl && key.name === 'c') exit(0);
  if (key.name === 'q' || key.name === 'escape') exit(0);

  message = '';
  if (items.length === 0) {
    render();
    return;
  }
  if (key.name === 'up') selected = (selected - 1 + items.length) % items.length;
  else if (key.name === 'down') selected = (selected + 1) % items.length;
  else if (key.name === 'd') unset();
  else if (key.name === 'return') {
    process.stdin.removeListener('keypress', onKey);
    await edit();
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('keypress', onKey);
  }
  render();
}

/**
 * Interactive editor for the VM/SSH settings (vm.host, vm.user, vm.key, vm.env-path).
 */
export function runSettingsTui(): void {
  if (!process.stdin.isTTY) {
    console.error('envman config needs an interactive terminal. Use "envman config set <setting> <value>" instead.');
    process.exit(1);
  }

  refresh();
  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdout.write(`${ESC}?25l`);
  process.stdin.on('keypress', onKey);
  // The description wraps to the terminal width, so redraw when the window changes size.
  process.stdout.on('resize', render);
  render();
}

if (import.meta.main) runSettingsTui();
