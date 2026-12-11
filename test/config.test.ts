import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import path from 'node:path';

// config.ts reads homedir() when it is imported, so point the home folder at a
// temporary one first: these tests must never touch the real ~/.manenv/config.json.
const home = mkdtempSync(path.join(tmpdir(), 'envman-home-'));
process.env.HOME = home;
process.env.USERPROFILE = home;

const config = await import('../src/config.ts');

after(() => rmSync(home, { recursive: true, force: true }));

describe('config file', () => {
  beforeEach(() => rmSync(path.join(home, '.manenv'), { recursive: true, force: true }));

  it('lives in the (temporary) home folder', () => {
    assert.equal(config.CONFIG_PATH, path.join(home, '.manenv', 'config.json'));
  });

  it('loads as empty when the file does not exist', () => {
    assert.deepEqual(config.loadConfig(), {});
  });

  it('set, get and unset a setting', () => {
    config.setSetting('vm.host', 'example.test');
    assert.ok(existsSync(config.CONFIG_PATH));
    assert.equal(config.getSetting('vm.host'), 'example.test');
    config.unsetSetting('vm.host');
    assert.equal(config.getSetting('vm.host'), undefined);
  });

  it('stores settings under vm with their field names', () => {
    config.setSetting('vm.key', '~/.ssh/k');
    config.setSetting('vm.env-path', '/srv/.env');
    assert.deepEqual(config.loadConfig(), { vm: { keyPath: '~/.ssh/k', envPath: '/srv/.env' } });
  });

  it('keeps unrelated top-level keys when saving', () => {
    config.saveConfig({ other: 1 });
    config.setSetting('vm.user', 'me');
    assert.deepEqual(config.loadConfig(), { other: 1, vm: { user: 'me' } });
  });

  it('lists every setting, set or not', () => {
    config.setSetting('vm.user', 'me');
    assert.deepEqual(config.listSettings(), [
      { name: 'vm.host', value: undefined },
      { name: 'vm.user', value: 'me' },
      { name: 'vm.key', value: undefined },
      { name: 'vm.env-path', value: undefined },
    ]);
  });

  it('rejects unknown setting names', () => {
    assert.throws(() => config.getSetting('vm.nope'), /Unknown setting "vm.nope"/);
    assert.throws(() => config.setSetting('toString', 'x'), /Unknown setting/);
  });

  it('reports a broken config file', () => {
    mkdirSync(path.dirname(config.CONFIG_PATH), { recursive: true });
    writeFileSync(config.CONFIG_PATH, '{ not json');
    assert.throws(() => config.loadConfig(), /Cannot read config file/);
  });
});

describe('resolveVmSettings', () => {
  beforeEach(() => rmSync(path.join(home, '.manenv'), { recursive: true, force: true }));

  it('needs a host', () => {
    assert.throws(() => config.resolveVmSettings(), /No server configured/);
  });

  it('fills in defaults', () => {
    assert.deepEqual(config.resolveVmSettings({ host: 'h' }), {
      host: 'h',
      user: userInfo().username,
      keyPath: path.join(home, '.ssh/id_rsa'),
      envPath: '~/.env',
    });
  });

  it('uses saved settings', () => {
    config.setSetting('vm.host', 'saved-host');
    config.setSetting('vm.user', 'saved-user');
    const s = config.resolveVmSettings();
    assert.equal(s.host, 'saved-host');
    assert.equal(s.user, 'saved-user');
  });

  it('lets overrides win over saved settings', () => {
    config.setSetting('vm.host', 'saved-host');
    assert.equal(config.resolveVmSettings({ host: 'override' }).host, 'override');
  });

  it('expands ~ in the key path only', () => {
    const s = config.resolveVmSettings({ host: 'h', keyPath: '~/k', envPath: '~/remote.env' });
    assert.equal(s.keyPath, path.join(home, 'k'));
    assert.equal(s.envPath, '~/remote.env');
    assert.equal(config.resolveVmSettings({ host: 'h', keyPath: '~' }).keyPath, home);
  });

  it('leaves absolute key paths alone', () => {
    assert.equal(config.resolveVmSettings({ host: 'h', keyPath: '/abs/key' }).keyPath, '/abs/key');
  });
});
