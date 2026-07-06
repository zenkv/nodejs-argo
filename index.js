#!/usr/bin/env node

const http = require("http");
const axios = require("axios");
const os = require('os');
const fs = require("fs");
const path = require("path");
const { promisify } = require('util');
const exec = promisify(require('child_process').exec);
const {
  hasKomariConfig,
  getKomariArchitecture,
  getKomariDownloadUrl,
  buildKomariArgs,
} = require('./lib/komari');
const {
  createInitialStore,
  normalizeStore,
  applyManagedVlessUsers,
  addUser,
  disableUser,
  enableUser,
  deleteUser,
  getHelpResponse,
  setUserExpiration,
  expireDueUsers,
  getUser,
} = require('./lib/vless-manager');
const UPLOAD_URL = process.env.UPLOAD_URL || '';      // 节点或订阅自动上传地址,需填写部署Merge-sub项目后的首页地址,例如：https://merge.xxx.com
const PROJECT_URL = process.env.PROJECT_URL || '';    // 需要上传订阅或保活时需填写项目分配的url,例如：https://google.com
const AUTO_ACCESS = process.env.AUTO_ACCESS || false; // false关闭自动保活，true开启,需同时填写PROJECT_URL变量
const FILE_PATH = process.env.FILE_PATH || '.tmp';   // 运行目录,sub节点文件保存目录
const SUB_PATH = process.env.SUB_PATH || 'sub';       // 订阅路径
const PORT = process.env.SERVER_PORT || process.env.PORT || 3000;        // http服务订阅端口
const UUID = process.env.UUID || '9afd1229-b893-40c1-84dd-51e7ce204913'; // 使用哪吒v1,在不同的平台运行需修改UUID,否则会覆盖
const NEZHA_SERVER = process.env.NEZHA_SERVER || '';        // 哪吒v1填写形式: nz.abc.com:8008  哪吒v0填写形式：nz.abc.com
const NEZHA_PORT = process.env.NEZHA_PORT || '';            // 使用哪吒v1请留空，哪吒v0需填写
const NEZHA_KEY = process.env.NEZHA_KEY || '';              // 哪吒v1的NZ_CLIENT_SECRET或哪吒v0的agent密钥
const KOMARI_ENDPOINT = process.env.KOMARI_ENDPOINT || '';
const KOMARI_TOKEN = process.env.KOMARI_TOKEN || '';
const KOMARI_AUTO_DISCOVERY = process.env.KOMARI_AUTO_DISCOVERY || '';
const KOMARI_INTERVAL = process.env.KOMARI_INTERVAL || '1.0';
const KOMARI_DISABLE_WEB_SSH = process.env.KOMARI_DISABLE_WEB_SSH || 'true';
const KOMARI_EXTRA_ARGS = process.env.KOMARI_EXTRA_ARGS || '';
const KOMARI_AGENT_VERSION = process.env.KOMARI_AGENT_VERSION || 'latest';
const ARGO_DOMAIN = process.env.ARGO_DOMAIN || '';          // 固定隧道域名,留空即启用临时隧道
const ARGO_AUTH = process.env.ARGO_AUTH || '';              // 固定隧道密钥json或token,留空即启用临时隧道,json获取地址：https://json.zone.id
const ARGO_PORT = process.env.ARGO_PORT || 8001;            // 固定隧道端口,使用token需在cloudflare后台设置和这里一致
const CFIP = process.env.CFIP || 'saas.sin.fan';            // 节点优选域名或优选ip  
const CFPORT = process.env.CFPORT || 443;                   // 节点优选域名或优选ip对应的端口
const NAME = process.env.NAME || '';                        // 节点名称
const VLESS_API_TOKEN = process.env.VLESS_API_TOKEN || '';
const VLESS_API_PATH = process.env.VLESS_API_PATH || '/api/vless';
const VLESS_USERS_FILE = process.env.VLESS_USERS_FILE || path.join(FILE_PATH, 'vless-users.json');

// 创建运行文件夹
if (!fs.existsSync(FILE_PATH)) {
  fs.mkdirSync(FILE_PATH);
  console.log(`${FILE_PATH} is created`);
} else {
  console.log(`${FILE_PATH} already exists`);
}

// 生成随机6位字符
function generateRandomName() {
  const characters = 'abcdefghijklmnopqrstuvwxyz';
  let result = '';
  for (let i = 0; i < 6; i++) {
    result += characters.charAt(Math.floor(Math.random() * characters.length));
  }
  return result;
}

// 全局常量
let subContent = null;
const npmName = generateRandomName();
const webName = generateRandomName();
const botName = generateRandomName();
const phpName = generateRandomName();
const komariName = generateRandomName();
let npmPath = path.join(FILE_PATH, npmName);
let phpPath = path.join(FILE_PATH, phpName);
let komariPath = path.join(FILE_PATH, komariName);
let webPath = path.join(FILE_PATH, webName);
let botPath = path.join(FILE_PATH, botName);
let subPath = path.join(FILE_PATH, 'sub.txt');
let listPath = path.join(FILE_PATH, 'list.txt');
let bootLogPath = path.join(FILE_PATH, 'boot.log');
let configPath = path.join(FILE_PATH, 'config.json');
let currentArgoDomain = ARGO_DOMAIN;

function isVlessApiEnabled() {
  return Boolean(VLESS_API_TOKEN);
}

function loadVlessStore() {
  if (!isVlessApiEnabled()) {
    return createInitialStore();
  }
  try {
    if (!fs.existsSync(VLESS_USERS_FILE)) {
      return createInitialStore();
    }
    return normalizeStore(JSON.parse(fs.readFileSync(VLESS_USERS_FILE, 'utf8')));
  } catch (error) {
    console.error(`VLESS users store read error: ${error.message}`);
    return createInitialStore();
  }
}

function saveVlessStore(store) {
  if (!isVlessApiEnabled()) return;
  const dir = path.dirname(VLESS_USERS_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(VLESS_USERS_FILE, JSON.stringify(normalizeStore(store), null, 2));
}

function formatExpireAt(expireAt) {
  if (!expireAt) return 'No expiration set';
  return new Date(expireAt * 1000).toISOString().replace('T', ' ').slice(0, 19);
}

function buildManagedVlessLink(user) {
  if (user.disabled || !currentArgoDomain) return '';
  const tag = encodeURIComponent(user.name);
  return `vless://${user.uuid}@${CFIP}:${CFPORT}?encryption=none&security=tls&sni=${currentArgoDomain}&fp=firefox&type=ws&host=${currentArgoDomain}&path=%2Fvless-argo%3Fed%3D2560#${tag}`;
}

function formatManagedVlessUser(user) {
  return {
    name: user.name,
    status: user.disabled ? 'Disabled' : 'Active',
    real_uuid: user.uuid,
    expire_at: formatExpireAt(user.expireAt),
    vless_link: buildManagedVlessLink(user),
  };
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data, null, 2));
}

async function stopXrayProcess() {
  try {
    if (process.platform === 'win32') {
      await exec(`taskkill /f /im ${webName}.exe > nul 2>&1`);
    } else {
      await exec(`pkill -f "[${webName.charAt(0)}]${webName.substring(1)}" > /dev/null 2>&1`);
    }
  } catch (error) {
    // Process may not be running yet.
  }
}

async function runXrayProcess() {
  const command = `nohup ${webPath} -c ${configPath} >/dev/null 2>&1 &`;
  await exec(command);
  console.log(`${webName} is running`);
}

async function restartXrayProcess() {
  await stopXrayProcess();
  await new Promise((resolve) => setTimeout(resolve, 500));
  await runXrayProcess();
}

async function applyVlessStoreUpdate(store, options = {}) {
  const expired = expireDueUsers(store);
  saveVlessStore(store);
  await generateConfig(store);
  if (options.restart !== false && fs.existsSync(webPath)) {
    await restartXrayProcess();
  }
  return expired;
}

async function checkExpiredVlessUsers() {
  if (!isVlessApiEnabled()) return;
  const store = loadVlessStore();
  const expired = expireDueUsers(store);
  if (expired.length > 0) {
    await applyVlessStoreUpdate(store);
  }
}

async function handleVlessApiRequest(requestUrl, res) {
  const token = requestUrl.searchParams.get('token') || '';
  if (token !== VLESS_API_TOKEN) {
    return sendJson(res, 403, { status: 'error', message: 'Invalid token' });
  }

  const action = requestUrl.searchParams.get('action') || '';
  const username = requestUrl.searchParams.get('user') || '';
  const store = loadVlessStore();
  const expired = expireDueUsers(store);
  if (expired.length > 0) {
    await applyVlessStoreUpdate(store);
  }

  if (!['status', 'add', 'delete', 'disable', 'enable', 'set_expire'].includes(action)) {
    return sendJson(res, 400, getHelpResponse());
  }
  if (['delete', 'disable', 'enable', 'set_expire'].includes(action) && !username) {
    return sendJson(res, 400, { status: 'error', message: 'User not specified' });
  }

  try {
    if (action === 'status') {
      if (username) {
        const user = getUser(store, username);
        if (!user) return sendJson(res, 404, { status: 'error', message: `User '${username}' not found` });
        return sendJson(res, 200, { status: 'success', user_info: formatManagedVlessUser(user) });
      }
      return sendJson(res, 200, {
        status: 'success',
        users: Object.values(store.users).map(formatManagedVlessUser),
      });
    }

    if (action === 'add') {
      const user = addUser(store, { username });
      await applyVlessStoreUpdate(store);
      return sendJson(res, 200, {
        status: 'success',
        action: 'add',
        name: user.name,
        uuid: user.uuid,
        vless_link: buildManagedVlessLink(user),
      });
    }

    if (action === 'delete') {
      deleteUser(store, username);
      await applyVlessStoreUpdate(store);
      return sendJson(res, 200, { status: 'success', action: 'delete', user: username });
    }

    if (action === 'disable') {
      disableUser(store, username);
      await applyVlessStoreUpdate(store);
      return sendJson(res, 200, { status: 'success', action: 'disabled', user: username });
    }

    if (action === 'enable') {
      const user = enableUser(store, username);
      await applyVlessStoreUpdate(store);
      return sendJson(res, 200, {
        status: 'success',
        action: 'enabled',
        user: username,
        vless_link: buildManagedVlessLink(user),
      });
    }

    const result = setUserExpiration(store, username, requestUrl.searchParams.get('days') || '30');
    await applyVlessStoreUpdate(store);
    return sendJson(res, 200, {
      status: 'success',
      action: result.action,
      user: username,
      will_expire_at: result.willExpireAt ? formatExpireAt(result.willExpireAt) : undefined,
    });
  } catch (error) {
    const statusCode = /not found/i.test(error.message) ? 404 : 400;
    return sendJson(res, statusCode, { status: 'error', message: error.message });
  }
}

function getKomariConfig() {
  return {
    KOMARI_ENDPOINT,
    KOMARI_TOKEN,
    KOMARI_AUTO_DISCOVERY,
  };
}

function isKomariEnabled() {
  return hasKomariConfig(getKomariConfig());
}

function hasPartialKomariConfig() {
  return Boolean(KOMARI_ENDPOINT || KOMARI_TOKEN || KOMARI_AUTO_DISCOVERY);
}

function getKomariRuntimeOptions() {
  return {
    endpoint: KOMARI_ENDPOINT,
    token: KOMARI_TOKEN,
    autoDiscovery: KOMARI_AUTO_DISCOVERY,
    interval: KOMARI_INTERVAL,
    disableWebSsh: KOMARI_DISABLE_WEB_SSH,
    extraArgs: KOMARI_EXTRA_ARGS,
  };
}

// 如果订阅器上存在历史运行节点则先删除
function deleteNodes() {
  try {
    if (!UPLOAD_URL) return;
    if (!fs.existsSync(subPath)) return;

    let fileContent;
    try {
      fileContent = fs.readFileSync(subPath, 'utf-8');
    } catch {
      return null;
    }

    const decoded = Buffer.from(fileContent, 'base64').toString('utf-8');
    const nodes = decoded.split('\n').filter(line =>
      /(vless|vmess|trojan|hysteria2|tuic):\/\//.test(line)
    );

    if (nodes.length === 0) return;

    axios.post(`${UPLOAD_URL}/api/delete-nodes`,
      JSON.stringify({ nodes }),
      { headers: { 'Content-Type': 'application/json' } }
    ).catch((error) => {
      return null;
    });
    return null;
  } catch (err) {
    return null;
  }
}

// 清理历史文件
function cleanupOldFiles() {
  try {
    const files = fs.readdirSync(FILE_PATH);
    files.forEach(file => {
      const filePath = path.join(FILE_PATH, file);
      try {
        const stat = fs.statSync(filePath);
        if (stat.isFile()) {
          if (isVlessApiEnabled() && path.resolve(filePath) === path.resolve(VLESS_USERS_FILE)) return;
          fs.unlinkSync(filePath);
        }
      } catch (err) {
        // 忽略所有错误，不记录日志
      }
    });
  } catch (err) {
    // 忽略所有错误，不记录日志
  }
}

// 生成xr-ay配置文件
async function generateConfig(storeOverride = null) {
  const config = {
    log: { access: '/dev/null', error: '/dev/null', loglevel: 'none' },
    inbounds: [
      { port: ARGO_PORT, protocol: 'vless', settings: { clients: [{ id: UUID, flow: 'xtls-rprx-vision' }], decryption: 'none', fallbacks: [{ dest: 3001 }, { path: "/vless-argo", dest: 3002 }, { path: "/vmess-argo", dest: 3003 }, { path: "/trojan-argo", dest: 3004 }] }, streamSettings: { network: 'tcp' } },
      { port: 3001, listen: "127.0.0.1", protocol: "vless", settings: { clients: [{ id: UUID }], decryption: "none" }, streamSettings: { network: "tcp", security: "none" } },
      { port: 3002, listen: "127.0.0.1", protocol: "vless", settings: { clients: [{ id: UUID, level: 0 }], decryption: "none" }, streamSettings: { network: "ws", security: "none", wsSettings: { path: "/vless-argo" } }, sniffing: { enabled: true, destOverride: ["http", "tls", "quic"], metadataOnly: false } },
      { port: 3003, listen: "127.0.0.1", protocol: "vmess", settings: { clients: [{ id: UUID, alterId: 0 }] }, streamSettings: { network: "ws", wsSettings: { path: "/vmess-argo" } }, sniffing: { enabled: true, destOverride: ["http", "tls", "quic"], metadataOnly: false } },
      { port: 3004, listen: "127.0.0.1", protocol: "trojan", settings: { clients: [{ password: UUID }] }, streamSettings: { network: "ws", security: "none", wsSettings: { path: "/trojan-argo" } }, sniffing: { enabled: true, destOverride: ["http", "tls", "quic"], metadataOnly: false } },
    ],
    dns: { servers: ["https+local://8.8.8.8/dns-query"] },
    outbounds: [{ protocol: "freedom", tag: "direct" }, { protocol: "blackhole", tag: "block" }]
  };
  if (isVlessApiEnabled()) {
    const store = storeOverride || loadVlessStore();
    const expired = expireDueUsers(store);
    if (expired.length > 0 || !fs.existsSync(VLESS_USERS_FILE)) {
      saveVlessStore(store);
    }
    applyManagedVlessUsers(config, store);
  }
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
}

// 判断系统架构
function getSystemArchitecture() {
  const arch = os.arch();
  if (arch === 'arm' || arch === 'arm64' || arch === 'aarch64') {
    return 'arm';
  } else {
    return 'amd';
  }
}

// 下载对应系统架构的依赖文件
function downloadFile(fileName, fileUrl, callback) {
  const filePath = fileName;

  if (!fs.existsSync(FILE_PATH)) {
    fs.mkdirSync(FILE_PATH, { recursive: true });
  }

  const writer = fs.createWriteStream(filePath);

  axios({
    method: 'get',
    url: fileUrl,
    responseType: 'stream',
  })
    .then(response => {
      response.data.pipe(writer);

      writer.on('finish', () => {
        writer.close();
        console.log(`Download ${path.basename(filePath)} successfully`);
        callback(null, filePath);
      });

      writer.on('error', err => {
        fs.unlink(filePath, () => { });
        const errorMessage = `Download ${path.basename(filePath)} failed: ${err.message}`;
        console.error(errorMessage);
        callback(errorMessage);
      });
    })
    .catch(err => {
      const errorMessage = `Download ${path.basename(filePath)} failed: ${err.message}`;
      console.error(errorMessage);
      callback(errorMessage);
    });
}

// 下载并运行依赖文件
async function downloadFilesAndRun() {
  const architecture = getSystemArchitecture();
  const filesToDownload = getFilesForArchitecture(architecture);

  if (filesToDownload.length === 0) {
    console.log(`Can't find a file for the current architecture`);
    return;
  }

  const downloadPromises = filesToDownload.map(fileInfo => {
    return new Promise((resolve, reject) => {
      downloadFile(fileInfo.fileName, fileInfo.fileUrl, (err, filePath) => {
        if (err) {
          reject(err);
        } else {
          resolve(filePath);
        }
      });
    });
  });

  try {
    await Promise.all(downloadPromises);
  } catch (err) {
    console.error('Error downloading files:', err);
    return;
  }

  function authorizeFiles(filePaths) {
    const newPermissions = 0o775;
    filePaths.forEach(absoluteFilePath => {
      if (fs.existsSync(absoluteFilePath)) {
        fs.chmod(absoluteFilePath, newPermissions, (err) => {
          if (err) {
            console.error(`Empowerment failed for ${absoluteFilePath}: ${err}`);
          } else {
            console.log(`Empowerment success for ${absoluteFilePath}: ${newPermissions.toString(8)}`);
          }
        });
      }
    });
  }
  const filesToAuthorize = [webPath, botPath];
  if (isKomariEnabled()) {
    filesToAuthorize.unshift(komariPath);
  } else if (NEZHA_SERVER && NEZHA_KEY) {
    filesToAuthorize.unshift(NEZHA_PORT ? npmPath : phpPath);
  }
  authorizeFiles(filesToAuthorize);

  // Run Komari first when configured; otherwise keep the original Nezha fallback.
  if (isKomariEnabled()) {
    const args = buildKomariArgs(getKomariRuntimeOptions());
    const command = `nohup ${komariPath} ${args} >/dev/null 2>&1 &`;
    try {
      await exec(command);
      console.log(`${komariName} is running`);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    } catch (error) {
      console.error(`komari running error: ${error}`);
    }
  } else {
    if (hasPartialKomariConfig()) {
      console.log('KOMARI variable is incomplete,skip running komari');
    }
    if (NEZHA_SERVER && NEZHA_KEY) {
      if (!NEZHA_PORT) {
        const port = NEZHA_SERVER.includes(':') ? NEZHA_SERVER.split(':').pop() : '';
        const tlsPorts = new Set(['443', '8443', '2096', '2087', '2083', '2053']);
        const nezhatls = tlsPorts.has(port) ? 'true' : 'false';
        const configYaml = `
client_secret: ${NEZHA_KEY}
debug: false
disable_auto_update: true
disable_command_execute: false
disable_force_update: true
disable_nat: false
disable_send_query: false
gpu: false
insecure_tls: true
ip_report_period: 1800
report_delay: 4
server: ${NEZHA_SERVER}
skip_connection_count: true
skip_procs_count: true
temperature: false
tls: ${nezhatls}
use_gitee_to_upgrade: false
use_ipv6_country_code: false
uuid: ${UUID}`;

        fs.writeFileSync(path.join(FILE_PATH, 'config.yaml'), configYaml);

        const command = `nohup ${phpPath} -c "${FILE_PATH}/config.yaml" >/dev/null 2>&1 &`;
        try {
          await exec(command);
          console.log(`${phpName} is running`);
          await new Promise((resolve) => setTimeout(resolve, 1000));
        } catch (error) {
          console.error(`php running error: ${error}`);
        }
      } else {
        let NEZHA_TLS = '';
        const tlsPorts = ['443', '8443', '2096', '2087', '2083', '2053'];
        if (tlsPorts.includes(NEZHA_PORT)) {
          NEZHA_TLS = '--tls';
        }
        const command = `nohup ${npmPath} -s ${NEZHA_SERVER}:${NEZHA_PORT} -p ${NEZHA_KEY} ${NEZHA_TLS} --disable-auto-update --report-delay 4 --skip-conn --skip-procs >/dev/null 2>&1 &`;
        try {
          await exec(command);
          console.log(`${npmName} is running`);
          await new Promise((resolve) => setTimeout(resolve, 1000));
        } catch (error) {
          console.error(`npm running error: ${error}`);
        }
      }
    } else {
      console.log('NEZHA variable is empty,skip running');
    }
  }

  // Run xray
  try {
    await runXrayProcess();
    await new Promise((resolve) => setTimeout(resolve, 1000));
  } catch (error) {
    console.error(`web running error: ${error}`);
  }

  // 运行cloud-fared
  if (fs.existsSync(botPath)) {
    let args;

    if (ARGO_AUTH.match(/^[A-Z0-9a-z=]{120,250}$/)) {
      args = `tunnel --edge-ip-version auto --no-autoupdate --protocol http2 run --token ${ARGO_AUTH}`;
    } else if (ARGO_AUTH.match(/TunnelSecret/)) {
      args = `tunnel --edge-ip-version auto --config ${FILE_PATH}/tunnel.yml run`;
    } else {
      args = `tunnel --edge-ip-version auto --no-autoupdate --protocol http2 --logfile ${FILE_PATH}/boot.log --loglevel info --url http://localhost:${ARGO_PORT}`;
    }

    try {
      await exec(`nohup ${botPath} ${args} >/dev/null 2>&1 &`);
      console.log(`${botName} is running`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    } catch (error) {
      console.error(`Error executing command: ${error}`);
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 5000));
}

// 根据系统架构返回对应的url
function getFilesForArchitecture(architecture) {
  let baseFiles;
  if (architecture === 'arm') {
    baseFiles = [
      { fileName: webPath, fileUrl: "https://arm64.ssss.nyc.mn/web" },
      { fileName: botPath, fileUrl: "https://arm64.ssss.nyc.mn/bot" }
    ];
  } else {
    baseFiles = [
      { fileName: webPath, fileUrl: "https://amd64.ssss.nyc.mn/web" },
      { fileName: botPath, fileUrl: "https://amd64.ssss.nyc.mn/bot" }
    ];
  }

  if (isKomariEnabled()) {
    const komariUrl = getKomariDownloadUrl(getKomariArchitecture(), KOMARI_AGENT_VERSION);
    baseFiles.unshift({
      fileName: komariPath,
      fileUrl: komariUrl
    });
  } else if (NEZHA_SERVER && NEZHA_KEY) {
    if (NEZHA_PORT) {
      const npmUrl = architecture === 'arm'
        ? "https://arm64.ssss.nyc.mn/agent"
        : "https://amd64.ssss.nyc.mn/agent";
      baseFiles.unshift({
        fileName: npmPath,
        fileUrl: npmUrl
      });
    } else {
      const phpUrl = architecture === 'arm'
        ? "https://arm64.ssss.nyc.mn/v1"
        : "https://amd64.ssss.nyc.mn/v1";
      baseFiles.unshift({
        fileName: phpPath,
        fileUrl: phpUrl
      });
    }
  }

  return baseFiles;
}

// 获取固定隧道json
function argoType() {
  if (!ARGO_AUTH || !ARGO_DOMAIN) {
    console.log("ARGO_DOMAIN or ARGO_AUTH is empty, use quick tunnels");
    return;
  }

  if (ARGO_AUTH.includes('TunnelSecret')) {
    fs.writeFileSync(path.join(FILE_PATH, 'tunnel.json'), ARGO_AUTH);
    const tunnelYaml = `
  tunnel: ${ARGO_AUTH.split('"')[11]}
  credentials-file: ${path.join(FILE_PATH, 'tunnel.json')}
  protocol: http2
  
  ingress:
    - hostname: ${ARGO_DOMAIN}
      service: http://localhost:${ARGO_PORT}
      originRequest:
        noTLSVerify: true
    - service: http_status:404
  `;
    fs.writeFileSync(path.join(FILE_PATH, 'tunnel.yml'), tunnelYaml);
  } else {
    console.log(`Using token connect to tunnel, please set ${ARGO_PORT} in clouudflare`);
  }
}

// 获取临时隧道domain
async function extractDomains() {
  let argoDomain;

  if (ARGO_AUTH && ARGO_DOMAIN) {
    argoDomain = ARGO_DOMAIN;
    console.log('ARGO_DOMAIN:', argoDomain);
    await generateLinks(argoDomain);
  } else {
    try {
      const fileContent = fs.readFileSync(path.join(FILE_PATH, 'boot.log'), 'utf-8');
      const lines = fileContent.split('\n');
      const argoDomains = [];
      lines.forEach((line) => {
        const domainMatch = line.match(/https?:\/\/([^ ]*trycloudflare\.com)\/?/);
        if (domainMatch) {
          const domain = domainMatch[1];
          argoDomains.push(domain);
        }
      });

      if (argoDomains.length > 0) {
        argoDomain = argoDomains[0];
        console.log('ArgoDomain:', argoDomain);
        await generateLinks(argoDomain);
      } else {
        console.log('ArgoDomain not found, re-running bot to obtain ArgoDomain');
        fs.unlinkSync(path.join(FILE_PATH, 'boot.log'));
        async function killBotProcess() {
          try {
            if (process.platform === 'win32') {
              await exec(`taskkill /f /im ${botName}.exe > nul 2>&1`);
            } else {
              await exec(`pkill -f "[${botName.charAt(0)}]${botName.substring(1)}" > /dev/null 2>&1`);
            }
          } catch (error) {
            // 忽略输出
          }
        }
        killBotProcess();
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const args = `tunnel --edge-ip-version auto --no-autoupdate --protocol http2 --logfile ${FILE_PATH}/boot.log --loglevel info --url http://localhost:${ARGO_PORT}`;
        try {
          await exec(`nohup ${botPath} ${args} >/dev/null 2>&1 &`);
          console.log(`${botName} is running`);
          await new Promise((resolve) => setTimeout(resolve, 3000));
          await extractDomains();
        } catch (error) {
          console.error(`Error executing command: ${error}`);
        }
      }
    } catch (error) {
      console.error('Error reading boot.log:', error);
    }
  }
}

// 获取isp信息
async function getMetaInfo() {
  try {
    const response1 = await axios.get('https://api.ip.sb/geoip', { headers: { 'User-Agent': 'Mozilla/5.0', timeout: 3000 } });
    if (response1.data && response1.data.country_code && response1.data.isp) {
      return `${response1.data.country_code}-${response1.data.isp}`.replace(/\s+/g, '_');
    }
  } catch (error) {
    try {
      const response2 = await axios.get('http://ip-api.com/json', { headers: { 'User-Agent': 'Mozilla/5.0', timeout: 3000 } });
      if (response2.data && response2.data.status === 'success' && response2.data.countryCode && response2.data.org) {
        return `${response2.data.countryCode}-${response2.data.org}`.replace(/\s+/g, '_');
      }
    } catch (error) {
      // console.error('Backup API also failed');
    }
  }
  return 'Unknown';
}

// 生成 list 和 sub 信息
async function generateLinks(argoDomain) {
  currentArgoDomain = argoDomain;
  const ISP = await getMetaInfo();
  const nodeName = NAME ? `${NAME}-${ISP}` : ISP;
  return new Promise((resolve) => {
    setTimeout(() => {
      const VMESS = { v: '2', ps: `${nodeName}`, add: CFIP, port: CFPORT, id: UUID, aid: '0', scy: 'auto', net: 'ws', type: 'none', host: argoDomain, path: '/vmess-argo?ed=2560', tls: 'tls', sni: argoDomain, alpn: '', fp: 'firefox' };
      const subTxt = `
vless://${UUID}@${CFIP}:${CFPORT}?encryption=none&security=tls&sni=${argoDomain}&fp=firefox&type=ws&host=${argoDomain}&path=%2Fvless-argo%3Fed%3D2560#${nodeName}

vmess://${Buffer.from(JSON.stringify(VMESS)).toString('base64')}

trojan://${UUID}@${CFIP}:${CFPORT}?security=tls&sni=${argoDomain}&fp=firefox&type=ws&host=${argoDomain}&path=%2Ftrojan-argo%3Fed%3D2560#${nodeName}
    `;
      console.log(Buffer.from(subTxt).toString('base64'));
      fs.writeFileSync(subPath, Buffer.from(subTxt).toString('base64'));
      console.log(`${FILE_PATH}/sub.txt saved successfully`);
      // 将订阅内容保存到全局变量，供 http 服务器使用
      subContent = Buffer.from(subTxt).toString('base64');
      uploadNodes();
      resolve(subTxt);
    }, 2000);
  });
}

// 自动上传节点或订阅
async function uploadNodes() {
  if (UPLOAD_URL && PROJECT_URL) {
    const subscriptionUrl = `${PROJECT_URL}/${SUB_PATH}`;
    const jsonData = {
      subscription: [subscriptionUrl]
    };
    try {
      const response = await axios.post(`${UPLOAD_URL}/api/add-subscriptions`, jsonData, {
        headers: {
          'Content-Type': 'application/json'
        }
      });

      if (response && response.status === 200) {
        console.log('Subscription uploaded successfully');
        return response;
      } else {
        return null;
      }
    } catch (error) {
      if (error.response) {
        if (error.response.status === 400) {
          // console.error('Subscription already exists');
        }
      }
    }
  } else if (UPLOAD_URL) {
    if (!fs.existsSync(listPath)) return;
    const content = fs.readFileSync(listPath, 'utf-8');
    const nodes = content.split('\n').filter(line => /(vless|vmess|trojan|hysteria2|tuic):\/\//.test(line));

    if (nodes.length === 0) return;

    const jsonData = JSON.stringify({ nodes });

    try {
      const response = await axios.post(`${UPLOAD_URL}/api/add-nodes`, jsonData, {
        headers: { 'Content-Type': 'application/json' }
      });
      if (response && response.status === 200) {
        console.log('Nodes uploaded successfully');
        return response;
      } else {
        return null;
      }
    } catch (error) {
      return null;
    }
  } else {
    // console.log('Skipping upload nodes');
    return;
  }
}

// 90s后删除相关文件
function cleanFiles() {
  setTimeout(() => {
    const filesToDelete = [bootLogPath, botPath];
    if (!isVlessApiEnabled()) {
      filesToDelete.push(configPath, webPath);
    }

    if (isKomariEnabled()) {
      filesToDelete.push(komariPath);
    } else if (NEZHA_PORT) {
      filesToDelete.push(npmPath);
    } else if (NEZHA_SERVER && NEZHA_KEY) {
      filesToDelete.push(phpPath);
    }

    if (process.platform === 'win32') {
      exec(`del /f /q ${filesToDelete.join(' ')} > nul 2>&1`, (error) => {
        console.clear();
        console.log('App is running');
        console.log('Thank you for using this script, enjoy!');
      });
    } else {
      exec(`rm -rf ${filesToDelete.join(' ')} >/dev/null 2>&1`, (error) => {
        console.clear();
        console.log('App is running');
        console.log('Thank you for using this script, enjoy!');
      });
    }
  }, 90000);
}
cleanFiles();
if (isVlessApiEnabled()) {
  const vlessExpireTimer = setInterval(() => {
    checkExpiredVlessUsers().catch((error) => {
      console.error(`VLESS expiration check error: ${error.message}`);
    });
  }, 60000);
  if (vlessExpireTimer.unref) vlessExpireTimer.unref();
}

// 自动访问项目URL
async function AddVisitTask() {
  if (!AUTO_ACCESS || !PROJECT_URL) {
    console.log("Skipping adding automatic access task");
    return;
  }

  try {
    const response = await axios.post('https://oooo.serv00.net/add-url', {
      url: PROJECT_URL
    }, {
      headers: {
        'Content-Type': 'application/json'
      }
    });
    console.log(`automatic access task added successfully`);
    return response;
  } catch (error) {
    console.error(`Add automatic access task faild: ${error.message}`);
    return null;
  }
}

// 主运行逻辑
async function startserver() {
  try {
    argoType();
    deleteNodes();
    cleanupOldFiles();
    await generateConfig();
    await downloadFilesAndRun();
    await extractDomains();
    await AddVisitTask();
  } catch (error) {
    console.error('Error in startserver:', error);
  }
}
startserver().catch(error => {
  console.error('Unhandled error in startserver:', error);
});

// 创建 http 服务器
const server = http.createServer(async (req, res) => {
  const requestUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const urlPath = requestUrl.pathname;

  if (isVlessApiEnabled() && urlPath === VLESS_API_PATH) {
    await handleVlessApiRequest(requestUrl, res);
    return;
  }

  // 订阅路由
  if (urlPath === `/${SUB_PATH}`) {
    if (subContent) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(subContent);
    } else {
      // 订阅内容尚未生成，尝试从文件读取
      try {
        const fileContent = fs.readFileSync(subPath, 'utf-8');
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(fileContent);
      } catch (err) {
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Subscription content not yet available, please try again later.');
      }
    }
    return;
  }

  // 根路由: /
  if (urlPath === '/') {
    try {
      const filePath = path.join(__dirname, 'index.html');
      const data = await fs.promises.readFile(filePath, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(data);
    } catch (err) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end("Hello world!<br><br>You can access /{SUB_PATH}(Default: /sub) to get your nodes!");
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

server.listen(PORT, () => console.log(`http server is running on port:${PORT}!`));
