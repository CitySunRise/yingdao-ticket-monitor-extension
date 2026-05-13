import { extractFetchedToken, getPartnerTab } from './token-fetch.js';

const STORAGE_DEFAULTS = {
  monitorEnabled: true,
  pollIntervalSec: 60,
  token: '',
  feishuEnabled: false,
  feishuWebhook: '',
  feishuSecret: '',
  monitorScheduleEnabled: false,
  monitorStartTime: '08:00',
  monitorEndTime: '19:00',
};

const monitorEnabledInput = document.querySelector('#monitorEnabled');
const pollIntervalInput = document.querySelector('#pollIntervalSec');
const tokenInput = document.querySelector('#token');
const feishuEnabledInput = document.querySelector('#feishuEnabled');
const feishuWebhookInput = document.querySelector('#feishuWebhook');
const feishuSecretInput = document.querySelector('#feishuSecret');
const monitorScheduleEnabledInput = document.querySelector('#monitorScheduleEnabled');
const monitorStartTimeInput = document.querySelector('#monitorStartTime');
const monitorEndTimeInput = document.querySelector('#monitorEndTime');
const fetchTokenButton = document.querySelector('#fetchTokenButton');
const saveButton = document.querySelector('#saveButton');
const statusEl = document.querySelector('#status');

async function loadSettings() {
  const settings = await chrome.storage.local.get(STORAGE_DEFAULTS);
  monitorEnabledInput.checked = Boolean(settings.monitorEnabled);
  pollIntervalInput.value = String(settings.pollIntervalSec);
  tokenInput.value = settings.token || '';
  feishuEnabledInput.checked = Boolean(settings.feishuEnabled);
  feishuWebhookInput.value = settings.feishuWebhook || '';
  feishuSecretInput.value = settings.feishuSecret || '';
  monitorScheduleEnabledInput.checked = Boolean(settings.monitorScheduleEnabled);
  monitorStartTimeInput.value = settings.monitorStartTime || '08:00';
  monitorEndTimeInput.value = settings.monitorEndTime || '19:00';
}

async function saveSettings() {
  const pollIntervalSec = Math.max(15, Number(pollIntervalInput.value || STORAGE_DEFAULTS.pollIntervalSec));

  await chrome.storage.local.set({
    monitorEnabled: monitorEnabledInput.checked,
    pollIntervalSec,
    token: tokenInput.value.trim(),
    feishuEnabled: feishuEnabledInput.checked,
    feishuWebhook: feishuWebhookInput.value.trim(),
    feishuSecret: feishuSecretInput.value.trim(),
    monitorScheduleEnabled: monitorScheduleEnabledInput.checked,
    monitorStartTime: monitorStartTimeInput.value || STORAGE_DEFAULTS.monitorStartTime,
    monitorEndTime: monitorEndTimeInput.value || STORAGE_DEFAULTS.monitorEndTime,
  });

  statusEl.textContent = '设置已保存';
  setTimeout(() => {
    statusEl.textContent = '';
  }, 2000);
}

async function fetchTokenFromPartnerPage() {
  statusEl.textContent = '正在获取 Token...';

  const tabs = await chrome.tabs.query({ url: 'https://partner.yingdao.com/*' });
  const partnerTab = getPartnerTab(tabs);
  if (!partnerTab?.id) {
    throw new Error('未找到 partner.yingdao.com 页面');
  }

  const results = await chrome.scripting.executeScript({
    target: { tabId: partnerTab.id },
    func: () => ({
      accessToken: localStorage.getItem('accessToken'),
      ACCESS_TOKEN: localStorage.getItem('ACCESS_TOKEN'),
    }),
  });

  const token = extractFetchedToken(results);
  if (!token) {
    throw new Error('当前页面未找到 accessToken');
  }

  tokenInput.value = token;
  await chrome.storage.local.set({ token });
  statusEl.textContent = 'Token 获取成功';
}

saveButton.addEventListener('click', () => {
  saveSettings().catch((error) => {
    statusEl.textContent = `保存失败：${error.message}`;
  });
});

fetchTokenButton.addEventListener('click', () => {
  fetchTokenFromPartnerPage().catch((error) => {
    statusEl.textContent = `获取 Token 失败：${error.message}`;
  });
});

loadSettings().catch((error) => {
  statusEl.textContent = `加载失败：${error.message}`;
});
