# VLESS User API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a token-protected API for managing API-created VLESS users in the current xray config.

**Architecture:** Add a side-effect-free `lib/vless-manager.js` for user store and xray config transformations, then wire it into `index.js` for routing, persistence, config rewrite, and xray restart. The manager locates VLESS inbounds by protocol/type instead of array position and only mutates VLESS clients.

**Tech Stack:** Node.js CommonJS, built-in `node:test`, built-in `crypto`, existing HTTP server, existing xray config generation.

---

### Task 1: Add Pure VLESS Manager Tests

**Files:**
- Create: `test/vless-manager.test.js`
- Create: `lib/vless-manager.js`

- [ ] **Step 1: Write failing tests**

Create tests that import:

```js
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
```

The tests cover:

- VLESS inbound can be found when it appears after VMess and Trojan.
- `applyManagedVlessUsers` adds active users only to VLESS inbounds.
- Disabled users are removed only from VLESS inbounds.
- VMess and Trojan clients remain unchanged.
- Invalid action help includes `valid_actions`.
- Expiration in the past disables the user immediately.

- [ ] **Step 2: Run tests and verify failure**

Run: `npm test`

Expected: FAIL because `lib/vless-manager.js` does not exist.

### Task 2: Implement Pure VLESS Manager

**Files:**
- Create: `lib/vless-manager.js`

- [ ] **Step 1: Implement store and matching helpers**

Implement `createInitialStore`, `findVlessInbounds`, username validation, next username generation, and user lookup.

- [ ] **Step 2: Implement user actions**

Implement `addUser`, `disableUser`, `enableUser`, `deleteUser`, and `setUserExpiration`.

- [ ] **Step 3: Implement config application**

Implement `applyManagedVlessUsers(config, store)` to remove managed users from VLESS clients and then add active managed users back to every VLESS inbound, preserving VMess/Trojan inbounds unchanged.

- [ ] **Step 4: Run tests**

Run: `npm test`

Expected: PASS for Komari tests and VLESS manager tests.

### Task 3: Wire API Into Runtime

**Files:**
- Modify: `index.js`

- [ ] **Step 1: Add API environment constants**

Add `VLESS_API_TOKEN`, `VLESS_API_PATH`, and `VLESS_USERS_FILE`.

- [ ] **Step 2: Apply managed users during config generation**

After building the xray config object in `generateConfig`, load the VLESS store and call `applyManagedVlessUsers(config, store)` before writing `config.json`.

- [ ] **Step 3: Add API route**

In the HTTP server, parse `req.url` with `URL`. If `VLESS_API_TOKEN` is set and pathname matches `VLESS_API_PATH`, process `status`, `add`, `delete`, `disable`, `enable`, and `set_expire`, then return JSON.

- [ ] **Step 4: Restart xray after mutations**

After mutating actions, save the store, regenerate `config.json`, kill the current xray process by randomized `webName`, and start it again with `webPath -c config.json`.

- [ ] **Step 5: Preserve runtime files when API is enabled**

When `VLESS_API_TOKEN` is set, do not delete `webPath` or `configPath` in `cleanFiles`.

### Task 4: Documentation and Verification

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Document variables and examples**

Add `VLESS_API_TOKEN`, `VLESS_API_PATH`, and `VLESS_USERS_FILE` to the environment table. Add API examples for each action.

- [ ] **Step 2: Run verification**

Run:

```bash
npm test
node --check index.js
node --check lib/vless-manager.js
```

Expected: all commands exit 0.
