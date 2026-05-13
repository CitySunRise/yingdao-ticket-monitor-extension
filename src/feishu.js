const DETAIL_URL_BASE = 'https://partner.yingdao.com/devpilot/simple/manage/ticketManagement/detail';

function buildDetailUrl(uuid) {
  return `${DETAIL_URL_BASE}?ticketUuid=${encodeURIComponent(uuid)}`;
}

function normalizeValue(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function arrayBufferToBinary(buffer) {
  return Array.from(new Uint8Array(buffer), (byte) => String.fromCharCode(byte)).join('');
}

async function parseFeishuResponse(response) {
  const body = typeof response?.json === 'function' ? await response.json() : null;
  if (body && typeof body.code === 'number' && body.code !== 0) {
    throw new Error(`Feishu webhook business error: ${body.msg || `code ${body.code}`}`);
  }

  return body;
}

export function shouldSendFeishuNotification(settings) {
  return Boolean(settings?.feishuEnabled && normalizeValue(settings.feishuWebhook));
}

export function buildFeishuMessageText(tickets) {
  const safeTickets = Array.isArray(tickets) ? tickets.filter((ticket) => ticket?.uuid) : [];
  if (safeTickets.length === 0) {
    return '';
  }

  return safeTickets.flatMap((ticket, index) => {
    const code = ticket.code || '新工单';
    const title = ticket.title || '请点击查看详情';
    const lines = [
      `${index + 1}. ${code}｜${title}`,
      buildDetailUrl(ticket.uuid),
    ];

    return index === 0
      ? [`检测到 ${safeTickets.length} 个新工单`, ...lines]
      : ['', ...lines];
  }).join('\n');
}

export async function buildFeishuPayload({ text, secret, timestamp, signFactory }) {
  const normalizedSecret = normalizeValue(secret);
  const normalizedTimestamp = normalizeValue(timestamp);
  if (!normalizedSecret) {
    return {
      msg_type: 'text',
      content: { text },
    };
  }

  const signInput = `${normalizedTimestamp}\n${normalizedSecret}`;
  const sign = await signFactory(signInput);

  return {
    timestamp: normalizedTimestamp,
    sign,
    msg_type: 'text',
    content: { text },
  };
}

export async function createFeishuSign(signInput, secret, cryptoImpl, base64Encode) {
  const normalizedInput = normalizeValue(signInput);
  const key = await cryptoImpl.subtle.importKey(
    'raw',
    new TextEncoder().encode(normalizedInput),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );

  const signature = await cryptoImpl.subtle.sign(
    'HMAC',
    key,
    new Uint8Array(0),
  );

  return base64Encode(arrayBufferToBinary(signature));
}

export async function sendFeishuTextMessage({
  fetchImpl,
  cryptoImpl,
  base64Encode,
  webhook,
  secret,
  text,
  timestamp = String(Math.floor(Date.now() / 1000)),
}) {
  const payload = await buildFeishuPayload({
    text,
    secret,
    timestamp,
    signFactory: (signInput) => createFeishuSign(signInput, secret, cryptoImpl, base64Encode),
  });

  const response = await fetchImpl(normalizeValue(webhook), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`Feishu webhook failed with status ${response.status}`);
  }

  await parseFeishuResponse(response);
}

export async function sendFeishuNotification({
  fetchImpl,
  cryptoImpl,
  base64Encode,
  settings,
  tickets,
  timestamp = String(Math.floor(Date.now() / 1000)),
}) {
  if (!shouldSendFeishuNotification(settings) || !Array.isArray(tickets) || tickets.length === 0) {
    return;
  }

  const text = buildFeishuMessageText(tickets);
  await sendFeishuTextMessage({
    fetchImpl,
    cryptoImpl,
    base64Encode,
    webhook: settings.feishuWebhook,
    secret: settings.feishuSecret,
    text,
    timestamp,
  });
}
