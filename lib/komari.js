function text(value) {
  return String(value || '').trim();
}

function quoteArg(value) {
  return `"${String(value).replace(/(["\\$`])/g, '\\$1')}"`;
}

function hasKomariConfig(env = process.env) {
  const endpoint = text(env.KOMARI_ENDPOINT || env.endpoint);
  const token = text(env.KOMARI_TOKEN || env.token);
  const autoDiscovery = text(env.KOMARI_AUTO_DISCOVERY || env.autoDiscovery);

  return Boolean(endpoint && (token || autoDiscovery));
}

function getKomariArchitecture(nodeArch = process.arch) {
  if (nodeArch === 'x64' || nodeArch === 'amd64') return 'amd64';
  if (nodeArch === 'arm64' || nodeArch === 'aarch64') return 'arm64';
  if (nodeArch === 'arm') return 'arm';
  return 'amd64';
}

function getKomariDownloadUrl(architecture, version = 'latest') {
  const release = text(version) || 'latest';
  const fileName = `komari-agent-linux-${architecture}`;

  if (release === 'latest') {
    return `https://github.com/komari-monitor/komari-agent/releases/latest/download/${fileName}`;
  }

  return `https://github.com/komari-monitor/komari-agent/releases/download/${release}/${fileName}`;
}

function buildKomariArgs(options = {}) {
  const endpoint = text(options.endpoint || process.env.KOMARI_ENDPOINT);
  const token = text(options.token || process.env.KOMARI_TOKEN);
  const autoDiscovery = text(options.autoDiscovery || process.env.KOMARI_AUTO_DISCOVERY);
  const interval = text(options.interval || process.env.KOMARI_INTERVAL || '1.0');
  const disableWebSsh = text(
    options.disableWebSsh === undefined
      ? process.env.KOMARI_DISABLE_WEB_SSH || 'true'
      : options.disableWebSsh,
  );
  const extraArgs = text(options.extraArgs || process.env.KOMARI_EXTRA_ARGS);
  const args = [`--endpoint ${quoteArg(endpoint)}`];

  if (token) {
    args.push(`--token ${quoteArg(token)}`);
  } else if (autoDiscovery) {
    args.push(`--auto-discovery ${quoteArg(autoDiscovery)}`);
  }

  if (interval) {
    args.push(`--interval ${interval}`);
  }

  if (disableWebSsh.toLowerCase() !== 'false') {
    args.push('--disable-web-ssh');
  }

  if (extraArgs) {
    args.push(extraArgs);
  }

  return args.join(' ');
}

module.exports = {
  hasKomariConfig,
  getKomariArchitecture,
  getKomariDownloadUrl,
  buildKomariArgs,
};