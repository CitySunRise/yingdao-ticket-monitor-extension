import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const backgroundSourcePath = new URL('../src/background.js', import.meta.url);
const monitorSourcePath = new URL('../src/monitor.js', import.meta.url);

async function extractHandlerSource(messageType) {
  const source = await readFile(backgroundSourcePath, 'utf8');
  const marker = `if (message?.type === '${messageType}') {`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `${messageType} handler should exist`);

  const returnTrueIndex = source.indexOf('    return true;', start);
  assert.notEqual(returnTrueIndex, -1, `${messageType} handler should return true`);

  return source.slice(start + marker.length, returnTrueIndex);
}

async function buildPopupSendTestFeishuHandler({ settings, sendFeishuImpl }) {
  const handlerBody = await extractHandlerSource('popup:send-test-feishu');
  const logErrors = [];
  const logInfos = [];

  const handlerFactory = new Function(
    'getSettings',
    'sendFeishuTextMessage',
    'buildTestFeishuMessageText',
    'logInfo',
    'logError',
    'fetch',
    'crypto',
    'btoa',
    `return function(message, sendResponse) {${handlerBody}};`,
  );

  const handler = handlerFactory(
    async () => settings,
    sendFeishuImpl,
    ({ monitorEnabled, timestampLabel }) => `monitor:${monitorEnabled};time:${timestampLabel}`,
    (message, extra) => logInfos.push([message, extra]),
    (message, error) => logErrors.push([message, error]),
    async () => ({ ok: true, status: 200, json: async () => ({ code: 0, msg: 'success' }) }),
    globalThis.crypto,
    globalThis.btoa,
  );

  return {
    async sendMessage(message) {
      return await new Promise((resolve) => {
        handler(message, (response) => resolve(response));
      });
    },
    logErrors,
    logInfos,
  };
}

async function buildPopupFetchTokenHandler({ settings, tabs, fetchedToken }) {
  const handlerBody = await extractHandlerSource('popup:fetch-token');
  const savedPatches = [];
  const fetchTokenCalls = [];

  const handlerFactory = new Function(
    'getSettings',
    'saveSettings',
    'getPartnerTab',
    'fetchTokenFromTabId',
    'chrome',
    `return function(message, sendResponse) {${handlerBody}};`,
  );

  const chrome = {
    tabs: {
      async query() {
        return tabs;
      },
    },
  };

  const handler = handlerFactory(
    async () => settings,
    async (patch) => {
      savedPatches.push(patch);
    },
    (items) => items.find((tab) => typeof tab.url === 'string' && tab.url.startsWith('https://partner.yingdao.com/')) || null,
    async (tabId) => {
      fetchTokenCalls.push(tabId);
      return fetchedToken;
    },
    chrome,
  );

  return {
    async sendMessage(message) {
      return await new Promise((resolve) => {
        handler(message, (response) => resolve(response));
      });
    },
    savedPatches,
    fetchTokenCalls,
  };
}

test('monitor source exports the new 60 second default polling interval', async () => {
  const source = await readFile(monitorSourcePath, 'utf8');

  assert.match(source, /export const DEFAULT_POLL_INTERVAL_SEC = 60;/);
});

test('background install initialization merges defaults instead of overwriting storage with STORAGE_DEFAULTS', async () => {
  const source = await readFile(backgroundSourcePath, 'utf8');

  assert.doesNotMatch(source, /saveSettings\(STORAGE_DEFAULTS\)/);
  assert.match(source, /const existingSettings = await chrome\.storage\.local\.get\(null\);/);
  assert.match(source, /const missingDefaults = Object\.fromEntries\(/);
  assert.match(source, /Object\.entries\(STORAGE_DEFAULTS\)\.filter\(/);
  assert.match(source, /!Object\.hasOwn\(existingSettings, key\)/);
});

test('background source includes an automatic partner token refresh handler on tab updates', async () => {
  const source = await readFile(backgroundSourcePath, 'utf8');

  assert.match(source, /chrome\.tabs\.onUpdated\.addListener\(/);
  assert.match(source, /changeInfo\.status !== 'complete'/);
  assert.match(source, /https:\/\/partner\.yingdao\.com\//);
  assert.match(source, /sendTokenAutoRefreshNotification\(/);
  assert.match(source, /Token 已自动更新/);
});

test('background source retries automatic token fetch up to three times and notifies Feishu on repeated failure', async () => {
  const source = await readFile(backgroundSourcePath, 'utf8');

  assert.match(source, /const TOKEN_FETCH_MAX_ATTEMPTS = 3;/);
  assert.match(source, /const TOKEN_FETCH_RETRY_DELAYS_MS = \[0, 1000, 2500\];/);
  assert.match(source, /for \(let attempt = 0; attempt < TOKEN_FETCH_MAX_ATTEMPTS; attempt \+= 1\) \{/);
  assert.match(source, /await notifyTokenFetchFailure\(source\);/);
  assert.match(source, /'Token 自动抓取连续失败 3 次。'/);
});

test('background source only saves and notifies on automatic token refresh when the token changes', async () => {
  const source = await readFile(backgroundSourcePath, 'utf8');

  assert.match(source, /if \(!token\) \{/);
  assert.match(source, /if \(token === settings\.token\) \{/);
  assert.match(source, /await saveSettings\(\{ token \}\);/);
  assert.match(source, /await sendTokenAutoRefreshNotification\(\{ source, token \}\);/);
  assert.doesNotMatch(source, /chrome\.notifications\.create\(`token-updated-\$\{Date\.now\(\)\}`/);
});
test('background source retries token recovery after poll failure using the open partner tab and sends notifications', async () => {
  const source = await readFile(backgroundSourcePath, 'utf8');

  assert.match(source, /async function tryRecoverTokenAfterPollFailure\(\) \{/);
  assert.match(source, /chrome\.tabs\.query\(\{ url: 'https:\/\/partner\.yingdao\.com\/\*' \}\)/);
  assert.match(source, /source: '轮询失败后自动补抓'/);
  assert.match(source, /await sendTokenRecoveryResultNotification\(\{ ok: false, source: '轮询失败后自动补抓' \}\);/);
  assert.match(source, /await sendTokenRecoveryResultNotification\(\{ ok: result, source: '轮询失败后自动补抓' \}\);/);
});

test('background source awaits token recovery before writing polling error state', async () => {
  const source = await readFile(backgroundSourcePath, 'utf8');

  assert.match(source, /await tryRecoverTokenAfterPollFailure\(\);/);
  assert.doesNotMatch(source, /tryRecoverTokenAfterPollFailure\(\)\.catch\(/);
});

test('background source includes monitor schedule defaults and schedule gating before ticket fetch', async () => {
  const source = await readFile(backgroundSourcePath, 'utf8');

  assert.match(source, /monitorScheduleEnabled:\s*false,/);
  assert.match(source, /monitorStartTime:\s*'08:00',/);
  assert.match(source, /monitorEndTime:\s*'19:00',/);
  assert.match(source, /function parseTimeToMinutes\(timeText\) \{/);
  assert.match(source, /function isWithinMonitorSchedule\(settings, now = new Date\(\)\) \{/);
  assert.match(source, /if \(!settings\.monitorScheduleEnabled\) \{/);
  assert.match(source, /if \(startMinutes === endMinutes\) \{/);
  assert.match(source, /if \(startMinutes < endMinutes\) \{/);
  assert.match(source, /return nowMinutes >= startMinutes && nowMinutes < endMinutes;/);
  assert.match(source, /return nowMinutes >= startMinutes \|\| nowMinutes < endMinutes;/);
  assert.match(source, /if \(!isWithinMonitorSchedule\(settings\)\) \{/);
  assert.match(source, /lastPollSummary: '当前不在监控时段，已跳过轮询',/);
  assert.match(source, /lastPollStatus: 'idle',/);
  assert.match(source, /lastPollTime: Date\.now\(\),/);

  const scheduleCheckIndex = source.indexOf('if (!isWithinMonitorSchedule(settings)) {');
  const fetchTicketsIndex = source.indexOf('const tickets = await fetchTickets(fetch, settings.token);');
  assert.notEqual(scheduleCheckIndex, -1);
  assert.notEqual(fetchTicketsIndex, -1);
  assert.ok(scheduleCheckIndex < fetchTicketsIndex);
});

test('popup:send-test-feishu logs start diagnostics before sending', async () => {
  const harness = await buildPopupSendTestFeishuHandler({
    settings: {
      monitorEnabled: true,
      feishuEnabled: true,
      feishuWebhook: 'https://open.feishu.cn/open-apis/bot/v2/hook/demo',
      feishuSecret: 'demo-secret',
    },
    sendFeishuImpl: async () => {},
  });

  await harness.sendMessage({ type: 'popup:send-test-feishu' });

  assert.equal(harness.logInfos.length >= 1, true);
  assert.equal(harness.logInfos[0][0], 'feishu test message sending');
  assert.deepEqual(harness.logInfos[0][1], {
    hasWebhook: true,
    hasSecret: true,
    monitorEnabled: true,
  });
});

test('popup:send-test-feishu returns the explicit Feishu business error message', async () => {
  const harness = await buildPopupSendTestFeishuHandler({
    settings: {
      monitorEnabled: true,
      feishuEnabled: true,
      feishuWebhook: 'https://open.feishu.cn/open-apis/bot/v2/hook/demo',
      feishuSecret: 'demo-secret',
    },
    sendFeishuImpl: async () => {
      throw new Error('Feishu webhook business error: sign match fail or timestamp is expired');
    },
  });

  const response = await harness.sendMessage({ type: 'popup:send-test-feishu' });

  assert.deepEqual(response, {
    ok: false,
    message: 'Feishu webhook business error: sign match fail or timestamp is expired',
  });
});

test('popup:send-test-feishu logs the failure message for diagnostics', async () => {
  const harness = await buildPopupSendTestFeishuHandler({
    settings: {
      monitorEnabled: true,
      feishuEnabled: true,
      feishuWebhook: 'https://open.feishu.cn/open-apis/bot/v2/hook/demo',
      feishuSecret: 'demo-secret',
    },
    sendFeishuImpl: async () => {
      throw new Error('Feishu webhook business error: sign match fail or timestamp is expired');
    },
  });

  await harness.sendMessage({ type: 'popup:send-test-feishu' });

  assert.equal(harness.logErrors.length, 1);
  assert.equal(harness.logErrors[0][0], 'feishu test message failed');
  assert.equal(harness.logErrors[0][1].message, 'Feishu webhook business error: sign match fail or timestamp is expired');
});

test('popup:fetch-token saves the fetched token and returns success feedback', async () => {
  const harness = await buildPopupFetchTokenHandler({
    settings: { token: '' },
    tabs: [{ id: 2, url: 'https://partner.yingdao.com/devpilot/home' }],
    fetchedToken: 'abc-token',
  });

  const response = await harness.sendMessage({ type: 'popup:fetch-token' });

  assert.deepEqual(harness.fetchTokenCalls, [2]);
  assert.deepEqual(harness.savedPatches, [{ token: 'abc-token' }]);
  assert.deepEqual(response, {
    ok: true,
    message: 'Token 获取成功',
  });
});
