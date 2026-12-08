'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  extractTtrBrightness,
  extractTtrCommands,
  brightnessFromRule,
  iotFromCacheValue,
  tokenFromCacheValue
} = require('../lib/ttr-http');

describe('extractTtrBrightness', () => {
  it('reads brightness from cmdVal and iotMsg without keeping command codes', () => {
    const rows = extractTtrBrightness([
      {
        oneClicks: [
          {
            name: 'Halloween',
            iotRules: [
              {
                deviceObj: { name: 'House Lights', sku: 'H706A' },
                rule: [
                  { cmdVal: '{"open":1}' },
                  { cmdVal: '{"brightness":25}' },
                  {
                    iotMsg: JSON.stringify({
                      msg: { cmd: 'ptReal', data: { command: ['aaa'] } }
                    })
                  }
                ]
              },
              {
                deviceObj: { name: 'Garage Door LightStrip' },
                rule: [
                  {
                    iotMsg: JSON.stringify({
                      msg: { cmd: 'brightness', data: { val: 13 } }
                    })
                  }
                ]
              }
            ]
          }
        ]
      }
    ]);

    assert.deepEqual(rows, [
      {
        deviceName: 'House Lights',
        sceneName: 'Halloween',
        brightness: 25
      },
      {
        deviceName: 'Garage Door LightStrip',
        sceneName: 'Halloween',
        brightness: 13
      }
    ]);
    assert.equal(JSON.stringify(rows).includes('aaa'), false);
  });

  it('ignores rules that are not brightness', () => {
    assert.equal(brightnessFromRule({ cmdVal: '{"open":1}' }), undefined);
    assert.equal(brightnessFromRule({
      iotMsg: '{"msg":{"cmd":"turn","data":{"val":1}}}'
    }), undefined);
  });
});

describe('extractTtrCommands', () => {
  it('keeps a user ptUrl scene and prefers ptReal when both exist', () => {
    const rows = extractTtrCommands([
      {
        oneClicks: [
          {
            name: 'Xmas',
            iotRules: [
              {
                deviceObj: {
                  name: 'Curtain Lights',
                  device: '19:64:C4:75:C5:E7:5A:3E',
                  sku: 'H70B3'
                },
                rule: [
                  {
                    iotMsg: JSON.stringify({
                      msg: { cmd: 'turn', data: { val: 1 } }
                    })
                  },
                  {
                    iotMsg: JSON.stringify({
                      msg: { cmd: 'ptUrl', data: { value: ['one', 'two'] } }
                    })
                  }
                ]
              },
              {
                deviceObj: { name: 'House Lights', device: '23:D7:E9:D9:3C:8D:29:25' },
                rule: [
                  {
                    iotMsg: JSON.stringify({
                      msg: { cmd: 'ptUrl', data: { value: ['skip'] } }
                    })
                  },
                  {
                    iotMsg: JSON.stringify({
                      msg: { cmd: 'ptReal', data: { command: ['aaa'] } }
                    })
                  }
                ]
              }
            ],
            execRules: [
              {
                devices: [
                  {
                    deviceName: 'Preset Light',
                    sku: 'H618A',
                    rule: {
                      iotMsg: JSON.stringify({
                        msg: { cmd: 'ptUrl', data: { value: ['preset'] } }
                      })
                    }
                  }
                ]
              }
            ]
          }
        ]
      }
    ]);

    assert.deepEqual(rows, [
      {
        deviceName: 'Curtain Lights',
        deviceId: '19:64:C4:75:C5:E7:5A:3E',
        sku: 'H70B3',
        sceneName: 'Xmas',
        command: 'ptUrl',
        code: ['one', 'two']
      },
      {
        deviceName: 'House Lights',
        deviceId: '23:D7:E9:D9:3C:8D:29:25',
        sku: '',
        sceneName: 'Xmas',
        command: 'ptReal',
        code: ['aaa']
      }
    ]);
  });

  it('keeps the cloud topic and the stored commands for a light with no LAN control', () => {
    const turn = { msg: { cmd: 'turn', data: { val: 1 }, accountTopic: 'account' } };
    const scene = {
      msg: { cmd: 'ptReal', data: { command: ['aaa', 'bbb'] }, accountTopic: 'account' }
    };
    const rows = extractTtrCommands([
      {
        oneClicks: [
          {
            name: 'Office White',
            iotRules: [
              {
                deviceObj: {
                  name: 'Office Downlight 03',
                  device: '1A:48:DC:B4:D9:59:47:B4',
                  sku: 'H601F',
                  topic: 'GD/office-3'
                },
                rule: [
                  { iotMsg: JSON.stringify(turn) },
                  { iotMsg: JSON.stringify(scene) }
                ]
              }
            ]
          }
        ]
      }
    ]);

    assert.equal(rows.length, 1);
    assert.equal(rows[0].command, 'ptReal');
    assert.deepEqual(rows[0].code, ['aaa', 'bbb']);
    assert.equal(rows[0].cloudTopic, 'GD/office-3');
    assert.deepEqual(rows[0].cloudMessages, [turn, scene]);
  });
});

describe('tokenFromCacheValue', () => {
  it('uses the account token now that the old tap-to-run slot is empty', () => {
    assert.equal(
      tokenFromCacheValue('topic:::account-token:::user:::id:::endpoint:::pass:::'),
      'account-token'
    );
    assert.equal(
      tokenFromCacheValue('topic::::::::::::::::::legacy-token'),
      'legacy-token'
    );
  });
});

describe('iotFromCacheValue', () => {
  it('reads the cloud endpoint saved next to the account token', () => {
    assert.deepEqual(
      iotFromCacheValue('topic:::account-token:::user:::42:::abc.iot.example:::secret:::'),
      {
        accountId: '42',
        endpoint: 'abc.iot.example',
        password: 'secret'
      }
    );
    assert.equal(iotFromCacheValue('topic:::account-token:::user:::42:::'), null);
  });
});
