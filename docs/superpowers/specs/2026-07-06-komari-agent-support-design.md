# Komari Agent Support Design

## Goal

Add Komari agent support to the existing nodejs-argo runtime while preserving the current Nezha v0/v1 behavior for users who still depend on `NEZHA_*` variables.

## Runtime Behavior

The application will prefer Komari when Komari configuration is present:

- If `KOMARI_ENDPOINT` is set and either `KOMARI_TOKEN` or `KOMARI_AUTO_DISCOVERY` is set, download and run `komari-agent`.
- If Komari configuration is absent, keep the existing Nezha flow unchanged.
- If neither Komari nor Nezha configuration is complete, skip probe startup and continue running xray, cloudflared, and the HTTP subscription server.

## Environment Variables

Add these variables:

- `KOMARI_ENDPOINT`: Komari server URL, for example `https://komari.example.com`.
- `KOMARI_TOKEN`: existing client token from the Komari panel.
- `KOMARI_AUTO_DISCOVERY`: Komari auto-discovery key for automatic registration.
- `KOMARI_INTERVAL`: optional realtime report interval in seconds, default `1.0`.
- `KOMARI_DISABLE_WEB_SSH`: optional boolean, default `true`, passed as `--disable-web-ssh` unless explicitly set to `false`.
- `KOMARI_EXTRA_ARGS`: optional raw extra command-line arguments for advanced Komari agent settings.
- `KOMARI_AGENT_VERSION`: optional release tag, default `latest`.

`KOMARI_TOKEN` and `KOMARI_AUTO_DISCOVERY` are mutually useful alternatives. If both are set, token mode wins because it targets an explicit Komari client.

## Download Strategy

Use official Komari agent release assets from GitHub:

- amd64: `https://github.com/komari-monitor/komari-agent/releases/download/${version}/komari-agent-linux-amd64`
- arm64: `https://github.com/komari-monitor/komari-agent/releases/download/${version}/komari-agent-linux-arm64`
- arm: `https://github.com/komari-monitor/komari-agent/releases/download/${version}/komari-agent-linux-arm`

For `latest`, use GitHub's stable redirect URL:

- `https://github.com/komari-monitor/komari-agent/releases/latest/download/komari-agent-linux-${arch}`

The existing project already downloads runtime binaries at startup and removes them later, so Komari should follow the same pattern.

## Components

Runtime changes are split between `index.js` and a side-effect-free helper module:

- Add `lib/komari.js` with `hasKomariConfig()`, architecture mapping, release URL building, and command argument building.
- Add Komari environment constants near the existing Nezha constants in `index.js`.
- Include the Komari binary in the startup download list only when Komari config is complete.
- Add `runProbe()` that starts Komari first when configured, otherwise falls back to the existing Nezha branch.
- Include the Komari binary in delayed cleanup when downloaded.

`README.md` will document the new variables and show a Komari example while keeping existing Nezha documentation.

## Error Handling

Missing `KOMARI_ENDPOINT` or missing both auth options logs a clear skip message and does not block the rest of the application.

If Komari download or startup fails, the error is logged and the rest of the nodejs-argo services continue as before. This matches the current permissive behavior used for Nezha, xray, and cloudflared.

## Verification

Add a Node test file for `lib/komari.js` helper behavior and command construction so the Komari decision logic can be tested without launching external binaries. Run the tests plus `node --check index.js`.
