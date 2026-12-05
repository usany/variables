#!/usr/bin/env node

import readline from 'node:readline';
import { CONFIG_PATH, listSettings, setSetting, unsetSetting } from './config.js';

const ESC = '\x1b[';
const c = {
  reset: `${ESC}0m`,
  bold: `${ESC}1m`,
  dim: `${ESC}2m`,
  cyan: `${ESC}36m`,
  green: `${ESC}32m`,
  yellow: `${ESC}33m`,
};

const HINTS = {
  'vm.host': 'Server IP or hostname',
  'vm.user': 'SSH user (default: local username)',
  'vm.key': 'Path to SSH private key',
  'vm.env-path': 'Remote env file path (default: ~/.env)',
};

let selected = 0;
let items = [];
let message = '';

function refresh() {
  items = listSettings();
  if (selected >= items.length) selected = items.length - 1;
}

function render() {
  const lines = [];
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

function ask(question, initial = '') {
  return new Promise((resolve) => {
    process.stdin.setRawMode(false);
    process.stdin.pause();
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
    rl.write(initial);
  });
}

async function edit() {
  const item = items[selected];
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

function unset() {
  const item = items[selected];
  if (item.value === undefined) {
    message = `${item.name} is already unset`;
    return;
  }
  unsetSetting(item.name);
  message = `Unset ${item.name}`;
  refresh();
}

function exit(code = 0) {
  process.stdout.write(`${ESC}?25h\n`);
  if (process.stdin.isTTY) process.stdin.setRawMode(false);
  process.exit(code);
}

async function onKey(str, key = {}) {
  if (key.ctrl && key.name === 'c') return exit(0);
  if (key.name === 'q' || key.name === 'escape') return exit(0);

  message = '';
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

function main() {
  if (!process.stdin.isTTY) {
    console.error('envman setting needs an interactive terminal.');
    process.exit(1);
  }

  refresh();
  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdout.write(`${ESC}?25l`);
  process.stdin.on('keypress', onKey);
  render();
}

main();
