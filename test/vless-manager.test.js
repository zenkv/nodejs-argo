const test = require('node:test');
const assert = require('node:assert/strict');

const {
  findVlessInbounds,
  applyManagedVlessUsers,
  createInitialStore,
  addUser,
  disableUser,
  enableUser,
  deleteUser,
  getHelpResponse,
  setUserExpiration,
} = require('../lib/vless-manager');

function sampleConfig() {
  return {
    inbounds: [
      {
        port: 3003,
        protocol: 'vmess',
        settings: { clients: [{ id: 'vmess-id', alterId: 0 }] },
      },
      {
        port: 3004,
        protocol: 'trojan',
        settings: { clients: [{ password: 'trojan-password' }] },
      },
      {
        port: 3002,
        protocol: 'vless',
        settings: { clients: [{ id: 'base-vless-id', level: 0 }] },
        streamSettings: { network: 'ws' },
      },
      {
        port: 8001,
        protocol: 'vless',
        settings: { clients: [{ id: 'base-vision-id', flow: 'xtls-rprx-vision' }] },
        streamSettings: { network: 'tcp' },
      },
    ],
  };
}

test('finds VLESS inbounds without assuming the first inbound', () => {
  const inbounds = findVlessInbounds(sampleConfig());

  assert.equal(inbounds.length, 2);
  assert.deepEqual(inbounds.map((inbound) => inbound.port), [3002, 8001]);
});

test('adds active managed users only to VLESS inbounds', () => {
  const store = createInitialStore();
  addUser(store, { username: 'alice', uuid: 'alice-uuid' });
  const config = applyManagedVlessUsers(sampleConfig(), store);

  const vmessClients = config.inbounds[0].settings.clients;
  const trojanClients = config.inbounds[1].settings.clients;
  const wsVlessClients = config.inbounds[2].settings.clients;
  const tcpVlessClients = config.inbounds[3].settings.clients;

  assert.deepEqual(vmessClients, [{ id: 'vmess-id', alterId: 0 }]);
  assert.deepEqual(trojanClients, [{ password: 'trojan-password' }]);
  assert.equal(wsVlessClients.some((client) => client.id === 'alice-uuid' && client.email === 'alice'), true);
  assert.equal(tcpVlessClients.some((client) => client.id === 'alice-uuid' && client.email === 'alice'), true);
});

test('disabled users are removed from VLESS inbounds and other protocols stay untouched', () => {
  const store = createInitialStore();
  addUser(store, { username: 'alice', uuid: 'alice-uuid' });
  disableUser(store, 'alice');
  const config = applyManagedVlessUsers(sampleConfig(), store);

  assert.equal(config.inbounds[2].settings.clients.some((client) => client.id === 'alice-uuid'), false);
  assert.equal(config.inbounds[3].settings.clients.some((client) => client.id === 'alice-uuid'), false);
  assert.deepEqual(config.inbounds[0].settings.clients, [{ id: 'vmess-id', alterId: 0 }]);
  assert.deepEqual(config.inbounds[1].settings.clients, [{ password: 'trojan-password' }]);
});

test('enable and delete update the managed store', () => {
  const store = createInitialStore();
  addUser(store, { username: 'alice', uuid: 'alice-uuid' });
  disableUser(store, 'alice');
  enableUser(store, 'alice');

  assert.equal(store.users.alice.disabled, false);

  deleteUser(store, 'alice');

  assert.equal(store.users.alice, undefined);
});

test('help response includes valid action guidance', () => {
  const help = getHelpResponse();

  assert.equal(help.status, 'error');
  assert.equal(help.message, 'Invalid action.');
  assert.equal(Object.hasOwn(help.valid_actions, 'status'), true);
  assert.equal(Object.hasOwn(help.valid_actions, 'set_expire'), true);
});

test('expiration in the past disables the user immediately', () => {
  const store = createInitialStore();
  addUser(store, { username: 'alice', uuid: 'alice-uuid' });

  const result = setUserExpiration(store, 'alice', '-1', 1_700_000_000);

  assert.equal(result.action, 'disabled_immediately');
  assert.equal(store.users.alice.disabled, true);
  assert.equal(store.users.alice.expireAt, null);
});
