import test from 'node:test';
import assert from 'node:assert/strict';
import { memoText } from './memo.js';
import { analyzeDailyTimeline, timelineDayCount } from '../analysis/daily-timeline.js';
import * as signals from '../analysis/interaction-signals.js';

test('memoText caches strings, passes other values through, and stays bounded', () => {
  let calls = 0;
  const upper = memoText(text => (calls++, String(text).toUpperCase()), 2);
  assert.equal(upper('a'), 'A');
  assert.equal(upper('a'), 'A');
  assert.equal(calls, 1);
  assert.equal(upper(undefined), 'UNDEFINED');
  assert.equal(upper(undefined), 'UNDEFINED');
  assert.equal(calls, 3, 'non-strings are never cached');
  upper('b');
  upper('c'); // limit reached: cache is reset, still correct
  assert.equal(upper('a'), 'A');
});

test('cached text signals return the same answers on repeat calls', () => {
  const samples = [
    '你好吗',
    '喜欢你',
    '别再联系我',
    '随便你',
    '我今天吃了面',
    '嗯',
    '好的',
    '我只是说说',
    '谢谢你一直陪我'
  ];
  for (const name of [
    'question',
    'positiveSignal',
    'negative',
    'boundary',
    'conflict',
    'sharing',
    'lowContent',
    'perfunctory',
    'appeasement'
  ])
    for (const text of samples) assert.deepEqual(signals[name](text), signals[name](text), name + ' ' + text);
  assert(Object.isFrozen(signals.positiveSignal('喜欢你')), 'shared signal objects are read-only');
});

const message = (i, sender, extra = {}) => ({
  id: 'm' + i,
  sender,
  text: i % 2 ? '你今天怎么样？' : '我今天去爬山了',
  timestamp: '2024-01-0' + (1 + (i % 5)) + ' 10:0' + (i % 10) + ':00',
  ...extra
});

test('daily timeline cache is keyed by speakers and corrections, not just the message array', () => {
  const messages = Array.from({ length: 20 }, (_, i) => message(i, i % 2 ? '小禾' : '我'));
  const first = analyzeDailyTimeline(messages, '我', '小禾', []);
  assert.equal(analyzeDailyTimeline(messages, '我', '小禾'), first, 'same inputs reuse the result');
  const swapped = analyzeDailyTimeline(messages, '小禾', '我', []);
  assert.notEqual(swapped, first);
  assert.deepEqual(swapped, analyzeDailyTimeline(messages.slice(), '小禾', '我', []));
  const corrections = [{ key: 'x', kind: 'question', excluded: true }];
  assert.notEqual(analyzeDailyTimeline(messages, '我', '小禾', corrections), first);
});

test('timelineDayCount single-source shortcut matches per-source counting', () => {
  const wechat = Array.from({ length: 10 }, (_, i) => message(i, i % 2 ? '小禾' : '我', { file: 'wechat.txt' }));
  const qq = Array.from({ length: 6 }, (_, i) => message(100 + i, i % 2 ? '小禾' : '我', { file: 'QQ.txt' }));
  const days = list => analyzeDailyTimeline(list.slice(), '我', '小禾', []).days.length;
  assert.equal(timelineDayCount(wechat, '我', '小禾', []), days(wechat));
  assert.equal(timelineDayCount(qq, '我', '小禾', []), days(qq));
  assert.equal(timelineDayCount([...wechat, ...qq], '我', '小禾', []), days(wechat) + days(qq));
  assert.equal(timelineDayCount([], '我', '小禾', []), 0);
});
