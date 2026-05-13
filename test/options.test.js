import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const optionsHtmlPath = new URL('../src/options.html', import.meta.url);
const optionsSourcePath = new URL('../src/options.js', import.meta.url);

test('options html includes monitor schedule controls', async () => {
  const html = await readFile(optionsHtmlPath, 'utf8');

  assert.match(html, /id="monitorScheduleEnabled"/);
  assert.match(html, /id="monitorStartTime"/);
  assert.match(html, /id="monitorEndTime"/);
  assert.match(html, /仅在指定时段监听/);
  assert.match(html, /支持跨天，例如 22:00 - 06:00/);
});

test('options source loads and saves monitor schedule settings', async () => {
  const source = await readFile(optionsSourcePath, 'utf8');

  assert.match(source, /monitorScheduleEnabled:\s*false,/);
  assert.match(source, /monitorStartTime:\s*'08:00',/);
  assert.match(source, /monitorEndTime:\s*'19:00',/);
  assert.match(source, /const monitorScheduleEnabledInput = document\.querySelector\('#monitorScheduleEnabled'\);/);
  assert.match(source, /const monitorStartTimeInput = document\.querySelector\('#monitorStartTime'\);/);
  assert.match(source, /const monitorEndTimeInput = document\.querySelector\('#monitorEndTime'\);/);
  assert.match(source, /monitorScheduleEnabledInput\.checked = Boolean\(settings\.monitorScheduleEnabled\);/);
  assert.match(source, /monitorStartTimeInput\.value = settings\.monitorStartTime \|\| '08:00';/);
  assert.match(source, /monitorEndTimeInput\.value = settings\.monitorEndTime \|\| '19:00';/);
  assert.match(source, /monitorScheduleEnabled: monitorScheduleEnabledInput\.checked,/);
  assert.match(source, /monitorStartTime: monitorStartTimeInput\.value \|\| STORAGE_DEFAULTS\.monitorStartTime,/);
  assert.match(source, /monitorEndTime: monitorEndTimeInput\.value \|\| STORAGE_DEFAULTS\.monitorEndTime,/);
});
