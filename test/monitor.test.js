import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDetailUrl,
  detectNewTickets,
  normalizeTicketResponse,
  buildNotification,
  formatLogMessage,
} from '../src/monitor.js';

const sampleResponse = {
  success: true,
  code: 200,
  data: [
    {
      uuid: '76251ed7-80bf-4618-aacd-aaa20b70255d',
      code: 'T202603280004',
      title: '为什么捕捉元素的时候，总会出现捕捉整个浏览器框，',
      createTime: '2026-03-28 11:33:08',
    },
  ],
};

test('normalizeTicketResponse returns ticket items from a successful payload', () => {
  const tickets = normalizeTicketResponse(sampleResponse);

  assert.equal(tickets.length, 1);
  assert.equal(tickets[0].uuid, '76251ed7-80bf-4618-aacd-aaa20b70255d');
});

test('normalizeTicketResponse rejects unsuccessful payloads', () => {
  assert.throws(() => normalizeTicketResponse({ success: false, code: 500, data: [] }), /Unexpected API response/);
});

test('detectNewTickets returns only unseen uuids and keeps seen list unique', () => {
  const result = detectNewTickets(
    [
      { uuid: 'known-1', code: 'A', title: 'Known' },
      { uuid: 'new-1', code: 'B', title: 'New' },
      { uuid: 'new-1', code: 'B', title: 'New duplicate' },
    ],
    ['known-1'],
  );

  assert.deepEqual(result.newTickets.map((ticket) => ticket.uuid), ['new-1']);
  assert.deepEqual(result.nextSeenUuids, ['known-1', 'new-1']);
});

test('buildNotification creates a clickable notification payload', () => {
  const notification = buildNotification({
    uuid: 'new-1',
    code: 'T202603280004',
    title: '新工单',
    createTime: '2026-03-28 11:33:08',
  });

  assert.equal(notification.id, 'ticket-new-1');
  assert.equal(notification.options.title, '发现新工单');
  assert.match(notification.options.message, /T202603280004/);
  assert.match(notification.options.message, /点击查看详情/);
});

test('buildNotification uses clearer copy for a single new ticket', () => {
  const notification = buildNotification({
    uuid: 'new-1',
    code: 'T202603280004',
    title: '新工单标题',
    createTime: '2026-03-28 11:33:08',
  });

  assert.equal(notification.options.title, '发现新工单');
  assert.match(notification.options.message, /T202603280004/);
  assert.match(notification.options.message, /点击查看详情/);
});

test('buildDetailUrl builds the ticket detail page url from uuid', () => {
  assert.equal(
    buildDetailUrl('76251ed7-80bf-4618-aacd-aaa20b70255d'),
    'https://partner.yingdao.com/devpilot/simple/manage/ticketManagement/detail?ticketUuid=76251ed7-80bf-4618-aacd-aaa20b70255d',
  );
});

test('formatLogMessage prefixes background logs consistently', () => {
  assert.equal(
    formatLogMessage('request success: 3 tickets'),
    '[影刀飞行伙伴-工单监听] request success: 3 tickets',
  );
});

test('formatLogMessage can describe skipped monitor cycles', () => {
  assert.equal(
    formatLogMessage('monitor disabled, skipping cycle'),
    '[影刀飞行伙伴-工单监听] monitor disabled, skipping cycle',
  );
});

test('buildNotification includes ticket code and detail hint in the message', () => {
  const notification = buildNotification({
    uuid: 'new-2',
    code: 'T202603280005',
    title: '第二条工单',
    createTime: '2026-03-28 12:00:00',
  });

  assert.match(notification.options.message, /T202603280005/);
  assert.match(notification.options.message, /第二条工单/);
  assert.match(notification.options.message, /点击查看详情/);
});
