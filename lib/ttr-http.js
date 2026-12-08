'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const { normalizeBrightness } = require('./state');

const TTR_URL = 'https://app2.govee.com/bff-app/v1/exec-plat/home';
const APP_VERSION = '7.4.10';

function brightnessFromRule(rule = {}) {
  if (rule.cmdVal) {
    try {
      const cmdVal = typeof rule.cmdVal === 'string'
        ? JSON.parse(rule.cmdVal)
        : rule.cmdVal;
      const n = normalizeBrightness(cmdVal?.brightness);
      if (n !== undefined)
        return n;
    } catch (_) {}
  }

  if (rule.iotMsg) {
    try {
      const iot = typeof rule.iotMsg === 'string'
        ? JSON.parse(rule.iotMsg)
        : rule.iotMsg;
      if (iot?.msg?.cmd === 'brightness')
        return normalizeBrightness(
          iot.msg.data?.val ?? iot.msg.data?.value
        );
    } catch (_) {}
  }

  return undefined;
}

function eachUserTtrRule(components, visit) {
  for (const component of components || []) {
    for (const oneClick of component.oneClicks || []) {
      const sceneName = oneClick.name;
      if (!sceneName)
        continue;

      for (const iotRule of oneClick.iotRules || []) {
        const device = iotRule.deviceObj || {};
        if (!device.name)
          continue;

        for (const rule of iotRule.rule || [])
          visit({ sceneName, device, rule });
      }
    }
  }
}

function messageFromRule(rule) {
  if (!rule?.iotMsg)
    return;

  try {
    return JSON.parse(rule.iotMsg)?.msg;
  } catch (_) {
    return;
  }
}

function extractTtrBrightness(components = []) {
  const rows = [];

  eachUserTtrRule(components, ({ sceneName, device, rule }) => {
    const brightness = brightnessFromRule(rule);
    if (brightness === undefined)
      return;

    rows.push({
      deviceName: device.name,
      sceneName,
      brightness
    });
  });

  return rows;
}

function parsedIotEnvelope(rule) {
  if (!rule?.iotMsg)
    return;

  try {
    const parsed = typeof rule.iotMsg === 'string'
      ? JSON.parse(rule.iotMsg)
      : rule.iotMsg;

    if (parsed?.msg?.cmd)
      return parsed;
  } catch (_) {}
}

function extractTtrCommands(components = []) {
  const byKey = new Map();

  eachUserTtrRule(components, ({ sceneName, device, rule }) => {
    const key = `${device.name}\0${sceneName}`;
    const current = byKey.get(key) || {
      deviceName: device.name,
      deviceId: device.device || '',
      sku: device.sku || '',
      sceneName,
      command: '',
      code: [],
      cloudTopic: device.topic || '',
      cloudMessages: []
    };

    if (device.topic)
      current.cloudTopic = device.topic;

    const envelope = parsedIotEnvelope(rule);
    if (envelope)
      current.cloudMessages.push(envelope);

    const command = envelope?.msg?.cmd;
    const code = command === 'ptUrl'
      ? envelope.msg.data?.value
      : command === 'ptReal'
        ? envelope.msg.data?.command
        : null;

    if (
      (command === 'ptUrl' || command === 'ptReal') &&
      Array.isArray(code) &&
      code.length &&
      !(current.command === 'ptReal' && command === 'ptUrl')
    ) {
      current.command = command;
      current.code = code;
    }

    byKey.set(key, current);
  });

  return [...byKey.values()]
    .filter(row =>
      (row.command === 'ptUrl' || row.command === 'ptReal') &&
      Array.isArray(row.code) &&
      row.code.length
    )
    .map(row => {
      const scene = {
        deviceName: row.deviceName,
        deviceId: row.deviceId,
        sku: row.sku,
        sceneName: row.sceneName,
        command: row.command,
        code: row.code
      };

      if (row.cloudTopic && row.cloudMessages.length) {
        scene.cloudTopic = row.cloudTopic;
        scene.cloudMessages = row.cloudMessages;
      }

      return scene;
    });
}

function tokenFromCacheValue(value) {
  const parts = String(value || '').split(':::');
  const account = parts[1] || '';
  const legacy = parts[6] || '';

  if (account && account !== 'undefined')
    return account;

  if (legacy && legacy !== 'undefined')
    return legacy;

  return '';
}

function usableCachePart(part) {
  return !!part && part !== 'undefined';
}

function iotFromCacheValue(value) {
  const parts = String(value || '').split(':::');
  const accountId = parts[3] || '';
  const endpoint = parts[4] || '';
  const password = parts[5] || '';

  if (!usableCachePart(accountId) || !usableCachePart(endpoint) || !usableCachePart(password))
    return null;

  return { accountId, endpoint, password };
}

function eachCachedDeviceRecord(storagePath, visit) {
  const dir = path.join(storagePath, 'bwp91_cache');

  try {
    for (const name of fs.readdirSync(dir)) {
      if (name.startsWith('.'))
        continue;

      try {
        const raw = JSON.parse(
          fs.readFileSync(path.join(dir, name), 'utf8')
        );

        if (raw.key !== 'Govee_All_Devices_temp')
          continue;

        if (visit(raw.value))
          return;
      } catch (_) {}
    }
  } catch (_) {}
}

function readCachedTtrToken(storagePath) {
  let token = '';

  eachCachedDeviceRecord(storagePath, value => {
    token = tokenFromCacheValue(value);
    return !!token;
  });

  return token;
}

function readCachedIot(storagePath) {
  let iot = null;

  eachCachedDeviceRecord(storagePath, value => {
    iot = iotFromCacheValue(value);
    return !!iot;
  });

  return iot;
}

function goveeClientId(username, uuidGenerate) {
  if (!username || typeof uuidGenerate !== 'function')
    return 'hb';

  let suffix = String(uuidGenerate(username)).replace(/-/g, '');
  suffix = suffix.substring(0, Math.max(0, suffix.length - 2));
  return `hb${suffix}`;
}

function goveeUsernameFromConfig(config = {}) {
  for (const platform of config.platforms || []) {
    if (platform?.platform === 'Govee' && platform.username)
      return String(platform.username);
  }

  return '';
}

function httpsGetJson(url, headers) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: 'GET', headers }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        if (res.statusCode >= 400) {
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }

        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (e) {
          reject(e);
        }
      });
    });

    req.on('error', reject);
    req.setTimeout(10000, () => {
      req.destroy(new Error('timeout'));
    });
    req.end();
  });
}

async function fetchTtrComponents({ token, clientId }) {
  if (!token)
    throw new Error('No TTR token');

  const json = await httpsGetJson(TTR_URL, {
    Authorization: `Bearer ${token}`,
    appVersion: APP_VERSION,
    clientId: clientId || 'hb',
    clientType: 1,
    iotVersion: 0,
    timestamp: String(Date.now()),
    'User-Agent': `GoveeHome/${APP_VERSION} (com.ihoment.GoVeeSensor; build:8; iOS 26.5.0) Alamofire/5.11.0`
  });

  const components = json?.data?.data?.components || json?.data?.components;
  if (!Array.isArray(components))
    throw new Error('not a valid TTR response');

  return components;
}

module.exports = {
  brightnessFromRule,
  extractTtrBrightness,
  extractTtrCommands,
  fetchTtrComponents,
  goveeClientId,
  goveeUsernameFromConfig,
  iotFromCacheValue,
  readCachedIot,
  readCachedTtrToken,
  tokenFromCacheValue
};
