// 趋势图的数据：把每日时间线按日 / 月 / 年分组。
// 日 = 当天规则层指数；月、年 = 把该时段各日信号相加后整体评分（不是日指数平均），对方无回合的时段不评分。

const sum = (days, key) => days.reduce((total, day) => total + (day[key] || 0), 0);

function bucketOf(label, days, averageAffinity) {
  const messages = days.reduce((total, day) => total + day.messages.length, 0);
  return {
    label,
    days,
    self: sum(days, 'selfMessages'),
    target: sum(days, 'targetMessages'),
    turns: sum(days, 'targetTurns'),
    messages,
    scoreDays: days.filter(day => day.affinityScore !== null).length,
    averageAffinity,
    recorded: messages > 0
  };
}

/** 若干天合并后的关系指数；没有可评分的日子时为 null。 */
export function mergedIndex(E, days) {
  const signals = days.map(day => day.v3Signals).filter(Boolean);
  return signals.length ? E.scoreMergedPeriods(signals).index : null;
}

/** 有记录的年份，最近的在前。 */
export const recordedYears = days =>
  [...new Set(days.map(day => day.date.slice(0, 4)))].sort((left, right) => right.localeCompare(left));

/**
 * 生成图表时段。每个时段的 days 是其中有记录的日期（按时间升序）。
 * granularity 为 day / month 时只取 year 这一年，为 year 时覆盖全部年份。
 */
export function buildBuckets(E, days, { granularity, year }) {
  const annual = days.filter(day => day.date.startsWith(year));
  if (granularity === 'day') return annual.map(day => bucketOf(day.date, [day], day.affinityScore));
  const groups =
    granularity === 'year'
      ? recordedYears(days)
          .reverse()
          .map(value => [value + ' 年', value])
      : Array.from({ length: 12 }, (_, index) => [index + 1 + ' 月', year + '-' + String(index + 1).padStart(2, '0')]);
  return groups.map(([label, prefix]) => {
    const members = days.filter(day => day.date.startsWith(prefix));
    return bucketOf(label, members, mergedIndex(E, members));
  });
}
