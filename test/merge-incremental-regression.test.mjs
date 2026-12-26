import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeContactImport } from '../src/chat/contacts.js';
const message = (timestamp, text = 'new') => ({ sender: 'them', text, timestamp, file: 'QQ.json' });
const old = () => ({
  id: 'c',
  self: 'me',
  target: 'them',
  messages: [message('2026-03-01 10:00', 'old')],
  timelineAnalysis: {
    '2026-03-01': { summary: 'March 1' },
    '2026-03-02': { summary: 'March 2' },
    '2026-03-03': { summary: 'March 3' }
  },
  timelineAnalysisUpdatedAt: 12,
  profileSummary: [
    { field: 'daily', value: '习惯带饭', quote: '我经常带饭' },
    { field: 'city', value: '郑州', quote: '', manual: true }
  ],
  profileSummaryUpdatedAt: 11
});
const merge = (previous, messages) => mergeContactImport([previous], { self: 'me', target: 'them', messages }).contact;
test('new local wall-time messages invalidate only their dates and keep all profile facts', () => {
  const before = old(),
    after = merge(before, [message('2026/3/2 18:30:00')]);
  assert.deepEqual(Object.keys(after.timelineAnalysis), ['2026-03-01', '2026-03-03']);
  assert.deepEqual(after.profileSummary, before.profileSummary);
  assert.equal(after.profileSummaryUpdatedAt, 11);
  assert.equal(after.profileNeedsRefresh, true);
  assert.equal(before.timelineAnalysis['2026-03-02'].summary, 'March 2');
});
test('epoch seconds, milliseconds and zoned timestamps invalidate China calendar day', () => {
  for (const timestamp of [
    Date.parse('2026-03-01T20:00:00Z') / 1000,
    String(Date.parse('2026-03-01T20:00:00Z')),
    '2026-03-01T20:00:00Z'
  ]) {
    const after = merge(old(), [message(timestamp)]);
    assert.deepEqual(Object.keys(after.timelineAnalysis), ['2026-03-01', '2026-03-03'], String(timestamp));
  }
});
test('repeated import keeps cached summaries and does not request profile refresh', () => {
  const before = old(),
    after = merge(before, before.messages);
  assert.deepEqual(after.timelineAnalysis, before.timelineAnalysis);
  assert.equal(after.timelineAnalysisUpdatedAt, 12);
  assert.equal(after.profileNeedsRefresh, undefined);
});
test('different new dates invalidate their summaries together, unknown dates do not clear unrelated cache', () => {
  const after = merge(old(), [message('2026-03-01 11:00'), message('2026-03-03 11:00'), message('unknown')]);
  assert.deepEqual(Object.keys(after.timelineAnalysis), ['2026-03-02']);
});
