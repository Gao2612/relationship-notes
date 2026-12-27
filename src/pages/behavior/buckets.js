// 趋势图的数据：把每日时间线按日 / 月 / 年分组。
// 日 = 当天规则层指数；月、年 = 把该时段各日信号相加后整体评分（不是日指数平均），对方无回合的时段不评分。
import { shiftMonth } from './calendar.js';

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

/** 图表范围取“最近 12 个月”时的取值；其余取值是具体年份。 */
export const RECENT = 'recent';
const RECENT_MONTHS = 12,
  /** 记录很短时也至少显示半年，图上才看得出疏密。 */
  MIN_MONTHS = 6;

/**
 * 最近 12 个月的月份键（升序），止于最后一个有记录的月份。
 * 开始记录之前的月份不算缺口，所以不足 12 个月时从第一个有记录的月份起。
 */
export function recentMonths(days) {
  if (!days.length) return [];
  const last = days.at(-1).date.slice(0, 7),
    first = days[0].date.slice(0, 7),
    months = [];
  for (let month = last; months.length < RECENT_MONTHS; month = shiftMonth(month, -1)) {
    if (month < first && months.length >= MIN_MONTHS) break;
    months.unshift(month);
  }
  return months;
}

/** 图表范围内的有记录日。 */
export function daysInRange(days, range) {
  if (range !== RECENT) return days.filter(day => day.date.startsWith(range));
  const [first] = recentMonths(days);
  return days.filter(day => day.date >= first);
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
 * granularity 为 day / month 时取 range（RECENT 或某一年），为 year 时覆盖全部年份。
 * until（YYYY-MM）之后的月份还没到，不列出，也就不会被当成缺口。
 */
export function buildBuckets(E, days, { granularity, range, until = '9999-12' }) {
  if (granularity === 'day') return daysInRange(days, range).map(day => bucketOf(day.date, [day], day.affinityScore));
  const months = () =>
    range === RECENT
      ? recentMonths(days).map(month => [month, month])
      : Array.from({ length: 12 }, (_, index) => [
          index + 1 + ' 月',
          range + '-' + String(index + 1).padStart(2, '0')
        ]).filter(([, month]) => month <= until || days.some(day => day.date.startsWith(month)));
  const groups =
    granularity === 'year'
      ? recordedYears(days)
          .reverse()
          .map(value => [value + ' 年', value])
      : months();
  return groups.map(([label, prefix]) => {
    const members = days.filter(day => day.date.startsWith(prefix));
    return bucketOf(label, members, mergedIndex(E, members));
  });
}
