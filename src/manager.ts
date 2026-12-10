import { readFileSync, writeFileSync, existsSync } from 'fs';
import { dirname } from 'path';
import { mkdirSync } from 'fs';

export type EnvVars = Record<string, string>;

export interface EnvVar {
  key: string;
  value: string;
}

export interface EnvSection {
  title: string | null;
  vars: EnvVar[];
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export class EnvManager {
  file: string;
  globalMode: boolean;

  constructor(file = '.env', globalMode = false) {
    this.file = file;
    this.globalMode = globalMode;
  }

  // Parse .env file format
  static parse(content: string): EnvVars {
    const vars: EnvVars = {};
    const lines = content.split('\n');

    for (const line of lines) {
      const trimmed = line.trim();
      // Skip empty lines and comments
      if (!trimmed || trimmed.startsWith('#')) continue;

      const eqIndex = trimmed.indexOf('=');
      if (eqIndex === -1) continue;

      const key = trimmed.slice(0, eqIndex).trim();
      let value = trimmed.slice(eqIndex + 1).trim();

      // Remove quotes if present
      if ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }

      vars[key] = value;
    }

    return vars;
  }

  // Parse .env file format, grouping variables under the comment that precedes them
  static parseSections(content: string): EnvSection[] {
    const sections: EnvSection[] = [];
    let current: EnvSection = { title: null, vars: [] };

    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      if (trimmed.startsWith('#')) {
        // A comment starts a new section, unless the current one has no variables yet
        if (current.vars.length > 0 || current.title !== null) sections.push(current);
        current = { title: trimmed.replace(/^#+\s*/, ''), vars: [] };
        continue;
      }

      const eqIndex = trimmed.indexOf('=');
      if (eqIndex === -1) continue;

      const key = trimmed.slice(0, eqIndex).trim().replace(/^export\s+/, '');
      let value = trimmed.slice(eqIndex + 1).trim();

      // Remove quotes if present
      if ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }

      current.vars.push({ key, value });
    }

    if (current.vars.length > 0) sections.push(current);
    return sections;
  }

  // Quote values with spaces or special characters
  static formatValue(v: string): string {
    const needsQuotes = v.includes(' ') || v.includes('\n') || v.includes('=');
    return needsQuotes ? `"${v.replace(/"/g, '\\"')}"` : v;
  }

  // Format variables to .env file format
  static format(vars: EnvVars): string {
    return Object.entries(vars)
      .map(([k, v]) => `${k}=${EnvManager.formatValue(v)}`)
      .join('\n') + '\n';
  }

  /**
   * Apply changes to raw .env content without touching any other line: comments, blank
   * lines, ordering, `export` prefixes and line endings are kept as they are.
   * A key in `updates` has its line(s) rewritten in place, or is appended if absent;
   * a key in `removals` has only its own line(s) removed.
   */
  static applyChanges(content: string, updates: EnvVars, removals: string[] = []): string {
    const eol = content.includes('\r\n') ? '\r\n' : '\n';
    const lines = content.length ? content.split(/\r?\n/) : [];
    // A trailing newline leaves an empty last element; set it aside and restore it at the end
    const hadTrailingNewline = lines.length > 0 && lines[lines.length - 1] === '';
    if (hadTrailingNewline) lines.pop();

    const bare = (k: string): string => k.trim().replace(/^export\s+/, '');
    const updateMap = new Map(Object.entries(updates).map(([k, v]) => [bare(k), v]));
    const removeSet = new Set(removals.map(bare));
    const seen = new Set<string>();

    const out: string[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      const eqIndex = trimmed.indexOf('=');
      if (!trimmed || trimmed.startsWith('#') || eqIndex === -1) {
        out.push(line);
        continue;
      }

      const rawKey = trimmed.slice(0, eqIndex).trim();
      const key = bare(rawKey);
      if (removeSet.has(key)) continue;

      const value = updateMap.get(key);
      if (value === undefined) {
        out.push(line);
        continue;
      }

      seen.add(key);
      const indent = line.slice(0, line.length - line.trimStart().length);
      out.push(`${indent}${rawKey}=${EnvManager.formatValue(value)}`);
    }

    for (const [key, value] of updateMap) {
      if (!seen.has(key)) out.push(`${key}=${EnvManager.formatValue(value)}`);
    }

    if (out.length === 0) return '';
    // Keep the file's own final-newline choice; a new file gets one
    return out.join(eol) + (hadTrailingNewline || lines.length === 0 ? eol : '');
  }

  async set(key: string, value: string): Promise<void> {
    if (this.globalMode) {
      process.env[key] = value;
      return;
    }

    this._update({ [key]: value });
  }

  async get(key: string): Promise<string | null> {
    if (this.globalMode) {
      return process.env[key] || null;
    }

    const vars = await this.list();
    return vars[key] || null;
  }

  async list(): Promise<EnvVars> {
    if (this.globalMode) {
      return Object.fromEntries(
        Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined)
      );
    }

    if (!existsSync(this.file)) {
      return {};
    }

    const content = readFileSync(this.file, 'utf-8');
    return EnvManager.parse(content);
  }

  // Same as list(), but keeps each variable's comment section
  async listSections(): Promise<EnvSection[]> {
    if (!existsSync(this.file)) {
      return [];
    }

    const content = readFileSync(this.file, 'utf-8');
    return EnvManager.parseSections(content);
  }

  async delete(key: string): Promise<void> {
    if (this.globalMode) {
      delete process.env[key];
      return;
    }

    this._update({}, [key]);
  }

  async loadFromFile(sourceFile: string): Promise<number> {
    if (!existsSync(sourceFile)) {
      throw new Error(`File not found: ${sourceFile}`);
    }

    const content = readFileSync(sourceFile, 'utf-8');
    const newVars = EnvManager.parse(content);
    this._update(newVars);

    return Object.keys(newVars).length;
  }

  async saveToFile(destFile: string): Promise<void> {
    const vars = await this.list();
    const dir = dirname(destFile);
    
    if (dir && !existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    writeFileSync(destFile, EnvManager.format(vars), 'utf-8');
  }

  async copyFile(sourceFile: string, destFile: string): Promise<void> {
    if (!existsSync(sourceFile)) {
      throw new Error(`File not found: ${sourceFile}`);
    }

    const content = readFileSync(sourceFile, 'utf-8');
    const dir = dirname(destFile);
    
    if (dir && !existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    writeFileSync(destFile, content, 'utf-8');
  }

  async validate(file: string): Promise<ValidationResult> {
    if (!existsSync(file)) {
      return { valid: false, errors: [`File not found: ${file}`] };
    }

    const errors: string[] = [];
    try {
      const content = readFileSync(file, 'utf-8');
      const lines = content.split('\n');

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!.trim();
        if (!line || line.startsWith('#')) continue;

        const eqIndex = line.indexOf('=');
        if (eqIndex === -1) {
          errors.push(`Line ${i + 1}: No '=' found in: ${line}`);
          continue;
        }

        const key = line.slice(0, eqIndex).trim();
        if (!key.match(/^[A-Z_][A-Z0-9_]*$/i)) {
          errors.push(`Line ${i + 1}: Invalid key name: ${key}`);
        }
      }

      return { valid: errors.length === 0, errors };
    } catch (err) {
      return { valid: false, errors: [(err as Error).message] };
    }
  }

  async merge(file1: string, file2: string): Promise<EnvVars> {
    if (!existsSync(file1)) throw new Error(`File not found: ${file1}`);
    if (!existsSync(file2)) throw new Error(`File not found: ${file2}`);

    const content1 = readFileSync(file1, 'utf-8');
    const content2 = readFileSync(file2, 'utf-8');

    const vars1 = EnvManager.parse(content1);
    const vars2 = EnvManager.parse(content2);

    return { ...vars1, ...vars2 };
  }

  async diff(file1: string, file2: string): Promise<string> {
    if (!existsSync(file1)) throw new Error(`File not found: ${file1}`);
    if (!existsSync(file2)) throw new Error(`File not found: ${file2}`);

    const content1 = readFileSync(file1, 'utf-8');
    const content2 = readFileSync(file2, 'utf-8');

    const vars1 = EnvManager.parse(content1);
    const vars2 = EnvManager.parse(content2);

    const allKeys = new Set([...Object.keys(vars1), ...Object.keys(vars2)]);
    const diffs: string[] = [];

    for (const key of allKeys) {
      const val1 = vars1[key];
      const val2 = vars2[key];

      if (val1 === undefined) {
        diffs.push(`+ ${key}="${val2}" (only in ${file2})`);
      } else if (val2 === undefined) {
        diffs.push(`- ${key}="${val1}" (only in ${file1})`);
      } else if (val1 !== val2) {
        diffs.push(`~ ${key}: "${val1}" → "${val2}"`);
      }
    }

    return diffs.length > 0 ? diffs.join('\n') : 'Files are identical';
  }

  // Edit the env file in place, keeping every line not being changed
  private _update(updates: EnvVars, removals: string[] = []): void {
    const dir = dirname(this.file);
    if (dir && !existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    const content = existsSync(this.file) ? readFileSync(this.file, 'utf-8') : '';
    writeFileSync(this.file, EnvManager.applyChanges(content, updates, removals), 'utf-8');
  }
}
