import {
  DEFAULT_POLL_INTERVAL_SEC,
  buildDetailUrl,
  buildNotification,
  detectNewTickets,
  fetchTickets,
  formatLogMessage,
} from './monitor.js';
import { sendFeishuNotification, sendFeishuTextMessage } from './feishu.js';
import {
  buildLastPollSummary,
  buildPopupSnapshot,
  buildTestFeishuMessageText,
  getPrimaryTicketUrl,
} from './popup-state.js';
import { extractFetchedToken, getPartnerTab } from './token-fetch.js';

const STORAGE_DEFAULTS = {
  baselineInitialized: false,
  monitorEnabled: true,
  pollIntervalSec: DEFAULT_POLL_INTERVAL_SEC,
  monitorScheduleEnabled: false,
  monitorStartTime: '08:00',
  monitorEndTime: '19:00',
  seenTicketUuids: [],
  token: '',
  feishuEnabled: false,
  feishuWebhook: '',
  feishuSecret: '',
  recentTickets: [],
  lastPollSummary: '最近轮询：暂无数据',
  lastPollStatus: 'idle',
  lastPollTime: 0,
};

const notificationTicketMap = new Map();
const TOKEN_FETCH_MAX_ATTEMPTS = 3;
const TOKEN_FETCH_RETRY_DELAYS_MS = [0, 1000, 2500];
const POLL_ALARM_NAME = 'ticket-monitor-poll';
let isRunningMonitorCycle = false;

function logInfo(message, extra) {
  if (typeof extra === 'undefined') {
    console.log(formatLogMessage(message));
    return;
  }

  console.log(formatLogMessage(message), extra);
}

function logError(message, error) {
  console.error(formatLogMessage(message), error);
}

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function getSettings() {
  return chrome.storage.local.get(STORAGE_DEFAULTS);
}

async function saveSettings(patch) {
  await chrome.storage.local.set(patch);
}

async function ensureStorageDefaults() {
  const existingSettings = await chrome.storage.local.get(null);
  const missingDefaults = Object.fromEntries(
    Object.entries(STORAGE_DEFAULTS).filter(([key]) => !Object.hasOwn(existingSettings, key)),
  );

  if (Object.keys(missingDefaults).length === 0) {
    return;
  }

  await saveSettings(missingDefaults);
}

function parseTimeToMinutes(timeText) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(timeText || ''));
  if (!match) {
    return null;
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (Number.isNaN(hours) || Number.isNaN(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }

  return hours * 60 + minutes;
}

function isWithinMonitorSchedule(settings, now = new Date()) {
  if (!settings.monitorScheduleEnabled) {
    return true;
  }

  const startMinutes = parseTimeToMinutes(settings.monitorStartTime);
  const endMinutes = parseTimeToMinutes(settings.monitorEndTime);
  if (startMinutes === null || endMinutes === null) {
    return true;
  }

  if (startMinutes === endMinutes) {
    return true;
  }

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  if (startMinutes < endMinutes) {
    return nowMinutes >= startMinutes && nowMinutes < endMinutes;
  }

  return nowMinutes >= startMinutes || nowMinutes < endMinutes;
}

async function fetchTokenFromTabId(tabId) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => ({
      accessToken: localStorage.getItem('accessToken'),
      ACCESS_TOKEN: localStorage.getItem('ACCESS_TOKEN'),
    }),
  });

  return extractFetchedToken(results);
}

async function notifyTokenFetchFailure(source) {
  const settings = await getSettings();
  if (!settings.feishuEnabled || !settings.feishuWebhook) {
    return;
  }

  const timestampLabel = new Date().toLocaleString('zh-CN', { hour12: false });
  const text = [
    '【影刀飞行伙伴-工单监听】',
    'Token 自动抓取连续失败 3 次。',
    `触发场景：${source}`,
    `时间：${timestampLabel}`,
  ].join('\n');

  await sendFeishuTextMessage({
    fetchImpl: fetch,
    cryptoImpl: crypto,
    base64Encode: btoa,
    webhook: settings.feishuWebhook,
    secret: settings.feishuSecret,
    text,
  });
}

async function sendTokenAutoRefreshNotification({ source, token }) {
  const settings = await getSettings();
  if (!settings.feishuEnabled || !settings.feishuWebhook) {
    return;
  }

  const timestampLabel = new Date().toLocaleString('zh-CN', { hour12: false });
  const text = [
    '【影刀飞行伙伴-工单监听】',
    'Token 已自动更新。',
    `触发场景：${source}`,
    `时间：${timestampLabel}`,
    `Token 片段：${String(token).slice(0, 12)}`,
  ].join('\n');

  await sendFeishuTextMessage({
    fetchImpl: fetch,
    cryptoImpl: crypto,
    base64Encode: btoa,
    webhook: settings.feishuWebhook,
    secret: settings.feishuSecret,
    text,
  });
}

async function sendTokenRecoveryResultNotification({ ok, source }) {
  const settings = await getSettings();
  if (!settings.feishuEnabled || !settings.feishuWebhook) {
    return;
  }

  const timestampLabel = new Date().toLocaleString('zh-CN', { hour12: false });
  const text = [
    '【影刀飞行伙伴-工单监听】',
    ok ? '轮询失败后 Token 自动补抓成功。' : '轮询失败后 Token 自动补抓失败。',
    `触发场景：${source}`,
    `时间：${timestampLabel}`,
  ].join('\n');

  await sendFeishuTextMessage({
    fetchImpl: fetch,
    cryptoImpl: crypto,
    base64Encode: btoa,
    webhook: settings.feishuWebhook,
    secret: settings.feishuSecret,
    text,
  });
}

async function retryFetchAndSaveToken({ tabId, url, source }) {
  if (!tabId || typeof url !== 'string' || !url.startsWith('https://partner.yingdao.com/')) {
    return false;
  }

  for (let attempt = 0; attempt < TOKEN_FETCH_MAX_ATTEMPTS; attempt += 1) {
    const delayMs = TOKEN_FETCH_RETRY_DELAYS_MS[attempt] ?? TOKEN_FETCH_RETRY_DELAYS_MS[TOKEN_FETCH_RETRY_DELAYS_MS.length - 1];
    if (delayMs > 0) {
      await delay(delayMs);
    }

    const settings = await getSettings();
    const token = await fetchTokenFromTabId(tabId);
    logInfo('token fetch attempt finished', {
      source,
      attempt: attempt + 1,
      hasToken: Boolean(token),
      changed: Boolean(token && token !== settings.token),
    });

    if (!token) {
      continue;
    }

    if (token === settings.token) {
      return true;
    }

    await saveSettings({ token });
    await sendTokenAutoRefreshNotification({ source, token });
    return true;
  }

  await notifyTokenFetchFailure(source);
  return false;
}

async function tryAutoRefreshTokenForTab(tabId, url) {
  await retryFetchAndSaveToken({ tabId, url, source: 'partner 页面打开或刷新' });
}

async function tryRecoverTokenAfterPollFailure() {
  const source = '轮询失败后自动补抓';
  const tabs = await chrome.tabs.query({ url: 'https://partner.yingdao.com/*' });
  const partnerTab = getPartnerTab(tabs);
  if (!partnerTab?.id || typeof partnerTab.url !== 'string') {
    await notifyTokenFetchFailure(source);
    await sendTokenRecoveryResultNotification({ ok: false, source: '轮询失败后自动补抓' });
    return false;
  }

  const result = await retryFetchAndSaveToken({
    tabId: partnerTab.id,
    url: partnerTab.url,
    source: '轮询失败后自动补抓',
  });
  await sendTokenRecoveryResultNotification({ ok: result, source: '轮询失败后自动补抓' });
  return result;
}

async function runMonitorCycle() {
  if (isRunningMonitorCycle) {
    logInfo('monitor cycle skipped because previous cycle is still running');
    return;
  }

  isRunningMonitorCycle = true;

  try {
    const settings = await getSettings();
    logInfo('monitor cycle started');

    if (!settings.monitorEnabled) {
      logInfo('monitor disabled, skipping cycle');
      return;
    }

    if (!isWithinMonitorSchedule(settings)) {
      await saveSettings({
        lastPollSummary: '当前不在监控时段，已跳过轮询',
        lastPollStatus: 'idle',
        lastPollTime: Date.now(),
      });
      logInfo('current time is outside monitor schedule, skipping cycle', {
        monitorStartTime: settings.monitorStartTime,
        monitorEndTime: settings.monitorEndTime,
      });
      return;
    }

    logInfo('requesting ticket list', {
      hasToken: Boolean(settings.token),
      pollIntervalSec: settings.pollIntervalSec,
    });

    const tickets = await fetchTickets(fetch, settings.token);
    logInfo(`request success: ${tickets.length} tickets`);

    if (!settings.baselineInitialized) {
      const baselineUuids = [...new Set(tickets.map((ticket) => ticket.uuid))];
      await saveSettings({
        baselineInitialized: true,
        seenTicketUuids: baselineUuids,
        ...buildPopupSnapshot({
          existingRecentTickets: settings.recentTickets,
          latestTickets: tickets,
          pollResult: { type: 'success', count: tickets.length },
          newTickets: [],
          timestamp: Date.now(),
        }),
      });
      logInfo(`baseline initialized with ${baselineUuids.length} uuids`);
      return;
    }

    const { newTickets, nextSeenUuids } = detectNewTickets(tickets, settings.seenTicketUuids);
    await saveSettings({ seenTicketUuids: nextSeenUuids });

    if (newTickets.length === 0) {
      await saveSettings(buildPopupSnapshot({
        existingRecentTickets: settings.recentTickets,
        latestTickets: tickets,
        pollResult: { type: 'success', count: tickets.length },
        newTickets: [],
        timestamp: Date.now(),
      }));
      logInfo('no new tickets detected');
      return;
    }

    logInfo(`found ${newTickets.length} new ticket(s)`);

    await saveSettings(buildPopupSnapshot({
      existingRecentTickets: settings.recentTickets,
      latestTickets: tickets,
      pollResult: { type: 'new_tickets', count: newTickets.length },
      newTickets,
      timestamp: Date.now(),
    }));

    for (const ticket of newTickets) {
      const notification = buildNotification(ticket);
      notificationTicketMap.set(notification.id, ticket.uuid);
      logInfo(`creating notification ${notification.id}`, { ticketUuid: ticket.uuid });
      chrome.notifications.create(notification.id, notification.options);
    }

    try {
      await sendFeishuNotification({
        fetchImpl: fetch,
        cryptoImpl: crypto,
        base64Encode: btoa,
        settings,
        tickets: newTickets,
      });
      logInfo('feishu notification sent', { count: newTickets.length });
    } catch (error) {
      logError('feishu notification failed', error);
    }
  } finally {
    isRunningMonitorCycle = false;
  }
}

async function handleMonitorCycleFailure({ error, logMessage, recoveryLogMessage }) {
  try {
    await tryRecoverTokenAfterPollFailure();
  } catch (retryError) {
    logError(recoveryLogMessage, retryError);
  }

  await saveSettings({
    lastPollSummary: buildLastPollSummary({ type: 'error', message: error.message }),
    lastPollStatus: 'error',
    lastPollTime: Date.now(),
  });
  logError(logMessage, error);
}

async function schedulePolling() {
  const settings = await getSettings();
  await chrome.alarms.clear(POLL_ALARM_NAME);

  if (!settings.monitorEnabled) {
    logInfo('polling disabled, alarm not scheduled');
    return;
  }

  const intervalMinutes = Math.max(0.5, Number(settings.pollIntervalSec || DEFAULT_POLL_INTERVAL_SEC) / 60);
  logInfo(`schedule polling: ${intervalMinutes * 60}s`);

  await chrome.alarms.create(POLL_ALARM_NAME, {
    periodInMinutes: intervalMinutes,
  });
}

chrome.runtime.onInstalled.addListener(() => {
  logInfo('extension installed');
  ensureStorageDefaults()
    .then(() => runMonitorCycle())
    .then(() => schedulePolling())
    .catch((error) => {
      logError('extension install initialization failed', error);
    });
});

chrome.runtime.onStartup.addListener(() => {
  logInfo('extension startup');
  runMonitorCycle().catch((error) => {
    handleMonitorCycleFailure({
      error,
      logMessage: 'ticket monitor startup failed',
      recoveryLogMessage: 'token recovery after startup failure failed',
    }).catch((failureError) => {
      logError('ticket monitor startup failure handling failed', failureError);
    });
  });
  schedulePolling().catch((error) => {
    saveSettings({
      lastPollSummary: buildLastPollSummary({ type: 'error', message: error.message }),
      lastPollStatus: 'error',
      lastPollTime: Date.now(),
    }).catch(() => {});
    logError('schedule polling failed on startup', error);
  });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== POLL_ALARM_NAME) {
    return;
  }

  runMonitorCycle().catch((error) => {
    handleMonitorCycleFailure({
      error,
      logMessage: 'ticket monitor failed',
      recoveryLogMessage: 'token recovery after poll failure failed',
    }).catch((failureError) => {
      logError('ticket monitor failure handling failed', failureError);
    });
  });
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') {
    return;
  }

  if (changes.monitorEnabled || changes.pollIntervalSec) {
    logInfo('monitor settings changed, rescheduling polling');
    schedulePolling().catch((error) => {
      logError('schedule polling failed after settings change', error);
    });
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') {
    return;
  }

  tryAutoRefreshTokenForTab(tabId, tab?.url).catch((error) => {
    logError('automatic token refresh failed', error);
  });
});

chrome.notifications.onClicked.addListener(async (notificationId) => {
  const ticketUuid = notificationTicketMap.get(notificationId);
  if (!ticketUuid) {
    logInfo('notification clicked without known ticket mapping', { notificationId });
    return;
  }

  const targetUrl = buildDetailUrl(ticketUuid);
  logInfo('notification clicked', { notificationId, ticketUuid, targetUrl });
  const tabs = await chrome.tabs.query({ url: `${targetUrl}*` });

  if (tabs.length > 0 && tabs[0].id) {
    logInfo('focusing existing ticket tab', { targetUrl });
    await chrome.tabs.update(tabs[0].id, { active: true, url: targetUrl });
    if (typeof tabs[0].windowId === 'number') {
      await chrome.windows.update(tabs[0].windowId, { focused: true });
    }
  } else {
    logInfo('creating new ticket tab', { targetUrl });
    await chrome.tabs.create({ url: targetUrl });
  }

  chrome.notifications.clear(notificationId);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'popup:send-test-feishu') {
    getSettings()
      .then(async (settings) => {
        if (!settings.feishuEnabled) {
          throw new Error('飞书提醒未启用');
        }
        if (!settings.feishuWebhook) {
          throw new Error('Webhook 未配置');
        }

        const timestampLabel = new Date().toLocaleString('zh-CN', { hour12: false });
        const text = buildTestFeishuMessageText({
          monitorEnabled: settings.monitorEnabled,
          timestampLabel,
        });

        logInfo('feishu test message sending', {
          hasWebhook: Boolean(settings.feishuWebhook),
          hasSecret: Boolean(settings.feishuSecret),
          monitorEnabled: settings.monitorEnabled,
        });

        await sendFeishuTextMessage({
          fetchImpl: fetch,
          cryptoImpl: crypto,
          base64Encode: btoa,
          webhook: settings.feishuWebhook,
          secret: settings.feishuSecret,
          text,
        });

        logInfo('feishu test message sent');
        sendResponse({ ok: true, message: '测试消息发送成功' });
      })
      .catch((error) => {
        logError('feishu test message failed', error);
        sendResponse({ ok: false, message: error.message });
      });

    return true;
  }

  if (message?.type === 'popup:fetch-token') {
    getSettings()
      .then(async () => {
        const tabs = await chrome.tabs.query({ url: 'https://partner.yingdao.com/*' });
        const partnerTab = getPartnerTab(tabs);
        if (!partnerTab?.id) {
          throw new Error('未找到 partner.yingdao.com 页面');
        }

        const token = await fetchTokenFromTabId(partnerTab.id);
        if (!token) {
          throw new Error('当前页面未找到 accessToken');
        }

        await saveSettings({ token });
        sendResponse({ ok: true, message: 'Token 获取成功' });
      })
      .catch((error) => {
        sendResponse({ ok: false, message: error.message });
      });

    return true;
  }

  if (message?.type === 'popup:open-primary-ticket') {
    getSettings()
      .then(async (settings) => {
        const targetUrl = getPrimaryTicketUrl({
          latestTickets: settings.latestTickets,
          recentTickets: settings.recentTickets,
        });
        await chrome.tabs.create({ url: targetUrl });
        sendResponse({ ok: true });
      })
      .catch((error) => {
        sendResponse({ ok: false, message: error.message });
      });

    return true;
  }

  return false;
});

runMonitorCycle().catch((error) => {
  handleMonitorCycleFailure({
    error,
    logMessage: 'initial ticket monitor failed',
    recoveryLogMessage: 'token recovery after initial failure failed',
  }).catch((failureError) => {
    logError('initial ticket monitor failure handling failed', failureError);
  });
});

schedulePolling().catch((error) => {
  saveSettings({
    lastPollSummary: buildLastPollSummary({ type: 'error', message: error.message }),
    lastPollStatus: 'error',
    lastPollTime: Date.now(),
  }).catch(() => {});
  logError('initial schedule polling failed', error);
});
