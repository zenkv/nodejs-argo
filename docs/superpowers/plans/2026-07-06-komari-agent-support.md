# Komari Agent Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Komari probe support while keeping existing Nezha behavior available.

**Architecture:** Keep the runtime in `index.js`, but isolate Komari decisions in small helper functions that can be tested without downloading or launching binaries. Startup will download and run Komari only when `KOMARI_ENDPOINT` and a token or auto-discovery key are present; otherwise it will fall back to the existing Nezha branch.

**Tech Stack:** Node.js CommonJS, built-in `node:test`, existing `axios` dependency, existing startup binary download pattern.

---

### Task 1: Add Test Coverage for Komari Helper Logic

**Files:**
- Modify: `package.json`
- Create: `test/komari.test.js`
- Create: `lib/komari.js`
- Modify: `index.js`

- [ ] **Step 1: Add a test script**

Add `test` to `package.json` scripts:

```json
"test": "node --test"
```

- [ ] **Step 2: Write failing helper tests**

Create `test/komari.test.js` with tests for:

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  hasKomariConfig,
  getKomariArchitecture,
  getKomariDownloadUrl,
  buildKomariArgs,
} = require('../lib/komari');
```

The tests assert that complete token config is detected, incomplete config is skipped, arm64 maps to `arm64`, `latest` uses the GitHub latest download URL, explicit release tags use `/releases/download/<tag>/`, token mode wins over auto-discovery, and `--disable-web-ssh` is present by default.

- [ ] **Step 3: Run tests and verify failure**

Run: `npm test`

Expected: FAIL because `lib/komari.js` does not exist yet.

### Task 2: Implement Komari Runtime Support

**Files:**
- Modify: `index.js`

- [ ] **Step 1: Add Komari environment constants**

Add `KOMARI_ENDPOINT`, `KOMARI_TOKEN`, `KOMARI_AUTO_DISCOVERY`, `KOMARI_INTERVAL`, `KOMARI_DISABLE_WEB_SSH`, `KOMARI_EXTRA_ARGS`, and `KOMARI_AGENT_VERSION`.

- [ ] **Step 2: Add helper functions**

Create `lib/komari.js` with:

```js
function hasKomariConfig(env = process.env) {}
function getKomariArchitecture(nodeArch = os.arch()) {}
function getKomariDownloadUrl(architecture, version = KOMARI_AGENT_VERSION) {}
function buildKomariArgs(options = {}) {}
```

- [ ] **Step 3: Add guarded startup exports**

Replace direct startup with:

```js
if (require.main === module) {
  start();
}

module.exports = { start, hasKomariConfig, getKomariArchitecture, getKomariDownloadUrl, buildKomariArgs };
```

- [ ] **Step 4: Download and run Komari**

Add a randomized `komariPath`, include it in `getFilesForArchitecture()` when Komari config is complete, chmod it, and run it with `nohup ${komariPath} ${args}` before the Nezha fallback branch.

- [ ] **Step 5: Include Komari cleanup**

Add `komariPath` to delayed cleanup only when Komari config is complete.

- [ ] **Step 6: Run tests and syntax check**

Run:

```bash
npm test
node --check index.js
```

Expected: PASS.

### Task 3: Update Documentation

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Document Komari variables**

Add a short Komari section and environment variable rows for `KOMARI_ENDPOINT`, `KOMARI_TOKEN`, `KOMARI_AUTO_DISCOVERY`, `KOMARI_INTERVAL`, `KOMARI_DISABLE_WEB_SSH`, `KOMARI_EXTRA_ARGS`, and `KOMARI_AGENT_VERSION`.

- [ ] **Step 2: Add an example**

Add:

```bash
export KOMARI_ENDPOINT="https://komari.example.com"
export KOMARI_TOKEN="your-komari-client-token"
```

- [ ] **Step 3: Verify docs and code references**

Run:

```bash
rg -n "KOMARI_|NEZHA_" README.md index.js test
```

Expected: Komari variables are documented and Nezha variables remain documented.
