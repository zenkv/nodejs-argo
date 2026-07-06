const crypto = require('crypto');

const USERNAME_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

function createInitialStore() {
  return {
    version: 1,
    users: {},
  };
}

function normalizeStore(store) {
  if (!store || typeof store !== 'object') {
    return createInitialStore();
  }
  if (!store.users || typeof store.users !== 'object' || Array.isArray(store.users)) {
    store.users = {};
  }
  if (!store.version) {
    store.version = 1;
  }
  return store;
}

function validateUsername(username) {
  if (!username || !USERNAME_PATTERN.test(username)) {
    throw new Error('Invalid username. Use 1-64 letters, numbers, dot, underscore, or dash.');
  }
}

function getUser(store, username) {
  normalizeStore(store);
  return store.users[username] || null;
}

function findVlessInbounds(config) {
  return (config.inbounds || []).filter((inbound) => (
    inbound && (inbound.protocol === 'vless' || inbound.type === 'vless')
  ));
}

function getClients(inbound) {
  if (!inbound.settings || typeof inbound.settings !== 'object') {
    inbound.settings = {};
  }
  if (!Array.isArray(inbound.settings.clients)) {
    inbound.settings.clients = [];
  }
  return inbound.settings.clients;
}

function nextUsername(store) {
  normalizeStore(store);
  const numbers = Object.keys(store.users)
    .map((name) => /^user(\d+)$/.exec(name))
    .filter(Boolean)
    .map((match) => Number(match[1]));
  const next = numbers.length ? Math.max(...numbers) + 1 : 1;
  return `user${next}`;
}

function generateUuid() {
  if (crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return crypto.randomBytes(16).toString('hex').replace(
    /^(.{8})(.{4})(.{4})(.{4})(.{12})$/,
    '$1-$2-$3-$4-$5',
  );
}

function addUser(store, options = {}) {
  normalizeStore(store);
  const username = options.username || nextUsername(store);
  validateUsername(username);
  if (store.users[username]) {
    throw new Error(`User '${username}' already exists`);
  }
  const uuid = options.uuid || generateUuid();
  store.users[username] = {
    name: username,
    uuid,
    disabled: false,
    expireAt: null,
    createdAt: options.now || Math.floor(Date.now() / 1000),
  };
  return store.users[username];
}

function requireUser(store, username) {
  validateUsername(username);
  const user = getUser(store, username);
  if (!user) {
    throw new Error(`User '${username}' not found`);
  }
  return user;
}

function disableUser(store, username) {
  const user = requireUser(store, username);
  user.disabled = true;
  user.expireAt = null;
  return user;
}

function enableUser(store, username) {
  const user = requireUser(store, username);
  user.disabled = false;
  user.expireAt = null;
  return user;
}

function deleteUser(store, username) {
  requireUser(store, username);
  delete store.users[username];
  return { name: username };
}

function getBaseTimestamp(user, daysInput, now) {
  if (/^[+-]/.test(daysInput) && user.expireAt) {
    return user.expireAt;
  }
  return now;
}

function setUserExpiration(store, username, daysInput = '30', now = Math.floor(Date.now() / 1000)) {
  const user = requireUser(store, username);
  const normalizedDays = String(daysInput || '30').replace(/^ /, '+');
  const days = Number(normalizedDays);
  if (!Number.isFinite(days)) {
    throw new Error('Invalid days value');
  }
  const baseTimestamp = getBaseTimestamp(user, normalizedDays, now);
  const targetTimestamp = Math.floor(baseTimestamp + days * 86400);
  if (targetTimestamp <= now) {
    user.disabled = true;
    user.expireAt = null;
    return {
      action: 'disabled_immediately',
      user: username,
      willExpireAt: targetTimestamp,
    };
  }
  user.disabled = false;
  user.expireAt = targetTimestamp;
  return {
    action: 'set_expire',
    user: username,
    willExpireAt: targetTimestamp,
  };
}

function managedClientForInbound(inbound, user) {
  const base = {
    id: user.uuid,
    email: user.name,
  };
  const existing = getClients(inbound)[0] || {};
  if (existing.level !== undefined) {
    base.level = existing.level;
  }
  if (existing.flow) {
    base.flow = existing.flow;
  }
  return base;
}

function applyManagedVlessUsers(config, store) {
  normalizeStore(store);
  const managedIds = new Set(Object.values(store.users).map((user) => user.uuid));
  const activeUsers = Object.values(store.users).filter((user) => !user.disabled);

  for (const inbound of findVlessInbounds(config)) {
    const clients = getClients(inbound);
    inbound.settings.clients = clients.filter((client) => !managedIds.has(client.id));
    for (const user of activeUsers) {
      inbound.settings.clients.push(managedClientForInbound(inbound, user));
    }
  }

  return config;
}

function getHelpResponse() {
  return {
    status: 'error',
    message: 'Invalid action.',
    valid_actions: {
      status: 'Query users. Example: action=status[&user=xxx]',
      add: 'Add user. Example: action=add[&user=xxx]',
      delete: 'Delete user. Example: action=delete&user=xxx',
      disable: 'Disable user. Example: action=disable&user=xxx',
      enable: 'Enable user. Example: action=enable&user=xxx',
      set_expire: 'Set expiration, supports 30, +30, -10. Example: action=set_expire&user=xxx&days=+30',
    },
  };
}

function expireDueUsers(store, now = Math.floor(Date.now() / 1000)) {
  normalizeStore(store);
  const expired = [];
  for (const user of Object.values(store.users)) {
    if (user.expireAt && user.expireAt <= now && !user.disabled) {
      user.disabled = true;
      user.expireAt = null;
      expired.push(user.name);
    }
  }
  return expired;
}

module.exports = {
  createInitialStore,
  normalizeStore,
  validateUsername,
  findVlessInbounds,
  applyManagedVlessUsers,
  addUser,
  disableUser,
  enableUser,
  deleteUser,
  getHelpResponse,
  setUserExpiration,
  expireDueUsers,
  getUser,
  nextUsername,
};
