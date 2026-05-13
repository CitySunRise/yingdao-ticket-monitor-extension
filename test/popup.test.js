import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const popupHtmlPath = new URL('../src/popup.html', import.meta.url);
const popupSourcePath = new URL('../src/popup.js', import.meta.url);
const popupStatePath = new URL('../src/popup-state.js', import.meta.url);
const manifestPath = new URL('../manifest.json', import.meta.url);

test('popup html includes toggle controls, branding, and latest tickets section', async () => {
  const html = await readFile(popupHtmlPath, 'utf8');

  assert.match(html, /id="monitorEnabledToggle"/);
  assert.match(html, /id="feishuEnabledToggle"/);
  assert.match(html, /开启监听/);
  assert.match(html, /启用飞书提醒/);
  assert.match(html, /id="fetchTokenButton"/);
  assert.match(html, /id="latestTickets"/);
  assert.match(html, /最近 5 条工单/);
  assert.match(html, /影刀飞行伙伴-工单监听/);
  assert.doesNotMatch(html, /程阳/);
  assert.doesNotMatch(html, /id="openTicketButton"/);
  assert.doesNotMatch(html, /id="recentTickets"/);
  assert.doesNotMatch(html, /最近新工单/);
});

test('manifest branding keeps product naming without personal signature', async () => {
  const manifest = await readFile(manifestPath, 'utf8');

  assert.match(manifest, /影刀飞行伙伴-工单监听/);
  assert.doesNotMatch(manifest, /程阳/);
});

test('popup source syncs toggles from storage and persists toggle changes', async () => {
  const source = await readFile(popupSourcePath, 'utf8');

  assert.match(source, /const monitorEnabledToggle = document\.querySelector\('#monitorEnabledToggle'\);/);
  assert.match(source, /const feishuEnabledToggle = document\.querySelector\('#feishuEnabledToggle'\);/);
  assert.match(source, /monitorEnabledToggle\.checked = Boolean\(snapshot\.monitorEnabled\);/);
  assert.match(source, /feishuEnabledToggle\.checked = Boolean\(snapshot\.feishuEnabled\);/);
  assert.match(source, /updateToggleSetting\('monitorEnabled', monitorEnabledToggle\.checked\)/);
  assert.match(source, /updateToggleSetting\('feishuEnabled', feishuEnabledToggle\.checked\)/);
  assert.match(source, /latestTickets:\s*\[\]/);
  assert.match(source, /pollIntervalSec:\s*60/);
  assert.doesNotMatch(source, /const recentTicketsEl = document\.querySelector\('#recentTickets'\);/);
  assert.doesNotMatch(source, /renderRecentTickets\(/);
  assert.doesNotMatch(source, /recentTickets:\s*\[\]/);
});

test('popup source shows monitor schedule status rows', async () => {
  const source = await readFile(popupSourcePath, 'utf8');

  assert.match(source, /monitorScheduleEnabled:\s*false,/);
  assert.match(source, /monitorStartTime:\s*'08:00',/);
  assert.match(source, /monitorEndTime:\s*'19:00',/);
  assert.match(source, /\['时段限制', formatEnabled\(snapshot\.monitorScheduleEnabled, '已启用', '未启用'\)\]/);
  assert.match(source, /\['监控时段', snapshot\.monitorScheduleEnabled \? `\$\{snapshot\.monitorStartTime\} - \$\{snapshot\.monitorEndTime\}` : '全天'\]/);
});

test('popup source no longer wires the open ticket button action', async () => {
  const source = await readFile(popupSourcePath, 'utf8');

  assert.doesNotMatch(source, /const openTicketButton = document\.querySelector\('#openTicketButton'\);/);
  assert.doesNotMatch(source, /popup:open-primary-ticket/);
});

test('popup source still sends popup:fetch-token when fetch token button is clicked', async () => {
  const source = await readFile(popupSourcePath, 'utf8');

  assert.match(source, /fetchTokenButton\.addEventListener\('click'/);
  assert.match(source, /sendRuntimeMessage\(\{ type: 'popup:fetch-token' \}\)/);
});

test('popup-state source keeps public branding without personal signature', async () => {
  const source = await readFile(popupStatePath, 'utf8');

  assert.match(source, /【影刀飞行伙伴-工单监听】/);
  assert.doesNotMatch(source, /程阳/);
});
