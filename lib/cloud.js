'use strict';

const fs = require('fs');
const path = require('path');
const forge = require('node-forge');
const mqtt = require('mqtt');
const { readCachedIot } = require('./ttr-http');

const COMMAND_GAP_MS = 150;

function cloudClientId(accountId, clientId) {
  // Stock Govee stays connected as AP/<account>/<client>. A second connection
  // with that same id would disconnect it, so scene publishes use their own id.
  return `AP/${accountId}/${clientId || 'hb'}-scenes`.slice(0, 128);
}

function pfxPathFor(storagePath, persistPath) {
  const dir = persistPath || path.join(storagePath, 'persist');
  return path.join(dir, 'govee.pfx');
}

function certAndKeyFromPfx(pfx, password) {
  const der = forge.util.createBuffer(pfx.toString('binary'));
  const p12 = forge.pkcs12.pkcs12FromAsn1(
    forge.asn1.fromDer(der),
    password
  );
  const certBags = p12.getBags({
    bagType: forge.pki.oids.certBag
  })[forge.pki.oids.certBag];
  const keyBags = p12.getBags({
    bagType: forge.pki.oids.pkcs8ShroudedKeyBag
  })[forge.pki.oids.pkcs8ShroudedKeyBag] ||
    p12.getBags({
      bagType: forge.pki.oids.keyBag
    })[forge.pki.oids.keyBag];

  if (!certBags?.length || !keyBags?.length)
    throw new Error('Govee cloud certificate could not be read');

  const cert = forge.pki.certificateToPem(certBags[0].cert);
  const key = forge.pki.privateKeyInfoToPem(
    forge.pki.wrapRsaPrivateKey(
      forge.pki.privateKeyToAsn1(keyBags[0].key)
    )
  );

  return {
    cert: cert.replace(/\r\n/g, '\n').trim(),
    key: key.replace(/\r\n/g, '\n').trim()
  };
}

function connectMqtt(options) {
  const client = mqtt.connect(options);

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.end(true);
      reject(new Error('Govee cloud timed out'));
    }, options.connectTimeout || 10000);

    client.once('connect', () => {
      clearTimeout(timer);
      resolve(client);
    });

    client.once('error', error => {
      clearTimeout(timer);
      client.end(true);
      reject(error);
    });
  });
}

function publishOne(client, topic, message) {
  return new Promise((resolve, reject) => {
    client.publish(topic, message, { qos: 0 }, error => {
      if (error)
        reject(error);
      else
        resolve();
    });
  });
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function sendCloudScenes({
  storagePath,
  persistPath,
  clientId,
  scenes = []
} = {}) {
  const publishes = [];

  for (const scene of scenes) {
    if (!scene?.cloudTopic || !Array.isArray(scene.cloudMessages))
      continue;

    for (const message of scene.cloudMessages)
      publishes.push({
        topic: scene.cloudTopic,
        message: JSON.stringify(message)
      });
  }

  if (!publishes.length)
    throw new Error('No Govee cloud commands');

  const iot = readCachedIot(storagePath);
  if (!iot)
    throw new Error('No Govee cloud login');

  const pfxPath = pfxPathFor(storagePath, persistPath);
  let material;

  try {
    material = certAndKeyFromPfx(
      fs.readFileSync(pfxPath),
      iot.password
    );
  } catch (error) {
    if (error.code === 'ENOENT')
      throw new Error('No Govee cloud certificate');

    throw new Error('Govee cloud certificate could not be read');
  }

  const client = await connectMqtt({
    host: iot.endpoint,
    port: 8883,
    protocol: 'mqtts',
    clientId: cloudClientId(iot.accountId, clientId),
    cert: material.cert,
    key: material.key,
    rejectUnauthorized: true,
    reconnectPeriod: 0,
    connectTimeout: 10000
  });

  try {
    for (let i = 0; i < publishes.length; i += 1) {
      if (i)
        await wait(COMMAND_GAP_MS);

      await publishOne(
        client,
        publishes[i].topic,
        publishes[i].message
      );
    }
  } finally {
    client.end(true);
  }
}

module.exports = {
  cloudClientId,
  sendCloudScenes
};
