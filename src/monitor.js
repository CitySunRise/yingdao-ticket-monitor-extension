export const API_URL = 'https://boss-api.shadow-rpa.net/boss/api/wo/ticket/freelance/engineer/list?pageIndex=1&pageSize=10&orderByStr=startTime%20desc';
export const DETAIL_URL_BASE = 'https://partner.yingdao.com/devpilot/simple/manage/ticketManagement/detail';
export const DEFAULT_POLL_INTERVAL_SEC = 60;

export function formatLogMessage(message) {
  return `[影刀飞行伙伴-工单监听] ${message}`;
}

export function normalizeTicketResponse(payload) {
  if (!payload || payload.success !== true || payload.code !== 200 || !Array.isArray(payload.data)) {
    throw new Error('Unexpected API response');
  }

  return payload.data.filter((ticket) => ticket && ticket.uuid);
}

export function detectNewTickets(tickets, seenUuids) {
  const seenSet = new Set(seenUuids ?? []);
  const newTickets = [];

  for (const ticket of tickets) {
    if (!ticket?.uuid || seenSet.has(ticket.uuid)) {
      continue;
    }

    seenSet.add(ticket.uuid);
    newTickets.push(ticket);
  }

  return {
    newTickets,
    nextSeenUuids: [...seenSet],
  };
}

export function buildNotification(ticket) {
  const code = ticket.code || '新工单';
  const title = ticket.title || '请点击查看详情';
  const createTime = ticket.createTime ? `\n提交时间：${ticket.createTime}` : '';

  return {
    id: `ticket-${ticket.uuid}`,
    options: {
      type: 'basic',
      iconUrl: 'assets/icon-128.png',
      title: '发现新工单',
      message: `${code} · ${title}${createTime}\n点击查看详情`,
    },
  };
}

export function buildDetailUrl(uuid) {
  return `${DETAIL_URL_BASE}?ticketUuid=${encodeURIComponent(uuid)}`;
}

export async function fetchTickets(fetchImpl, token) {
  const headers = {
    accept: '*/*',
  };

  if (token) {
    headers.authorization = `Bearer ${token}`;
  }

  const response = await fetchImpl(API_URL, {
    credentials: 'include',
    headers,
  });

  if (!response.ok) {
    throw new Error(`Ticket request failed with status ${response.status}`);
  }

  return normalizeTicketResponse(await response.json());
}
