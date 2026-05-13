import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPopupSnapshot,
  buildTestFeishuMessageText,
  buildLastPollSummary,
  getPrimaryTicketUrl,
  mergeRecentTickets,
} from '../src/popup-state.js';

test('mergeRecentTickets keeps newest tickets first and caps the list at five', () => {
  const tickets = mergeRecentTickets(
    [
      { uuid: 'old-1', code: 'WO-001', title: '旧工单1' },
      { uuid: 'old-2', code: 'WO-002', title: '旧工单2' },
      { uuid: 'old-3', code: 'WO-003', title: '旧工单3' },
    ],
    [
      { uuid: 'new-1', code: 'WO-101', title: '新工单1' },
      { uuid: 'new-2', code: 'WO-102', title: '新工单2' },
      { uuid: 'new-3', code: 'WO-103', title: '新工单3' },
    ],
  );

  assert.deepEqual(
    tickets.map((ticket) => ticket.uuid),
    ['new-1', 'new-2', 'new-3', 'old-1', 'old-2'],
  );
});

test('buildLastPollSummary returns an error summary when polling fails', () => {
  assert.equal(
    buildLastPollSummary({ type: 'error', message: '401 token expired' }),
    '最近轮询：失败，401 token expired',
  );
});

test('buildTestFeishuMessageText includes send time and monitor status', () => {
  const text = buildTestFeishuMessageText({
    monitorEnabled: true,
    timestampLabel: '2026-03-28 16:20:00',
  });

  assert.equal(
    text,
    ['【影刀飞行伙伴-工单监听】', '这是一条测试飞书消息。', '发送时间：2026-03-28 16:20:00', '当前监听状态：已开启'].join('\n'),
  );
});

test('buildPopupSnapshot stores latest tickets from the newest poll result', () => {
  const snapshot = buildPopupSnapshot({
    existingRecentTickets: [{ uuid: 'old-new-1', code: 'WO-201', title: '旧新工单1' }],
    latestTickets: [
      { uuid: 'latest-1', code: 'WO-001', title: '列表1' },
      { uuid: 'latest-2', code: 'WO-002', title: '列表2' },
      { uuid: 'latest-3', code: 'WO-003', title: '列表3' },
      { uuid: 'latest-4', code: 'WO-004', title: '列表4' },
      { uuid: 'latest-5', code: 'WO-005', title: '列表5' },
      { uuid: 'latest-6', code: 'WO-006', title: '列表6' },
    ],
    pollResult: { type: 'success', count: 10 },
    newTickets: [],
    timestamp: 1711612345000,
  });

  assert.equal(snapshot.lastPollSummary, '最近轮询：成功，返回 10 条工单');
  assert.equal(snapshot.lastPollStatus, 'success');
  assert.equal(snapshot.lastPollTime, 1711612345000);
  assert.deepEqual(
    snapshot.latestTickets.map((ticket) => ticket.uuid),
    ['latest-1', 'latest-2', 'latest-3', 'latest-4', 'latest-5'],
  );
});

test('buildPopupSnapshot prepends new tickets to recent tickets', () => {
  const snapshot = buildPopupSnapshot({
    existingRecentTickets: [{ uuid: 'old-1', code: 'WO-001', title: '旧工单1' }],
    latestTickets: [{ uuid: 'latest-1', code: 'WO-011', title: '列表1' }],
    pollResult: { type: 'new_tickets', count: 2 },
    newTickets: [
      { uuid: 'new-1', code: 'WO-101', title: '新工单1' },
      { uuid: 'new-2', code: 'WO-102', title: '新工单2' },
    ],
    timestamp: 1711612345000,
  });

  assert.deepEqual(
    snapshot.recentTickets.map((ticket) => ticket.uuid),
    ['new-1', 'new-2', 'old-1'],
  );
  assert.deepEqual(snapshot.latestTickets.map((ticket) => ticket.uuid), ['latest-1']);
  assert.equal(snapshot.lastPollSummary, '最近轮询：发现 2 个新工单');
  assert.equal(snapshot.lastPollStatus, 'new_tickets');
});

test('getPrimaryTicketUrl prefers the newest latest ticket detail url', () => {
  assert.equal(
    getPrimaryTicketUrl({
      latestTickets: [
        { uuid: 'latest-1', code: 'WO-101', title: '列表1' },
        { uuid: 'latest-2', code: 'WO-102', title: '列表2' },
      ],
      recentTickets: [{ uuid: 'recent-1', code: 'WO-201', title: '新工单1' }],
    }),
    'https://partner.yingdao.com/devpilot/simple/manage/ticketManagement/detail?ticketUuid=latest-1',
  );
});

test('getPrimaryTicketUrl falls back to manage page when both lists are empty', () => {
  assert.equal(
    getPrimaryTicketUrl({ latestTickets: [], recentTickets: [] }),
    'https://partner.yingdao.com/devpilot/simple/manage/ticketManagement',
  );
});
