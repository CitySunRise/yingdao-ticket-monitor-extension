import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFeishuMessageText,
  buildFeishuPayload,
  sendFeishuNotification,
  sendFeishuTextMessage,
  shouldSendFeishuNotification,
} from '../src/feishu.js';

test('buildFeishuMessageText formats one summary line per new ticket', () => {
  const text = buildFeishuMessageText([
    {
      uuid: 'uuid-1',
      code: 'WO-001',
      title: '打印机异常',
    },
    {
      uuid: 'uuid-2',
      code: 'WO-002',
      title: '网络波动',
    },
  ]);

  assert.equal(
    text,
    [
      '检测到 2 个新工单',
      '1. WO-001｜打印机异常',
      'https://partner.yingdao.com/devpilot/simple/manage/ticketManagement/detail?ticketUuid=uuid-1',
      '',
      '2. WO-002｜网络波动',
      'https://partner.yingdao.com/devpilot/simple/manage/ticketManagement/detail?ticketUuid=uuid-2',
    ].join('\n'),
  );
});

test('shouldSendFeishuNotification requires switch and webhook', () => {
  assert.equal(
    shouldSendFeishuNotification({ feishuEnabled: true, feishuWebhook: 'https://open.feishu.cn/hook' }),
    true,
  );
  assert.equal(
    shouldSendFeishuNotification({ feishuEnabled: false, feishuWebhook: 'https://open.feishu.cn/hook' }),
    false,
  );
  assert.equal(
    shouldSendFeishuNotification({ feishuEnabled: true, feishuWebhook: '   ' }),
    false,
  );
});

test('buildFeishuPayload signs the timestamp string while still including secret in the payload signer input', async () => {
  const signInputs = [];
  const payload = await buildFeishuPayload({
    text: 'request example',
    secret: 'demo-secret',
    timestamp: '1711612345',
    signFactory: async (input) => {
      signInputs.push(input);
      return 'signed-value';
    },
  });

  assert.deepEqual(signInputs, ['1711612345\ndemo-secret']);
  assert.deepEqual(payload, {
    timestamp: '1711612345',
    sign: 'signed-value',
    msg_type: 'text',
    content: {
      text: 'request example',
    },
  });
});

test('sendFeishuNotification posts signed payload to webhook', async () => {
  const calls = [];

  await sendFeishuNotification({
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        status: 200,
        json: async () => ({ code: 0, msg: 'success' }),
      };
    },
    cryptoImpl: {
      subtle: {
        importKey: async (format, keyData) => {
          assert.equal(format, 'raw');
          assert.equal(new TextDecoder().decode(keyData), '1711612345\ndemo-secret');
          return 'imported-key';
        },
        sign: async (algorithm, key, data) => {
          assert.equal(algorithm, 'HMAC');
          assert.equal(key, 'imported-key');
          assert.equal(new TextDecoder().decode(data), '');
          return Uint8Array.from([65, 66, 67]).buffer;
        },
      },
    },
    base64Encode: (value) => `base64:${value}`,
    settings: {
      feishuEnabled: true,
      feishuWebhook: 'https://open.feishu.cn/open-apis/bot/v2/hook/demo',
      feishuSecret: 'demo-secret',
    },
    tickets: [{ uuid: 'uuid-1', code: 'WO-001', title: '打印机异常' }],
    timestamp: '1711612345',
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://open.feishu.cn/open-apis/bot/v2/hook/demo');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
  assert.match(calls[0].options.body, /"timestamp":"1711612345"/);
  assert.match(calls[0].options.body, /"sign":"base64:ABC"/);
  assert.match(calls[0].options.body, /"msg_type":"text"/);
});

test('sendFeishuNotification skips fetch when webhook is disabled', async () => {
  let called = false;

  await sendFeishuNotification({
    fetchImpl: async () => {
      called = true;
      return { ok: true, status: 200, json: async () => ({ code: 0, msg: 'success' }) };
    },
    cryptoImpl: globalThis.crypto,
    base64Encode: (value) => value,
    settings: {
      feishuEnabled: false,
      feishuWebhook: 'https://open.feishu.cn/open-apis/bot/v2/hook/demo',
      feishuSecret: 'demo-secret',
    },
    tickets: [{ uuid: 'uuid-1', code: 'WO-001', title: '打印机异常' }],
    timestamp: '1711612345',
  });

  assert.equal(called, false);
});

test('sendFeishuTextMessage signs with timestamp+newline+secret as the HMAC key and empty payload body', async () => {
  const importKeyCalls = [];
  const signCalls = [];

  await sendFeishuTextMessage({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ code: 0, msg: 'success' }),
    }),
    cryptoImpl: {
      subtle: {
        importKey: async (format, keyData, algorithm, extractable, usages) => {
          importKeyCalls.push({
            format,
            keyData: new TextDecoder().decode(keyData),
            algorithm,
            extractable,
            usages,
          });
          return 'imported-key';
        },
        sign: async (algorithm, key, data) => {
          signCalls.push({
            algorithm,
            key,
            data: new TextDecoder().decode(data),
          });
          return Uint8Array.from([90]).buffer;
        },
      },
    },
    base64Encode: (value) => `base64:${value}`,
    webhook: 'https://open.feishu.cn/open-apis/bot/v2/hook/demo',
    secret: 'demo-secret',
    text: 'test-message',
    timestamp: '1711612345',
  });

  assert.deepEqual(importKeyCalls, [{
    format: 'raw',
    keyData: '1711612345\ndemo-secret',
    algorithm: { name: 'HMAC', hash: 'SHA-256' },
    extractable: false,
    usages: ['sign'],
  }]);
  assert.deepEqual(signCalls, [{
    algorithm: 'HMAC',
    key: 'imported-key',
    data: '',
  }]);
});

test('sendFeishuTextMessage throws the Feishu business error message on non-zero code', async () => {
  await assert.rejects(
    sendFeishuTextMessage({
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ code: 19024, msg: 'sign match fail or timestamp is expired' }),
      }),
      cryptoImpl: {
        subtle: {
          importKey: async () => 'imported-key',
          sign: async () => Uint8Array.from([90]).buffer,
        },
      },
      base64Encode: (value) => `base64:${value}`,
      webhook: 'https://open.feishu.cn/open-apis/bot/v2/hook/demo',
      secret: 'demo-secret',
      text: 'test-message',
      timestamp: '1711612345',
    }),
    {
      message: 'Feishu webhook business error: sign match fail or timestamp is expired',
    },
  );
});
