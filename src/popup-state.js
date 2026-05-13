function normalizeTickets(tickets) {
  return Array.isArray(tickets) ? tickets.filter((ticket) => ticket?.uuid) : [];
}

function takeLatestTickets(tickets) {
  return normalizeTickets(tickets).slice(0, 5);
}

const DETAIL_URL_BASE = 'https://partner.yingdao.com/devpilot/simple/manage/ticketManagement/detail';
const MANAGE_URL = 'https://partner.yingdao.com/devpilot/simple/manage/ticketManagement';

export function mergeRecentTickets(existingTickets, newTickets) {
  const merged = [...normalizeTickets(newTickets), ...normalizeTickets(existingTickets)];
  const seen = new Set();

  return merged.filter((ticket) => {
    if (seen.has(ticket.uuid)) {
      return false;
    }

    seen.add(ticket.uuid);
    return true;
  }).slice(0, 5);
}

export function buildLastPollSummary(result) {
  if (!result || result.type === 'idle') {
    return '最近轮询：暂无数据';
  }

  if (result.type === 'error') {
    return `最近轮询：失败，${result.message}`;
  }

  if (result.type === 'new_tickets') {
    return `最近轮询：发现 ${result.count} 个新工单`;
  }

  return `最近轮询：成功，返回 ${result.count} 条工单`;
}

export function buildTestFeishuMessageText({ monitorEnabled, timestampLabel }) {
  return [
    '【影刀飞行伙伴-工单监听】',
    '这是一条测试飞书消息。',
    `发送时间：${timestampLabel}`,
    `当前监听状态：${monitorEnabled ? '已开启' : '已关闭'}`,
  ].join('\n');
}

export function buildPopupSnapshot({ existingRecentTickets, latestTickets, pollResult, newTickets, timestamp }) {
  return {
    recentTickets: pollResult?.type === 'new_tickets'
      ? mergeRecentTickets(existingRecentTickets, newTickets)
      : mergeRecentTickets(existingRecentTickets, []),
    latestTickets: takeLatestTickets(latestTickets),
    lastPollSummary: buildLastPollSummary(pollResult),
    lastPollStatus: pollResult?.type || 'idle',
    lastPollTime: timestamp,
  };
}

export function getPrimaryTicketUrl({ latestTickets, recentTickets }) {
  const firstTicket = takeLatestTickets(latestTickets)[0] || normalizeTickets(recentTickets)[0] || null;
  return firstTicket?.uuid
    ? `${DETAIL_URL_BASE}?ticketUuid=${encodeURIComponent(firstTicket.uuid)}`
    : MANAGE_URL;
}
