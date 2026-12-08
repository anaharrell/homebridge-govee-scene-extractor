'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { cloudClientId, sendCloudScenes } = require('../lib/cloud');

describe('cloud send', () => {
  it('uses a client id that does not take the stock Govee connection', () => {
    assert.equal(cloudClientId('42', 'hbabc'), 'AP/42/hbabc-scenes');
  });

  it('stops before connecting when the saved Govee login is missing', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'govee-scene-'));

    await assert.rejects(
      () => sendCloudScenes({
        storagePath: dir,
        scenes: [{
          cloudTopic: 'GD/office-3',
          cloudMessages: [{ msg: { cmd: 'ptReal' } }]
        }]
      }),
      /No Govee cloud login/
    );
  });
});
