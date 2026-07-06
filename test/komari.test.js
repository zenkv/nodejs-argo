const test = require('node:test');
const assert = require('node:assert/strict');

const {
  hasKomariConfig,
  getKomariArchitecture,
  getKomariDownloadUrl,
  buildKomariArgs,
} = require('../lib/komari');

test('detects complete Komari token config', () => {
  assert.equal(hasKomariConfig({
    KOMARI_ENDPOINT: 'https://komari.example.com',
    KOMARI_TOKEN: 'client-token',
  }), true);
});

test('skips incomplete Komari config', () => {
  assert.equal(hasKomariConfig({
    KOMARI_ENDPOINT: 'https://komari.example.com',
  }), false);

  assert.equal(hasKomariConfig({
    KOMARI_TOKEN: 'client-token',
  }), false);
});

test('maps node architectures to Komari release architectures', () => {
  assert.equal(getKomariArchitecture('x64'), 'amd64');
  assert.equal(getKomariArchitecture('arm64'), 'arm64');
  assert.equal(getKomariArchitecture('arm'), 'arm');
});

test('builds Komari latest release URL', () => {
  assert.equal(
    getKomariDownloadUrl('amd64', 'latest'),
    'https://github.com/komari-monitor/komari-agent/releases/latest/download/komari-agent-linux-amd64',
  );
});

test('builds Komari tagged release URL', () => {
  assert.equal(
    getKomariDownloadUrl('arm64', '1.2.13'),
    'https://github.com/komari-monitor/komari-agent/releases/download/1.2.13/komari-agent-linux-arm64',
  );
});

test('builds token mode args before auto-discovery args', () => {
  const args = buildKomariArgs({
    endpoint: 'https://komari.example.com',
    token: 'client-token',
    autoDiscovery: 'ad-key',
    interval: '2.0',
  });

  assert.match(args, /--endpoint "https:\/\/komari\.example\.com"/);
  assert.match(args, /--token "client-token"/);
  assert.doesNotMatch(args, /--auto-discovery/);
  assert.match(args, /--interval 2\.0/);
  assert.match(args, /--disable-web-ssh/);
});

test('allows Komari web ssh when explicitly enabled', () => {
  const args = buildKomariArgs({
    endpoint: 'https://komari.example.com',
    autoDiscovery: 'ad-key',
    disableWebSsh: 'false',
  });

  assert.match(args, /--auto-discovery "ad-key"/);
  assert.doesNotMatch(args, /--disable-web-ssh/);
});