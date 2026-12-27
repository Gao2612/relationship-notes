import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../engine.js';
import { message } from '../../../test/support/app.mjs';
import { RECENT, buildBuckets, daysInRange, mergedIndex, recentMonths, recordedYears } from './buckets.js';
import { monthCells, shiftMonth } from './calendar.js';

const pair = (day, reply = '我今天去爬山了，你呢？') => [
  message('我', '在忙吗？', day + ' 09:00'),
  message('对方', reply, day + ' 09:05')
];
const { days } = E.analyzeDailyTimeline(
  [
    ...pair('2025-12-31'),
    ...pair('2026-01-02'),
    ...pair('2026-01-20', '不要再联系我'),
    message('我', '早安', '2026-03-01 08:00')
  ],
  '我',
  '对方'
);

test('daily buckets are the recorded days of one year', () => {
  const buckets = buildBuckets(E, days, { granularity: 'day', range: '2026' });
  assert.deepEqual(
    buckets.map(bucket => bucket.label),
    ['2026-01-02', '2026-01-20', '2026-03-01']
  );
  assert.equal(buckets[0].averageAffinity, days[1].affinityScore);
  assert.equal(buckets[2].averageAffinity, null, '对方没有回合的日子不评分');
  assert.equal(buckets[2].recorded, true);
});

test('months always show the whole year; a month without records is a gap, not a low score', () => {
  const buckets = buildBuckets(E, days, { granularity: 'month', range: '2026' });
  assert.equal(buckets.length, 12);
  assert.deepEqual([buckets[0].self, buckets[0].target, buckets[0].messages, buckets[0].scoreDays], [2, 2, 4, 2]);
  assert.deepEqual([buckets[1].recorded, buckets[1].averageAffinity], [false, null]);
  assert.deepEqual([buckets[2].recorded, buckets[2].averageAffinity], [true, null]);
});

test('the recent range spans year boundaries and ends at the last recorded month', () => {
  assert.deepEqual(recentMonths(days), ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03']);
  const buckets = buildBuckets(E, days, { granularity: 'month', range: RECENT });
  assert.deepEqual(
    buckets.map(bucket => bucket.messages),
    [0, 0, 2, 4, 0, 1]
  );
  assert.equal(daysInRange(days, RECENT).length, 4);
  const long = [{ date: '2024-01-05' }, { date: '2024-12-31' }, { date: '2025-02-01' }];
  assert.equal(recentMonths(long).length, 12);
  assert.equal(recentMonths(long)[0], '2024-03');
  assert.deepEqual(daysInRange(long, RECENT), long.slice(1));
  assert.deepEqual([recentMonths([]), daysInRange([], RECENT)], [[], []]);
});

test('months that have not come yet are not listed as gaps', () => {
  const months = until => buildBuckets(E, days, { granularity: 'month', range: '2026', until }).length;
  assert.equal(months('2026-05'), 5);
  assert.equal(months('2026-02'), 3, '有记录的月份始终保留');
  assert.equal(months('2027-01'), 12);
});

test('longer periods merge the daily signals instead of averaging daily scores', () => {
  const [year2025, year2026] = buildBuckets(E, days, { granularity: 'year', range: '2026' });
  assert.equal(year2025.label, '2025 年');
  assert.equal(year2026.averageAffinity, mergedIndex(E, days.slice(1)));
  assert.equal(year2026.averageAffinity, E.scoreMergedPeriods(days.slice(1).map(day => day.v3Signals)).index);
  assert.equal(mergedIndex(E, []), null);
  assert.deepEqual(recordedYears(days), ['2026', '2025']);
});

test('the calendar pads to Sunday and moves across years', () => {
  const cells = monthCells('2026-02');
  assert.equal(cells.indexOf('2026-02-01'), 0);
  assert.equal(cells.length, 28);
  assert.equal(monthCells('2026-08').indexOf('2026-08-01'), 6);
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
});
