import test from 'node:test';
import assert from 'node:assert/strict';
import { formatChatDayKey, formatChatTimestamp, scoreBucketState } from './format.js';
import { css } from './styles.js';

test('formats local exported timestamps and converts Unix or zoned timestamps to China time', () => {
  assert.equal(formatChatTimestamp('2026-10-30 05:01:00'), '10/30 05:01');
  assert.equal(formatChatTimestamp('2026-10-30T05:30:00Z'), '10/30 13:30');
  assert.equal(formatChatTimestamp(1793338200), '10/30 13:30');
  assert.deepEqual([1793358084, 1793358386, 1793358405, 1793358420].map(formatChatTimestamp), [
    '10/30 19:01',
    '10/30 19:06',
    '10/30 19:06',
    '10/30 19:07'
  ]);
});

test('groups chat days by China date for local, zoned and Unix timestamps', () => {
  assert.equal(formatChatDayKey('2026-10-30 19:01:24'), '2026-10-30');
  assert.equal(formatChatDayKey('2026-10-30T18:00:00Z'), '2026-10-31');
  assert.equal(formatChatDayKey('2026-10-30T23:30:00-06:00'), '2026-10-31');
  assert.equal(formatChatDayKey(1793358084), '2026-10-30');
  assert.equal(formatChatDayKey(''), '日期未知');
});

test('a period without records is never confused with a recorded low score', () => {
  assert.equal(scoreBucketState({ recorded: false, averageAffinity: null }), 'gap');
  assert.equal(scoreBucketState({ recorded: true, averageAffinity: null }), 'no-score');
  assert.equal(scoreBucketState({ recorded: true, averageAffinity: 21 }), 'low');
  assert.equal(scoreBucketState({ recorded: true, averageAffinity: 71 }), 'scored');
});

test('the base font size follows the display setting everywhere', () => {
  assert.match(css, /\.rnw\{display:block;font-family:[^}]*font-size:var\(--rn-font,13px\)/);
  assert.match(
    css,
    /\.rnw button,\.rnw input,\.rnw select,\.rnw textarea\{font-family:inherit;font-size:var\(--rn-font/
  );
  assert.match(css, /\.rn-session\{[^}]*gap:var\(--rn-gap,14px\)/);
  assert.doesNotMatch(css, /font-size:(?:10|27)px/);
});

test('controls keep a 44px target and long messages wrap', () => {
  assert.match(
    css,
    /\.rnw :where\(button,\[role="button"\]\):not\(\.rn-day\)\{display:inline-flex;align-items:center;min-height:44px;min-width:44px/
  );
  assert.match(css, /\.rn-settings-menu>summary\{[^}]*min-width:44px;min-height:44px/);
  assert.doesNotMatch(css, /\.rnw :where\(#rn-panel \*\)\{min-width:0/, '通用收缩规则不能清零命中区');
  assert.match(
    css,
    /\.rn-session-message-body\{min-width:0;max-width:100%;overflow-wrap:anywhere;word-break:break-word\}/
  );
});

test('the session layout reacts to its container and keeps the tools pane beside the chat', () => {
  assert.match(css, /\.rn-session-shell\{[^}]*container-type:inline-size/);
  for (const [pane, area] of [
    ['list-pane', 'list'],
    ['main', 'main'],
    ['right', 'right']
  ])
    assert.match(css, new RegExp('\\.rn-session-' + pane + '\\{grid-area:' + area + '!important'));
  assert.match(css, /@container rn-session-shell \(max-width: 760px\)[\s\S]*?grid-template-areas:"main right"/);
  assert.match(css, /@container rn-session-shell \(max-width: 420px\)[\s\S]*?grid-template-areas:"main" "right"/);
  assert.doesNotMatch(css, /width:calc\(100vw - 240px\)/);
});

test('days without records are drawn as dashed cells, recorded low days keep a solid border', () => {
  assert.match(css, /\.rn-day-gap\{[^}]*border:1px dashed/);
  assert.match(css, /\.rn-day\[data-level="0"\]\{border-color:/);
});
