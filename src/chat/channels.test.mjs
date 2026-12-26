import test from 'node:test';
import assert from 'node:assert/strict';
import { messageChannel, summaryKey, withoutSummariesOf } from './channels.js';

test('messages are QQ when the file or source says so, otherwise WeChat', () => {
  assert.equal(messageChannel({ file: 'QQ聊天.txt' }), 'qq');
  assert.equal(messageChannel({ source: 'qq-export' }), 'qq');
  assert.equal(messageChannel({ file: '微信.json' }), 'wechat');
  assert.equal(messageChannel({ source: 'manual' }), 'wechat');
  assert.equal(messageChannel(null), 'wechat');
});

test('new messages invalidate only the summaries of their own day and channel', () => {
  const summaries = {
    [summaryKey('2026-11-01', 'qq')]: 'qq-1',
    [summaryKey('2026-11-01', 'wechat')]: 'wx-1',
    [summaryKey('2026-11-02', 'qq')]: 'qq-2',
    '2026-11-01': 'legacy-1',
    '2026-11-02': 'legacy-2'
  };
  const left = withoutSummariesOf(summaries, [
    { file: 'QQ.txt', timestamp: '2026-11-01 08:00' },
    { file: 'QQ.txt', timestamp: '无法识别' }
  ]);
  // 早期不分来源的总结无法判断归属，当天一并作废。
  assert.deepEqual(Object.values(left), ['wx-1', 'qq-2', 'legacy-2']);
  // 带时区的时间按中国日期归属。
  assert.deepEqual(withoutSummariesOf({ '2026-11-02#wechat': 1 }, [{ timestamp: '2026-11-01T18:00:00Z' }]), {});
  assert.deepEqual(withoutSummariesOf(undefined, []), {});
});
