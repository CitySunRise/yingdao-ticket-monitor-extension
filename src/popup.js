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
  latestTickets: [],
  lastPollSummary: '最近轮询：暂无数据',
  lastPollStatus: 'idle',
  lastPollTime: 0,
};

const statusListEl = document.querySelector('#statusList');
const latestTicketsEl = document.querySelector('#latestTickets');
const feedbackEl = document.querySelector('#feedback');
const monitorEnabledToggle = document.querySelector('#monitorEnabledToggle');
const feishuEnabledToggle = document.querySelector('#feishuEnabledToggle');
const sendTestFeishuButton = document.querySelector('#sendTestFeishuButton');
const fetchTokenButton = document.querySelector('#fetchTokenButton');
const openOptionsButton = document.querySelector('#openOptionsButton');

function formatEnabled(value, enabledText, disabledText) {
  return value ? enabledText : disabledText;
}

function formatLastPollTime(timestamp) {
  if (!timestamp) {
    return '暂无';
  }

  return new Date(timestamp).toLocaleString('zh-CN', { hour12: false });
}

function buildStatusRows(snapshot) {
  return [
    ['监听状态', formatEnabled(snapshot.monitorEnabled, '已开启', '已关闭')],
    ['轮询间隔', `${snapshot.pollIntervalSec} 秒`],
    ['时段限制', formatEnabled(snapshot.monitorScheduleEnabled, '已启用', '未启用')],
    ['监控时段', snapshot.monitorScheduleEnabled ? `${snapshot.monitorStartTime} - ${snapshot.monitorEndTime}` : '全天'],
    ['Token 状态', formatEnabled(Boolean(snapshot.token), '已配置', '未配置')],
    ['飞书状态', formatEnabled(snapshot.feishuEnabled, '已启用', '未启用')],
    ['Webhook 状态', formatEnabled(Boolean(snapshot.feishuWebhook), '已配置', '未配置')],
    ['Secret 状态', formatEnabled(Boolean(snapshot.feishuSecret), '已配置', '未配置')],
    ['最近轮询', snapshot.lastPollSummary],
    ['最近时间', formatLastPollTime(snapshot.lastPollTime)],
  ];
}

function renderStatus(snapshot) {
  statusListEl.replaceChildren(
    ...buildStatusRows(snapshot).map(([label, value]) => {
      const row = document.createElement('div');
      row.className = 'status-item';

      const labelEl = document.createElement('span');
      labelEl.textContent = label;

      const valueEl = document.createElement('span');
      valueEl.textContent = value;

      row.append(labelEl, valueEl);
      return row;
    }),
  );
}

function openTicketUrl(url) {
  chrome.tabs.create({ url });
}

function renderTicketList(container, tickets, emptyText) {
  const safeTickets = Array.isArray(tickets) ? tickets.filter((ticket) => ticket?.uuid) : [];

  if (safeTickets.length === 0) {
    const emptyEl = document.createElement('div');
    emptyEl.className = 'empty';
    emptyEl.textContent = emptyText;
    container.replaceChildren(emptyEl);
    return;
  }

  container.replaceChildren(
    ...safeTickets.map((ticket) => {
      const button = document.createElement('button');
      button.className = 'ticket-item';
      button.type = 'button';
      button.addEventListener('click', () => {
        openTicketUrl(`https://partner.yingdao.com/devpilot/simple/manage/ticketManagement/detail?ticketUuid=${encodeURIComponent(ticket.uuid)}`);
      });

      const codeEl = document.createElement('div');
      codeEl.className = 'ticket-code';
      codeEl.textContent = ticket.code || '新工单';

      const titleEl = document.createElement('div');
      titleEl.className = 'ticket-title';
      titleEl.textContent = ticket.title || '请点击查看详情';

      button.append(codeEl, titleEl);
      return button;
    }),
  );
}

function renderLatestTickets(tickets) {
  renderTicketList(latestTicketsEl, tickets, '暂无最新工单');
}

function setFeedback(message) {
  feedbackEl.textContent = message || '';
}

async function updateToggleSetting(key, value) {
  await chrome.storage.local.set({ [key]: value });
}

async function loadSnapshot() {
  const snapshot = await chrome.storage.local.get(STORAGE_DEFAULTS);
  monitorEnabledToggle.checked = Boolean(snapshot.monitorEnabled);
  feishuEnabledToggle.checked = Boolean(snapshot.feishuEnabled);
  renderStatus(snapshot);
  renderLatestTickets(snapshot.latestTickets);
}

async function sendRuntimeMessage(message) {
  return chrome.runtime.sendMessage(message);
}

monitorEnabledToggle.addEventListener('change', async () => {
  try {
    await updateToggleSetting('monitorEnabled', monitorEnabledToggle.checked);
    setFeedback(`监听已${monitorEnabledToggle.checked ? '开启' : '关闭'}`);
  } catch (error) {
    monitorEnabledToggle.checked = !monitorEnabledToggle.checked;
    setFeedback(`监听切换失败：${error.message}`);
  }
});

feishuEnabledToggle.addEventListener('change', async () => {
  try {
    await updateToggleSetting('feishuEnabled', feishuEnabledToggle.checked);
    setFeedback(`飞书提醒已${feishuEnabledToggle.checked ? '启用' : '关闭'}`);
  } catch (error) {
    feishuEnabledToggle.checked = !feishuEnabledToggle.checked;
    setFeedback(`飞书切换失败：${error.message}`);
  }
});

sendTestFeishuButton.addEventListener('click', async () => {
  sendTestFeishuButton.disabled = true;
  setFeedback('正在发送测试消息...');

  try {
    const result = await sendRuntimeMessage({ type: 'popup:send-test-feishu' });
    setFeedback(result?.message || '测试消息发送成功');
  } catch (error) {
    setFeedback(`发送失败：${error.message}`);
  } finally {
    sendTestFeishuButton.disabled = false;
  }
});

fetchTokenButton.addEventListener('click', async () => {
  fetchTokenButton.disabled = true;
  setFeedback('正在获取 Token...');

  try {
    const result = await sendRuntimeMessage({ type: 'popup:fetch-token' });
    setFeedback(result?.message || 'Token 获取成功');
  } catch (error) {
    setFeedback(`获取 Token 失败：${error.message}`);
  } finally {
    fetchTokenButton.disabled = false;
  }
});

openOptionsButton.addEventListener('click', async () => {
  await chrome.runtime.openOptionsPage();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') {
    return;
  }

  const keys = Object.keys(changes);
  if (!keys.some((key) => Object.hasOwn(STORAGE_DEFAULTS, key))) {
    return;
  }

  loadSnapshot().catch((error) => {
    setFeedback(`状态加载失败：${error.message}`);
  });
});

loadSnapshot().catch((error) => {
  setFeedback(`状态加载失败：${error.message}`);
});
