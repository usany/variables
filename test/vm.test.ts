import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractBlock, mergeNewKeys } from '../src/vm.ts';

describe('extractBlock', () => {
  const remote = '# Practice\nX=1\nY=2\n\n# Practicing\nZ=3\n\n# Prod\nP=4\n';

  it('returns the block with that header, ending in a newline', () => {
    assert.equal(extractBlock(remote, 'Practice'), '# Practice\nX=1\nY=2\n');
  });

  it('ignores case and surrounding spaces in the name', () => {
    assert.equal(extractBlock(remote, '  PROD '), '# Prod\nP=4\n');
  });

  it('does not match a longer header that starts with the name', () => {
    assert.equal(extractBlock(remote, 'practicing'), '# Practicing\nZ=3\n');
    assert.throws(() => extractBlock('# Practicing\nZ=3\n', 'Practice'), /No "# Practice" block/);
  });

  it('accepts ## headers and CRLF content', () => {
    assert.equal(extractBlock('## Dev\r\nA=1\r\n\r\n# Other\r\nB=2\r\n', 'dev'), '## Dev\r\nA=1\n');
  });

  it('treats lines with only spaces as block separators', () => {
    assert.equal(extractBlock('# A\nX=1\n   \n# B\nY=2', 'B'), '# B\nY=2\n');
  });

  it('throws when no block matches', () => {
    assert.throws(() => extractBlock(remote, 'missing'), /No "# missing" block found/);
  });
});

describe('mergeNewKeys', () => {
  it('adds a missing key to the end of the matching local block', () => {
    const local = '# Dev\nA=1\n\n# Other\nO=1\n';
    const { content, added } = mergeNewKeys(local, ['# Dev\nA=9\nB=2']);
    assert.deepEqual(added, ['B']);
    assert.equal(content, '# Dev\nA=1\nB=2\n\n# Other\nO=1\n');
  });

  it('never changes the value of a key that exists locally', () => {
    const { content, added } = mergeNewKeys('A=local\n', ['# Dev\nA=remote']);
    assert.deepEqual(added, []);
    assert.equal(content, 'A=local\n');
  });

  it('appends a new block with only the missing keys', () => {
    const { content, added } = mergeNewKeys('A=1\n', ['# New\nA=2\nB=3']);
    assert.deepEqual(added, ['B']);
    assert.equal(content, 'A=1\n\n# New\nB=3\n');
  });

  it('matches block headers ignoring case and # count', () => {
    const { content } = mergeNewKeys('## dev\nA=1\n', ['# Dev\nB=2']);
    assert.equal(content, '## dev\nA=1\nB=2\n');
  });

  it('builds a file from nothing', () => {
    const { content, added } = mergeNewKeys('', ['# One\nA=1', '# Two\nB=2']);
    assert.deepEqual(added, ['A', 'B']);
    assert.equal(content, '# One\nA=1\n\n# Two\nB=2\n');
  });

  it('adds a block without a header as plain lines', () => {
    assert.equal(mergeNewKeys('A=1\n', ['B=2']).content, 'A=1\n\nB=2\n');
  });

  it('adds a key found in two remote blocks only once', () => {
    const { added, content } = mergeNewKeys('', ['# One\nA=1', '# Two\nA=2\nB=2']);
    assert.deepEqual(added, ['A', 'B']);
    assert.equal(content, '# One\nA=1\n\n# Two\nB=2\n');
  });

  it('treats a local export KEY as present', () => {
    assert.deepEqual(mergeNewKeys('export A=1\n', ['A=2']).added, []);
  });

  it('keeps remote export prefixes and skips remote comments', () => {
    const { content } = mergeNewKeys('', ['# S\n# note\nexport A=1']);
    assert.equal(content, '# S\nexport A=1\n');
  });

  it('normalizes CRLF to LF', () => {
    const { content } = mergeNewKeys('# Dev\r\nA=1\r\n', ['# Dev\r\nB=2\r\n']);
    assert.equal(content, '# Dev\nA=1\nB=2\n');
  });

  it('returns empty content when there is nothing at all', () => {
    assert.deepEqual(mergeNewKeys('', []), { content: '', added: [] });
  });
});
