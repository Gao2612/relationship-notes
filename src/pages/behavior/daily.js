// 「每日历程」页：首屏是趋势图与关键数字，占比、数据表和日历收在“展开更多分析”里。
import { formatChatDayKey } from '../../ui/format.js';
import { RECENT, buildBuckets, daysInRange, mergedIndex, recentMonths, recordedYears } from './buckets.js';
import { createCalendar } from './calendar.js';
import { createCharts } from './charts.js';
import { createDayDetail } from './day-detail.js';

const GRANULARITIES = [
  ['day', '日'],
  ['month', '月'],
  ['year', '年']
];
const PERIOD_LABEL = { day: '每日', month: '每月', year: '每年' };
const TREND_NOTE = {
  day: '每日关系指数（规则层）；对方当天没有回合时不评分；缺口=无记录，不代表分数下降',
  month: '把当月各日信号相加后整体评分（不是日指数平均）；缺口=无记录或未评分，不代表分数下降',
  year: '把当年各日信号相加后整体评分；缺口=无记录或未评分，不代表分数下降'
};

export function createDailyPage(app) {
  const { React, h, E } = app,
    { box, button, muted, select } = app.ui;
  const charts = createCharts(app),
    calendar = createCalendar(app),
    dayDetail = createDayDetail(app);

  /** 页内状态由上层页面持有：切到其他标签再回来时保留所选日期与粒度。 */
  function useDailyState({ contact, timeline, behaviorDate }) {
    const latest = behaviorDate || timeline?.days.at(-1)?.date || formatChatDayKey(Date.now());
    const [granularity, setGranularity] = React.useState('month'),
      [moreOpen, setMoreOpen] = React.useState(false),
      [selectedDate, setSelectedDate] = React.useState(latest),
      [month, setMonth] = React.useState(latest.slice(0, 7)),
      [range, setRange] = React.useState(RECENT),
      calendarRef = React.useRef(null);
    React.useEffect(() => {
      if (!contact) return;
      setSelectedDate(latest);
      setMonth(latest.slice(0, 7));
      // 从其他页面带着日期过来，而它早于最近 12 个月时，切到那一年。
      const recorded = timeline?.days || [];
      setRange(recorded.length && latest.slice(0, 7) < recentMonths(recorded)[0] ? latest.slice(0, 4) : RECENT);
    }, [contact?.id, latest]);
    return {
      granularity,
      setGranularity,
      moreOpen,
      setMoreOpen,
      selectedDate,
      setSelectedDate,
      month,
      setMonth,
      range,
      setRange,
      calendarRef
    };
  }

  function DailyPage({ s, contact, timeline, state }) {
    const { days } = timeline,
      { granularity } = state,
      { self, target } = contact;
    const years = recordedYears(days),
      range = years.includes(state.range) ? state.range : RECENT,
      shown = granularity === 'year' ? days : daysInRange(days, range),
      buckets = buildBuckets(E, days, { granularity, range, until: formatChatDayKey(Date.now()).slice(0, 7) }),
      scope = granularity === 'year' ? '全部年份' : range === RECENT ? '最近 12 个月' : range + ' 年',
      period = PERIOD_LABEL[granularity],
      scopeIndex = mergedIndex(E, shown);

    /** 点图表或表格里的时段：展开日历并定位到该时段的第一个有记录日。 */
    const selectBucket = bucket => {
      const date = bucket.days[0]?.date;
      if (!date) return;
      state.setMoreOpen(true);
      state.setSelectedDate(date);
      state.setMonth(date.slice(0, 7));
      requestAnimationFrame(() => state.calendarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    };
    const view = { buckets, granularity, title: scope + period, scope, self, target, onSelect: selectBucket };
    const [shareGraphic, shareLegend] = charts.shareChart(view);

    return h(
      'div',
      null,
      box(
        '关系指数与互动趋势',
        h(
          'div',
          { className: 'rn-annual-head' },
          muted(
            [
              shown.length ? `${shown[0].date} 至 ${shown.at(-1).date}` : '暂无带日期的记录',
              `${shown.filter(day => day.affinityScore !== null).length} 天已评分（对方有回合）`
            ].join(' · ')
          ),
          h(
            'div',
            { className: 'rn-annual-controls' },
            h(
              'div',
              { className: 'rn-annual-granularity', 'aria-label': '图表时间粒度' },
              ...GRANULARITIES.map(([key, label]) =>
                button(label, () => state.setGranularity(key), { key, 'aria-pressed': granularity === key })
              )
            ),
            granularity !== 'year' &&
              select(
                '范围',
                range,
                [[RECENT, '最近 12 个月'], ...years.map(value => [value, value + ' 年'])],
                state.setRange
              )
          )
        ),
        h(
          'div',
          { className: 'rn-metrics rn-annual-figures' },
          ...[
            [shown.length + ' 天', '有记录日'],
            [shown.reduce((sum, day) => sum + day.messages.length, 0).toLocaleString() + ' 条', '双方消息'],
            [scopeIndex === null ? '未评分' : scopeIndex + ' / 100', '关系指数（' + scope + '）'],
            [buckets.filter(bucket => bucket.averageAffinity === null).length + ' 个', '无记录或未评分的时段']
          ].map(([value, label]) =>
            h(
              'div',
              { className: 'rn-metric', key: label },
              h('span', { className: 'rn-muted' }, label),
              h('strong', null, value)
            )
          )
        ),
        h(
          'div',
          { className: 'rn-annual-top' },
          h(
            'section',
            { className: 'rn-annual-card rn-annual-trend' },
            h('h3', null, period + '关系指数（v3）趋势'),
            muted(TREND_NOTE[granularity]),
            buckets.some(bucket => bucket.averageAffinity !== null)
              ? charts.scoreChart(view)
              : muted('当前范围暂无已评分时段（对方没有回合）。'),
            charts.scoreLegend()
          ),
          h(
            'section',
            { className: 'rn-annual-card' },
            h('h3', null, period + '双方消息量'),
            muted('双方各发出多少条消息；点柱子可查看那段时间的日历'),
            charts.messageChart(view),
            charts.messageLegend(view)
          )
        ),
        h(
          'details',
          { className: 'rn-more', open: state.moreOpen, onToggle: e => state.setMoreOpen(e.currentTarget.open) },
          h('summary', null, '展开更多分析（消息占比 · 完整数据表 · 每日日历）'),
          h(
            'div',
            { className: 'rn-annual-grid' },
            h(
              'section',
              { className: 'rn-annual-card rn-annual-pie-card' },
              h('h3', null, '当前范围消息占比'),
              shareGraphic,
              shareLegend
            ),
            charts.dataTable(view)
          ),
          h(
            'div',
            { className: 'rn-calendar-detail-layout' },
            calendar({
              days,
              month: state.month,
              onMonth: state.setMonth,
              selectedDate: state.selectedDate,
              onSelect: state.setSelectedDate,
              ref: state.calendarRef
            }),
            h(
              'aside',
              { className: 'rn-calendar-detail-panel' },
              dayDetail({ s, contact, day: days.find(day => day.date === state.selectedDate) })
            )
          )
        )
      )
    );
  }

  return { useDailyState, DailyPage };
}
