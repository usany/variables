import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { EnvManager } from '../src/manager.ts';

describe('EnvManager.parse', () => {
  it('reads KEY=value pairs', () => {
    assert.deepEqual(EnvManager.parse('A=1\nB=2\n'), { A: '1', B: '2' });
  });

  it('skips comments, blank lines and lines without =', () => {
    assert.deepEqual(EnvManager.parse('# comment\n\nNOEQUALS\nA=1'), { A: '1' });
  });

  it('strips matching single or double quotes', () => {
    assert.deepEqual(EnvManager.parse(`A="x y"\nB='z w'`), { A: 'x y', B: 'z w' });
  });

  it('keeps = signs inside the value', () => {
    assert.deepEqual(EnvManager.parse('URL=a=b=c'), { URL: 'a=b=c' });
  });

  it('trims spaces around key and value', () => {
    assert.deepEqual(EnvManager.parse('  A  =  1  '), { A: '1' });
  });

  it('handles CRLF line endings', () => {
    assert.deepEqual(EnvManager.parse('A=1\r\nB=2\r\n'), { A: '1', B: '2' });
  });

  it('allows empty values', () => {
    assert.deepEqual(EnvManager.parse('A='), { A: '' });
  });

  it('strips an export prefix from the key', () => {
    assert.deepEqual(EnvManager.parse('export A=1'), { A: '1' });
  });

  it('lets a later duplicate key win', () => {
    assert.deepEqual(EnvManager.parse('A=1\nA=2'), { A: '2' });
  });
});

describe('EnvManager.parseSections', () => {
  it('groups variables under the comment before them', () => {
    const sections = EnvManager.parseSections('# Database\nDB=x\n\n# Api\nKEY=y\n');
    assert.deepEqual(sections, [
      { title: 'Database', vars: [{ key: 'DB', value: 'x' }] },
      { title: 'Api', vars: [{ key: 'KEY', value: 'y' }] },
    ]);
  });

  it('puts variables before any comment in an untitled section', () => {
    const sections = EnvManager.parseSections('A=1\n# Later\nB=2');
    assert.equal(sections[0]!.title, null);
    assert.deepEqual(sections[0]!.vars, [{ key: 'A', value: '1' }]);
    assert.equal(sections[1]!.title, 'Later');
  });

  it('strips export prefixes and quotes', () => {
    const [section] = EnvManager.parseSections('# S\nexport A="x y"');
    assert.deepEqual(section!.vars, [{ key: 'A', value: 'x y' }]);
  });

  it('returns nothing for empty content', () => {
    assert.deepEqual(EnvManager.parseSections(''), []);
  });
});

describe('EnvManager.formatValue / format', () => {
  it('leaves plain values unquoted', () => {
    assert.equal(EnvManager.formatValue('abc'), 'abc');
  });

  it('quotes values with spaces or =', () => {
    assert.equal(EnvManager.formatValue('a b'), '"a b"');
    assert.equal(EnvManager.formatValue('a=b'), '"a=b"');
  });

  it('formats one KEY=value per line with a final newline', () => {
    assert.equal(EnvManager.format({ A: '1', B: 'x y' }), 'A=1\nB="x y"\n');
  });

  it('round-trips through parse', () => {
    const vars = { A: '1', B: 'has space', C: 'k=v', D: '' };
    assert.deepEqual(EnvManager.parse(EnvManager.format(vars)), vars);
  });
});

describe('EnvManager.applyChanges', () => {
  it('updates a key in place and keeps comments and order', () => {
    const before = '# top\nA=1\n\n# mid\nB=2\n';
    const after = EnvManager.applyChanges(before, { A: '9' });
    assert.equal(after, '# top\nA=9\n\n# mid\nB=2\n');
  });

  it('appends keys that are not present', () => {
    assert.equal(EnvManager.applyChanges('A=1\n', { B: '2' }), 'A=1\nB=2\n');
  });

  it('removes only the named keys', () => {
    assert.equal(EnvManager.applyChanges('# c\nA=1\nB=2\n', {}, ['A']), '# c\nB=2\n');
  });

  it('keeps an export prefix and indentation when updating', () => {
    assert.equal(EnvManager.applyChanges('  export A=1\n', { A: '2' }), '  export A=2\n');
  });

  it('keeps CRLF line endings', () => {
    assert.equal(EnvManager.applyChanges('A=1\r\nB=2\r\n', { B: '3' }), 'A=1\r\nB=3\r\n');
  });

  it('keeps a missing final newline', () => {
    assert.equal(EnvManager.applyChanges('A=1', { A: '2' }), 'A=2');
  });

  it('gives a new file a final newline', () => {
    assert.equal(EnvManager.applyChanges('', { A: '1' }), 'A=1\n');
  });

  it('quotes new values that need it', () => {
    assert.equal(EnvManager.applyChanges('', { A: 'x y' }), 'A="x y"\n');
  });

  it('returns empty content when everything is removed', () => {
    assert.equal(EnvManager.applyChanges('A=1\n', {}, ['A']), '');
  });
});

describe('EnvManager with a file', () => {
  let dir: string;
  let file: string;
  let m: EnvManager;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'envman-test-'));
    file = path.join(dir, '.env');
    m = new EnvManager(file);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('returns empty results when the file does not exist', async () => {
    assert.deepEqual(await m.list(), {});
    assert.deepEqual(await m.listSections(), []);
    assert.equal(await m.get('A'), null);
  });

  it('set creates the file, including missing folders', async () => {
    const nested = new EnvManager(path.join(dir, 'a', 'b', '.env'));
    await nested.set('A', '1');
    assert.equal(await nested.get('A'), '1');
  });

  it('set, get and delete a key', async () => {
    await m.set('KEY', 'value');
    assert.equal(await m.get('KEY'), 'value');
    await m.delete('KEY');
    assert.equal(await m.get('KEY'), null);
  });

  it('set keeps the other lines of the file', async () => {
    writeFileSync(file, '# keep me\nA=1\n\nB=2\n');
    await m.set('A', '5');
    assert.equal(readFileSync(file, 'utf-8'), '# keep me\nA=5\n\nB=2\n');
  });

  it('get finds a key written with export', async () => {
    writeFileSync(file, 'export A=1\n');
    assert.equal(await m.get('A'), '1');
    await m.set('A', '2');
    assert.equal(await m.get('A'), '2');
    assert.equal(readFileSync(file, 'utf-8'), 'export A=2\n');
  });

  it('listSections groups by comment', async () => {
    writeFileSync(file, '# S\nA=1\n');
    assert.deepEqual(await m.listSections(), [{ title: 'S', vars: [{ key: 'A', value: '1' }] }]);
  });

  it('loadFromFile merges another file and returns its key count', async () => {
    writeFileSync(file, 'A=1\nB=2\n');
    const src = path.join(dir, 'other.env');
    writeFileSync(src, 'B=20\nC=30\n');
    assert.equal(await m.loadFromFile(src), 2);
    assert.deepEqual(await m.list(), { A: '1', B: '20', C: '30' });
  });

  it('loadFromFile throws for a missing file', async () => {
    await assert.rejects(m.loadFromFile(path.join(dir, 'nope')), /File not found/);
  });

  it('saveToFile writes all variables, creating folders', async () => {
    writeFileSync(file, '# c\nA=1\nB=x y\n');
    const dest = path.join(dir, 'out', 'copy.env');
    await m.saveToFile(dest);
    assert.equal(readFileSync(dest, 'utf-8'), 'A=1\nB="x y"\n');
  });

  it('validate accepts a good file', async () => {
    writeFileSync(file, '# c\nA=1\n_B2=x\n');
    assert.deepEqual(await m.validate(file), { valid: true, errors: [] });
  });

  it('validate reports bad lines with line numbers', async () => {
    writeFileSync(file, 'A=1\nNOEQUALS\n1BAD=x\n');
    const result = await m.validate(file);
    assert.equal(result.valid, false);
    assert.equal(result.errors.length, 2);
    assert.match(result.errors[0]!, /^Line 2: No '='/);
    assert.match(result.errors[1]!, /^Line 3: Invalid key name: 1BAD/);
  });

  it('validate accepts export prefixes', async () => {
    writeFileSync(file, 'export A=1\n');
    assert.deepEqual(await m.validate(file), { valid: true, errors: [] });
  });

  it('validate reports a missing file', async () => {
    const result = await m.validate(path.join(dir, 'nope'));
    assert.equal(result.valid, false);
    assert.match(result.errors[0]!, /File not found/);
  });

  it('merge lets the second file win', async () => {
    const f1 = path.join(dir, '1.env');
    const f2 = path.join(dir, '2.env');
    writeFileSync(f1, 'A=1\nB=1\n');
    writeFileSync(f2, 'B=2\nC=2\n');
    assert.deepEqual(await m.merge(f1, f2), { A: '1', B: '2', C: '2' });
    assert.ok(!existsSync(file), 'merge must not write the env file');
  });

  it('merge throws when a file is missing', async () => {
    const f1 = path.join(dir, '1.env');
    writeFileSync(f1, 'A=1\n');
    await assert.rejects(m.merge(f1, path.join(dir, 'nope')), /File not found/);
  });
});

describe('EnvManager in global mode', () => {
  const KEY = 'ENVMAN_TEST_GLOBAL_KEY';
  afterEach(() => { delete process.env[KEY]; });

  it('reads and writes process.env, not a file', async () => {
    const m = new EnvManager('/does/not/matter/.env', true);
    await m.set(KEY, 'v');
    assert.equal(process.env[KEY], 'v');
    assert.equal(await m.get(KEY), 'v');
    assert.equal((await m.list())[KEY], 'v');
    await m.delete(KEY);
    assert.equal(await m.get(KEY), null);
  });
});
