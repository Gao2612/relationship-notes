// 「记录与评分」页（关系指数、每日历程、互动评分、打分依据、复盘、记录列表、评分规则）
// 从 workspace.js 拆出。deps() 在渲染时取 createPlugin / apply 中的共享工具与状态（见 workspace.js 中的调用处）。
import {
  EVIDENCE_FILTERS,
  EVIDENCE_PAGE_SIZE,
  EVIDENCE_SEARCH_DELAY,
  buildEvidenceView,
  createDebounced,
  orderLabel
} from '../evidence-list.js';
import { channelOf, cleanTimelineDisplayText, formatChatDayKey, scoreBucketState } from '../workspace-format.js';

export function createBehaviorPage(deps) {
  return function Behavior({ contact, tab, s }) {
    const {
      E,
      InteractionEvidence,
      PeriodReviewView,
      React,
      RelationshipInsightView,
      ScoringBasisView,
      ScoringRulesView,
      analyzeTimeline,
      box,
      button,
      cancelAffinity,
      empty,
      h,
      muted,
      nav,
      runAffinity,
      select,
      set,
      showEvidence,
      source,
      store
    } = deps();
    const calendarRef = React.useRef(null);
    const [moreOpen, setMoreOpen] = React.useState(false);
    const [filter, setFilter] = React.useState('all'),
      [evidenceOrder, setEvidenceOrder] = React.useState('desc'),
      [evidenceQuery, setEvidenceQuery] = React.useState(''),
      [evidenceAppliedQuery, setEvidenceAppliedQuery] = React.useState(''),
      [evidencePage, setEvidencePage] = React.useState(1);
    const evidenceSearch = React.useRef(null);
    if (!evidenceSearch.current)
      evidenceSearch.current = createDebounced(value => setEvidenceAppliedQuery(value), EVIDENCE_SEARCH_DELAY);
    React.useEffect(() => () => evidenceSearch.current?.cancel(), []);
    React.useEffect(() => {
      setEvidencePage(1);
    }, [filter, evidenceAppliedQuery, evidenceOrder]);
    const [granularity, setGranularity] = React.useState('month'),
      timeline = React.useMemo(
        () =>
          contact
            ? E.analyzeDailyTimeline(
                contact.messages,
                contact.self,
                contact.target,
                contact.interactionCorrections || []
              )
            : null,
        [contact?.messages, contact?.self, contact?.target, contact?.interactionCorrections]
      ),
      lastDate = timeline?.days.at(-1)?.date || formatChatDayKey(Date.now()),
      [month, setMonth] = React.useState(lastDate.slice(0, 7)),
      [selectedDate, setSelectedDate] = React.useState(lastDate),
      [year, setYear] = React.useState(lastDate.slice(0, 4));
    React.useEffect(() => {
      if (contact) {
        const last = s.behaviorDate || timeline?.days.at(-1)?.date || formatChatDayKey(Date.now());
        setMonth(last.slice(0, 7));
        setSelectedDate(last);
        setYear(last.slice(0, 4));
      }
    }, [contact?.id, lastDate, s.behaviorDate]);
    const a = React.useMemo(
      () => (contact ? E.analyzeConversation(contact.messages, contact.self, contact.target) : null),
      [contact?.messages, contact?.self, contact?.target]
    );
    const media = React.useMemo(
      () =>
        contact
          ? contact.messages.reduce(
              (out, message) => {
                for (const attachment of message.attachments || [])
                  out[attachment.kind] = (out[attachment.kind] || 0) + 1;
                return out;
              },
              { image: 0, video: 0, audio: 0, sticker: 0 }
            )
          : null,
      [contact?.messages]
    );
    if (!contact) return empty();
    const overallIndex = E.analyzePeriodsCached(contact, 'all')[0]?.index ?? null;
    if (tab === 'insight')
      return h(RelationshipInsightView, {
        contact,
        busy: s.affinityBusy === contact.id,
        progress: s.affinityProgress,
        error: s.affinityError,
        modelReady: Boolean(s.provider && s.model),
        onRun: () => runAffinity(contact.id),
        onCancel: cancelAffinity,
        onEvidence: ref => showEvidence(contact.id, ref),
        onConfigure: () => nav('settings', 'general')
      });
    if (tab === 'review')
      return h(PeriodReviewView, {
        contact,
        preferences: s.reviewPreferences?.[contact.id] || {},
        onPreferencesChange: value =>
          set({ reviewPreferences: { ...(store.getSnapshot().reviewPreferences || {}), [contact.id]: value } }),
        onEvidence: ref => showEvidence(contact.id, ref)
      });
    if (tab === 'daily') {
      const [calendarYear, monthNumber] = month.split('-').map(Number);
      const firstWeekday = new Date(Date.UTC(calendarYear, monthNumber - 1, 1)).getUTCDay();
      const daysInMonth = new Date(Date.UTC(calendarYear, monthNumber, 0)).getUTCDate();
      const byDate = new Map(timeline.days.map(day => [day.date, day]));
      const dates = [
        ...Array(firstWeekday).fill(null),
        ...Array.from({ length: daysInMonth }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
      ];
      const shown = byDate.get(selectedDate),
        monthLabel = `${calendarYear} 年 ${monthNumber} 月`,
        storedQq = contact.timelineAnalysis?.[selectedDate + '#qq'],
        storedWechat = contact.timelineAnalysis?.[selectedDate + '#wechat'],
        storedDay =
          storedQq?.version === 4
            ? storedQq
            : storedWechat?.version === 4
              ? storedWechat
              : contact.timelineAnalysis?.[selectedDate],
        aiDay = storedDay?.version === 4 ? storedDay : null;
      const moveMonth = delta => {
        const date = new Date(Date.UTC(calendarYear, monthNumber - 1 + delta, 1));
        setMonth(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`);
      };

      const weekdays = ['日', '一', '二', '三', '四', '五', '六'].map((label, i) =>
        h('div', { className: 'rn-calendar-weekday', key: 'weekday-' + i }, label)
      );
      const dayCells = dates.map((date, i) => {
        if (!date) return h('div', { className: 'rn-calendar-cell empty', key: 'empty-' + i });
        const day = byDate.get(date),
          dayNumber = String(Number(date.slice(-2)));
        const content = day
          ? h(
              'button',
              {
                className: 'rn-day',
                type: 'button',
                'aria-pressed': selectedDate === date,
                'data-level': day.activityScore >= 70 ? '2' : day.activityScore >= 35 ? '1' : '0',
                'aria-label': `${date}，${day.messages.length} 条消息，活跃度 ${day.activityScore}，${day.affinityScore !== null ? '关系指数 ' + day.affinityScore : '未评分（对方无回合）'}`,
                onClick: () => setSelectedDate(date)
              },
              h('strong', null, dayNumber),
              h('span', { className: 'rn-day-count' }, `${day.messages.length} 条 · 活跃 ${day.activityScore}`),
              h(
                'span',
                { className: 'rn-day-affinity' },
                day.affinityScore !== null ? `指数 ${day.affinityScore}` : '未评分'
              )
            )
          : h('span', { className: 'rn-day-gap', title: date + ' 当天无记录（缺口），不代表分数下降' }, dayNumber);
        return h('div', { className: 'rn-calendar-cell', key: date }, content);
      });
      const recognizedRange = timeline.days.length
        ? `${timeline.days[0].date} 至 ${timeline.days.at(-1).date}`
        : '暂无可识别日期';
      const yearOptions = [...new Set(timeline.days.map(day => day.date.slice(0, 4)))].sort((left, right) =>
          right.localeCompare(left)
        ),
        chartYear = yearOptions.includes(year) ? year : yearOptions[0] || lastDate.slice(0, 4),
        annualDays = timeline.days.filter(day => day.date.startsWith(chartYear));
      // 关系分析 v3：日 = 当天规则层指数；月、年 = 把该时段各日信号相加后整体评分（不是日指数平均），对方无回合的时段不评分。
      const mergedIndex = list => {
        const rows = list.filter(day => day.v3Signals);
        if (!rows.length) return null;
        return E.scoreMergedPeriods(rows.map(day => day.v3Signals)).index;
      };
      const makeBucket = label => ({
        label,
        self: 0,
        target: 0,
        messages: 0,
        scoreTotal: 0,
        scoreDays: 0,
        averageAffinity: null,
        recorded: false
      });
      const dailyBuckets = annualDays.map(day => {
        const bucket = makeBucket(day.date);
        bucket.self = day.selfMessages;
        bucket.target = day.targetMessages;
        bucket.messages = day.messages.length;
        bucket.turns = day.targetTurns || 0;
        if (day.affinityScore !== null) {
          bucket.scoreDays = 1;
          bucket.averageAffinity = day.affinityScore;
        }
        bucket.recorded = bucket.messages > 0;
        return bucket;
      });
      const monthlyBuckets = Array.from({ length: 12 }, (_, index) => makeBucket(String(index + 1) + ' 月'));
      for (const day of annualDays) {
        const bucket = monthlyBuckets[Number(day.date.slice(5, 7)) - 1];
        bucket.self += day.selfMessages;
        bucket.target += day.targetMessages;
        bucket.messages += day.messages.length;
        bucket.turns = (bucket.turns || 0) + (day.targetTurns || 0);
        (bucket.days || (bucket.days = [])).push(day);
        if (day.affinityScore !== null) bucket.scoreDays++;
      }
      for (const bucket of monthlyBuckets) {
        bucket.recorded = bucket.messages > 0;
        bucket.averageAffinity = bucket.days ? mergedIndex(bucket.days) : null;
      }
      const yearlyBuckets = yearOptions
        .slice()
        .sort()
        .map(value => ({ bucket: makeBucket(value + ' 年'), year: value }));
      for (const { bucket, year: bucketYear } of yearlyBuckets)
        for (const day of timeline.days.filter(item => item.date.startsWith(bucketYear))) {
          bucket.self += day.selfMessages;
          bucket.target += day.targetMessages;
          bucket.messages += day.messages.length;
          bucket.turns = (bucket.turns || 0) + (day.targetTurns || 0);
          (bucket.days || (bucket.days = [])).push(day);
          if (day.affinityScore !== null) bucket.scoreDays++;
        }
      for (const { bucket } of yearlyBuckets) bucket.recorded = bucket.messages > 0;
      for (const { bucket } of yearlyBuckets) bucket.averageAffinity = bucket.days ? mergedIndex(bucket.days) : null;
      const buckets =
          granularity === 'day'
            ? dailyBuckets
            : granularity === 'year'
              ? yearlyBuckets.map(item => item.bucket)
              : monthlyBuckets,
        scopeLabel = granularity === 'year' ? '全部年份' : chartYear + ' 年',
        periodLabel = granularity === 'day' ? '每日' : granularity === 'year' ? '每年' : '每月';
      const selectBucket = bucket => {
        const prefix =
          granularity === 'day'
            ? bucket.label
            : granularity === 'year'
              ? bucket.label.slice(0, 4)
              : chartYear + '-' + String(parseInt(bucket.label, 10)).padStart(2, '0');
        const date = timeline.days.find(day => day.date.startsWith(prefix))?.date;
        if (!date) return;
        setMoreOpen(true);
        setSelectedDate(date);
        setMonth(date.slice(0, 7));
        requestAnimationFrame(() => calendarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      };
      const bucketActions = bucket => ({
        tabIndex: bucket.messages ? 0 : undefined,
        role: bucket.messages ? 'button' : undefined,
        'aria-label': bucket.label + '，' + bucket.messages + ' 条消息，查看日历',
        style: { cursor: bucket.messages ? 'pointer' : 'default' },
        onClick: () => selectBucket(bucket),
        onKeyDown: event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            selectBucket(bucket);
          }
        }
      });
      const yearSelectOptions = (yearOptions.length ? yearOptions : [chartYear]).map(value => [value, value + ' 年']);
      const chartLeft = 48,
        chartRight = 704,
        chartWidth = chartRight - chartLeft,
        chartX = index =>
          chartLeft + (buckets.length <= 1 ? chartWidth / 2 : (index * chartWidth) / (buckets.length - 1)),
        scoreSegments = [];
      let scoreSegment = [];
      const scoreValues = buckets.map(bucket => bucket.averageAffinity).filter(value => typeof value === 'number'),
        scoreLow = scoreValues.length ? Math.max(0, Math.floor((Math.min(...scoreValues) - 4) / 10) * 10) : 0,
        scoreHigh = scoreValues.length ? Math.min(100, Math.ceil((Math.max(...scoreValues) + 4) / 10) * 10) : 100,
        scoreSpan = Math.max(10, scoreHigh - scoreLow),
        scoreY = value => 30 + ((scoreHigh - value) * 210) / scoreSpan;
      for (let index = 0; index < buckets.length; index++) {
        const value = buckets[index].averageAffinity;
        if (value === null) {
          if (scoreSegment.length) scoreSegments.push(scoreSegment);
          scoreSegment = [];
        } else scoreSegment.push({ index, value });
      }
      if (scoreSegment.length) scoreSegments.push(scoreSegment);
      const scoreGrid = [scoreLow, Math.round((scoreLow + scoreHigh) / 2), scoreHigh].map(value =>
        h(
          'g',
          { key: 'score-grid-' + value },
          h('line', { x1: 46, y1: scoreY(value), x2: 704, y2: scoreY(value), stroke: '#e7ece8' }),
          h('text', { x: 34, y: scoreY(value) + 5, textAnchor: 'end' }, value)
        )
      );
      const scorePaths = scoreSegments
        .filter(segment => segment.length > 1)
        .map((segment, index) =>
          h('path', {
            key: 'score-line-' + index,
            d: segment
              .map((point, position) => (position ? 'L' : 'M') + chartX(point.index) + ' ' + scoreY(point.value))
              .join(' '),
            fill: 'none',
            stroke: 'var(--rn-chart-line,#68aa70)',
            strokeWidth: 3,
            strokeLinecap: 'round',
            strokeLinejoin: 'round'
          })
        );
      const scorePoints = buckets
        .map((bucket, index) =>
          bucket.averageAffinity === null
            ? null
            : h(
                'circle',
                {
                  key: 'score-point-' + index,
                  ...bucketActions(bucket),
                  cx: chartX(index),
                  cy: scoreY(bucket.averageAffinity),
                  r: granularity === 'day' ? 2.2 : 4,
                  fill: 'var(--rn-chart-line,#68aa70)'
                },
                h(
                  'title',
                  null,
                  bucket.label +
                    '：关系指数 ' +
                    bucket.averageAffinity +
                    (bucket.scoreDays > 1 ? ' · ' + bucket.scoreDays + ' 个已评分日' : '') +
                    (bucket.turns ? ' · 对方 ' + bucket.turns + ' 个回合' : '')
                )
              )
        )
        .filter(Boolean);
      const labelStep = Math.max(1, Math.ceil(buckets.length / (granularity === 'day' ? 7 : 10))),
        labelIndexes = buckets
          .map((_, index) => index)
          .filter(
            index => granularity === 'month' || index === 0 || index === buckets.length - 1 || index % labelStep === 0
          ),
        axisLabel = label =>
          granularity === 'day'
            ? Number(label.slice(5, 7)) + '/' + Number(label.slice(8, 10))
            : label.replace(' 月', '').replace(' 年', '');
      const scoreLabels = labelIndexes.map(index =>
        h(
          'text',
          { key: 'score-label-' + index, x: chartX(index), y: 278, textAnchor: 'middle' },
          axisLabel(buckets[index].label)
        )
      );
      const scoreValueLabels = buckets
        .map((b, i) =>
          b.averageAffinity === null || (granularity === 'day' && !labelIndexes.includes(i))
            ? null
            : h(
                'text',
                {
                  key: 'score-value-' + i,
                  x: chartX(i),
                  y: scoreY(b.averageAffinity) - 9,
                  textAnchor: 'middle',
                  fontSize: granularity === 'day' ? 10 : 11,
                  fontWeight: 600,
                  fill: 'var(--rn-chart-text,#3f5f45)'
                },
                b.averageAffinity
              )
        )
        .filter(Boolean);
      const gapIndexes = buckets
          .map((bucket, index) => (bucket.averageAffinity === null ? index : -1))
          .filter(index => index >= 0),
        gapMarkers = gapIndexes.map(index =>
          h(
            'g',
            { key: 'score-gap-' + index },
            h(
              'circle',
              {
                cx: chartX(index),
                cy: 290,
                r: 3.6,
                fill: 'var(--rn-bg,#fff)',
                stroke: '#9db3a4',
                strokeWidth: 1.4,
                strokeDasharray: '2 2'
              },
              h(
                'title',
                null,
                buckets[index].label +
                  '：' +
                  (scoreBucketState(buckets[index]) === 'gap'
                    ? '无记录（缺口），不代表分数下降'
                    : '有记录，但对方没有回合，未评分')
              )
            )
          )
        ),
        scoreStats = scoreValues.length ? Math.min(...scoreValues) + '–' + Math.max(...scoreValues) : '暂无',
        scoreSummary =
          '共 ' +
          buckets.length +
          ' 个时段，已评分 ' +
          (buckets.length - gapIndexes.length) +
          ' 个、关系指数 ' +
          scoreStats +
          '，' +
          gapIndexes.length +
          ' 个无记录或未评分（缺口不代表分数下降）';
      const scoreGraphic = h(
        'svg',
        {
          className: 'rn-annual-chart',
          viewBox: '0 0 720 300',
          role: 'img',
          'aria-labelledby': 'rn-score-chart-title rn-score-chart-desc',
          'aria-label': scopeLabel + periodLabel + '关系指数趋势：' + scoreSummary
        },
        h('title', { id: 'rn-score-chart-title' }, scopeLabel + periodLabel + '关系指数（v3）趋势'),
        h('desc', { id: 'rn-score-chart-desc' }, scoreSummary),
        ...scoreGrid,
        ...scorePaths,
        ...scoreValueLabels,
        ...scorePoints,
        ...gapMarkers,
        ...scoreLabels
      );
      const scoreLegend = h(
        'div',
        { className: 'rn-annual-note' },
        h(
          'span',
          null,
          h('i', { className: 'rn-annual-swatch', style: { background: 'var(--rn-chart-line,#68aa70)' } }),
          '实心点与实线：已评分时段的关系指数，低分同样是实线'
        ),
        h(
          'span',
          null,
          h('i', {
            className: 'rn-annual-swatch',
            style: { background: 'var(--rn-bg)', border: '1px dashed #9db3a4' }
          }),
          '空心点：无记录或未评分'
        ),
        h('span', null, '缺口 = 该时段没有聊天记录，不代表分数下降。')
      );
      const barMax = Math.max(1, ...buckets.map(bucket => Math.max(bucket.self, bucket.target))),
        barTop = 30,
        barHeight = 210,
        barBottom = barTop + barHeight,
        barTicks = [...new Set([0, Math.round(barMax / 2), barMax])],
        slot = buckets.length > 1 ? chartWidth / (buckets.length - 1) : chartWidth,
        barWidth = Math.max(2, Math.min(16, slot * 0.34));
      const barGrid = barTicks.map(value => {
        const y = barBottom - (value / barMax) * barHeight;
        return h(
          'g',
          { key: 'bar-grid-' + value },
          h('line', { x1: 38, y1: y, x2: 706, y2: y, stroke: '#e7ece8' }),
          h('text', { x: 31, y: y + 4, textAnchor: 'end' }, value)
        );
      });
      const barGroups = buckets.map((bucket, index) => {
        const center = chartX(index),
          selfHeight = (bucket.self / barMax) * barHeight,
          targetHeight = (bucket.target / barMax) * barHeight;
        return h(
          'g',
          { key: 'bar-period-' + index, ...bucketActions(bucket) },
          h(
            'rect',
            {
              x: center - barWidth - 1,
              y: barBottom - selfHeight,
              width: barWidth,
              height: selfHeight,
              rx: 2,
              fill: 'var(--rn-chart-self,#8acb8e)'
            },
            h('title', null, bucket.label + ' ' + contact.self + '：' + bucket.self + ' 条')
          ),
          h(
            'rect',
            {
              x: center + 1,
              y: barBottom - targetHeight,
              width: barWidth,
              height: targetHeight,
              rx: 2,
              fill: 'var(--rn-chart-target,#8da3b3)'
            },
            h('title', null, bucket.label + ' ' + contact.target + '：' + bucket.target + ' 条')
          ),
          bucket.self || bucket.target
            ? h(
                'text',
                {
                  x: center - barWidth / 2 - 1,
                  y: barBottom - selfHeight - 4,
                  textAnchor: 'middle',
                  fontSize: 8.5,
                  fill: 'var(--rn-chart-line-strong,#4d8f55)'
                },
                bucket.self
              )
            : null,
          bucket.self || bucket.target
            ? h(
                'text',
                {
                  x: center + barWidth / 2 + 1,
                  y: barBottom - targetHeight - 4,
                  textAnchor: 'middle',
                  fontSize: 8.5,
                  fill: 'var(--rn-chart-target-text,#5b7285)'
                },
                bucket.target
              )
            : null,
          labelIndexes.includes(index) &&
            h('text', { x: center, y: 278, textAnchor: 'middle' }, axisLabel(bucket.label))
        );
      });
      const barGraphic = h(
        'svg',
        {
          className: 'rn-annual-chart',
          viewBox: '0 0 720 300',
          role: 'img',
          'aria-labelledby': 'rn-bar-chart-title rn-bar-chart-desc',
          'aria-label':
            scopeLabel + periodLabel + '双方消息量柱状图：绿色为' + contact.self + '，蓝色为' + contact.target
        },
        h('title', { id: 'rn-bar-chart-title' }, scopeLabel + periodLabel + '双方消息量'),
        h(
          'desc',
          { id: 'rn-bar-chart-desc' },
          '每个时段两根柱，绿色为' + contact.self + '的消息条数，蓝色为' + contact.target + '的消息条数。'
        ),
        ...barGrid,
        ...barGroups
      );
      const selfTotal = buckets.reduce((sum, bucket) => sum + bucket.self, 0),
        targetTotal = buckets.reduce((sum, bucket) => sum + bucket.target, 0),
        shareTotal = selfTotal + targetTotal,
        pieCenterX = 120,
        pieCenterY = 86,
        pieRadius = 62;
      const piePath = (fraction, startAngle) => {
        if (fraction <= 0) return '';
        if (fraction >= 0.999999)
          return (
            'M ' +
            pieCenterX +
            ' ' +
            (pieCenterY - pieRadius) +
            ' A ' +
            pieRadius +
            ' ' +
            pieRadius +
            ' 0 1 1 ' +
            pieCenterX +
            ' ' +
            (pieCenterY + pieRadius) +
            ' A ' +
            pieRadius +
            ' ' +
            pieRadius +
            ' 0 1 1 ' +
            pieCenterX +
            ' ' +
            (pieCenterY - pieRadius) +
            ' Z'
          );
        const endAngle = startAngle + fraction * Math.PI * 2,
          x1 = pieCenterX + pieRadius * Math.cos(startAngle),
          y1 = pieCenterY + pieRadius * Math.sin(startAngle),
          x2 = pieCenterX + pieRadius * Math.cos(endAngle),
          y2 = pieCenterY + pieRadius * Math.sin(endAngle);
        return (
          'M ' +
          pieCenterX +
          ' ' +
          pieCenterY +
          ' L ' +
          x1 +
          ' ' +
          y1 +
          ' A ' +
          pieRadius +
          ' ' +
          pieRadius +
          ' 0 ' +
          (fraction > 0.5 ? 1 : 0) +
          ' 1 ' +
          x2 +
          ' ' +
          y2 +
          ' Z'
        );
      };
      const selfShare = shareTotal ? selfTotal / shareTotal : 0,
        targetStart = -Math.PI / 2 + selfShare * Math.PI * 2;
      const pieGraphic = shareTotal
        ? h(
            'svg',
            {
              className: 'rn-annual-chart',
              viewBox: '0 0 240 172',
              role: 'img',
              'aria-labelledby': 'rn-pie-chart-title rn-pie-chart-desc',
              'aria-label':
                scopeLabel +
                '双方消息占比：' +
                contact.self +
                ' ' +
                Math.round((selfTotal / shareTotal) * 100) +
                '%，' +
                contact.target +
                ' ' +
                Math.round((targetTotal / shareTotal) * 100) +
                '%'
            },
            h('title', { id: 'rn-pie-chart-title' }, scopeLabel + '双方消息占比'),
            h(
              'desc',
              { id: 'rn-pie-chart-desc' },
              '圆形图按消息条数拆分：' +
                contact.self +
                ' ' +
                selfTotal.toLocaleString() +
                ' 条，' +
                contact.target +
                ' ' +
                targetTotal.toLocaleString() +
                ' 条。'
            ),
            selfTotal > 0 && h('path', { d: piePath(selfShare, -Math.PI / 2), fill: 'var(--rn-chart-self,#8acb8e)' }),
            targetTotal > 0 &&
              h('path', {
                d: piePath(targetTotal / shareTotal, targetStart),
                fill: 'var(--rn-chart-target,#8da3b3)'
              })
          )
        : muted('当前范围暂无双方消息。');
      const pieLegend = h(
        'div',
        { className: 'rn-annual-pie-legend' },
        [
          [contact.self, selfTotal, 'var(--rn-chart-self,#8acb8e)'],
          [contact.target, targetTotal, 'var(--rn-chart-target,#8da3b3)']
        ].map(([name, count, color]) =>
          h(
            'div',
            { className: 'rn-annual-pie-row', key: name },
            h('span', { className: 'rn-annual-swatch', style: { background: color } }),
            h('span', null, name),
            h('strong', null, shareTotal ? Math.round((count / shareTotal) * 100) + '%' : '—'),
            h('small', null, count.toLocaleString() + ' 条')
          )
        )
      );
      const granularityOptions = [
        ['day', '日'],
        ['month', '月'],
        ['year', '年']
      ].map(([key, label]) => button(label, () => setGranularity(key), { key, 'aria-pressed': granularity === key }));
      const selectedRange =
        granularity === 'year'
          ? yearlyBuckets.length + ' 个年份'
          : annualDays.length +
            ' 个有记录日 · ' +
            annualDays.filter(day => day.affinityScore !== null).length +
            ' 天已评分（对方有回合）';
      const periodRows = buckets.map((bucket, index) =>
        h(
          'tr',
          { key: 'period-row-' + index },
          h(
            'td',
            null,
            button(bucket.label, () => selectBucket(bucket), { disabled: !bucket.messages })
          ),
          h('td', null, bucket.self.toLocaleString()),
          h('td', null, bucket.target.toLocaleString()),
          h('td', null, bucket.messages.toLocaleString()),
          h('td', null, bucket.averageAffinity === null ? '—' : bucket.averageAffinity),
          h('td', null, bucket.scoreDays.toLocaleString())
        )
      );
      const fullTable = h(
        'details',
        { className: 'rn-annual-data' },
        h('summary', null, '查看完整数据表（' + buckets.length + ' 行）'),
        h(
          'div',
          { className: 'rn-annual-data-scroll' },
          h(
            'table',
            null,
            h(
              'thead',
              null,
              h(
                'tr',
                null,
                ...['日期 / 时段', contact.self, contact.target, '双方消息', '关系指数（v3）', '已评分日'].map(
                  (label, index) => h('th', { key: 'data-head-' + index }, label)
                )
              )
            ),
            h('tbody', null, ...periodRows)
          )
        )
      );
      const scopeIndex = mergedIndex(granularity === 'year' ? timeline.days : annualDays),
        keyFigures = h(
          'div',
          { className: 'rn-metrics rn-annual-figures' },
          ...[
            [annualDays.length + ' 天', '有记录日'],
            [annualDays.reduce((sum, day) => sum + day.messages.length, 0).toLocaleString() + ' 条', '双方消息'],
            [scopeIndex === null ? '未评分' : scopeIndex + ' / 100', '关系指数（' + scopeLabel + '）'],
            [gapIndexes.length + ' 个', '无记录时段（缺口）']
          ].map(([value, label]) =>
            h(
              'div',
              { className: 'rn-metric', key: label },
              h('span', { className: 'rn-muted' }, label),
              h('strong', null, value)
            )
          )
        );
      const buildAnnualPanel = () =>
        box(
          '关系指数与互动趋势',
          h(
            'div',
            { className: 'rn-annual-head' },
            muted(selectedRange),
            h(
              'div',
              { className: 'rn-annual-controls' },
              h('div', { className: 'rn-annual-granularity', 'aria-label': '图表时间粒度' }, ...granularityOptions),
              granularity !== 'year' && select('年份', chartYear, yearSelectOptions, setYear)
            )
          ),
          keyFigures,
          h(
            'div',
            { className: 'rn-annual-top' },
            h(
              'section',
              { className: 'rn-annual-card rn-annual-trend' },
              h('h3', null, periodLabel + '关系指数（v3）趋势'),
              muted(
                granularity === 'day'
                  ? '每日关系指数（规则层）；对方当天没有回合时不评分；缺口=无记录，不代表分数下降'
                  : granularity === 'month'
                    ? '把当月各日信号相加后整体评分（不是日指数平均）；缺口=无记录或未评分，不代表分数下降'
                    : '把当年各日信号相加后整体评分；缺口=无记录或未评分，不代表分数下降'
              ),
              buckets.some(bucket => bucket.averageAffinity !== null)
                ? scoreGraphic
                : muted('当前范围暂无已评分时段（对方没有回合）。'),
              scoreLegend
            ),
            h(
              'section',
              { className: 'rn-annual-card' },
              h('h3', null, periodLabel + '双方消息量'),
              h(
                'div',
                { className: 'rn-annual-legend' },
                h(
                  'span',
                  { className: 'rn-annual-legend-item' },
                  h('i', { className: 'rn-annual-swatch', style: { background: 'var(--rn-chart-self,#8acb8e)' } }),
                  contact.self
                ),
                h(
                  'span',
                  { className: 'rn-annual-legend-item' },
                  h('i', {
                    className: 'rn-annual-swatch',
                    style: { background: 'var(--rn-chart-target,#8da3b3)' }
                  }),
                  contact.target
                )
              ),
              barGraphic
            )
          ),
          h(
            'details',
            { className: 'rn-more', open: moreOpen, onToggle: e => setMoreOpen(e.currentTarget.open) },
            h('summary', null, '展开更多分析（消息占比 · 完整数据表 · 每日日历）'),
            h(
              'div',
              { className: 'rn-annual-grid' },
              h(
                'section',
                { className: 'rn-annual-card rn-annual-pie-card' },
                h('h3', null, '当前范围消息占比'),
                pieGraphic,
                pieLegend
              ),
              fullTable
            ),
            h(
              'div',
              { className: 'rn-calendar-detail-layout' },
              calendar,
              h('aside', { className: 'rn-calendar-detail-panel' }, details)
            )
          )
        );
      const calendar = h(
        'section',
        { ref: calendarRef },
        box(
          '每日互动日历',
          muted(
            `识别到的聊天日期：${recognizedRange} · 共 ${timeline.days.length} 个有记录日期；活跃度按每天消息数和轮次数相对比较。`
          ),
          h(
            'div',
            { className: 'rn-calendar-wrap' },
            h(
              'div',
              { className: 'rn-calendar-head' },
              button('上个月', () => moveMonth(-1)),
              h('strong', null, monthLabel),
              button('下个月', () => moveMonth(1))
            ),
            h('div', { className: 'rn-calendar' }, ...weekdays, ...dayCells)
          ),
          h(
            'div',
            { className: 'rn-calendar-legend' },
            h('span', null, '颜色深浅：当天聊天活跃度'),
            h('span', null, '每格显示当天关系指数（v3 规则层）；对方当天没有回合时显示“未评分”。'),
            h('span', null, '虚线空心格：当天无记录（缺口），不代表分数下降。')
          )
        )
      );
      let details;
      if (shown) {
        const shownAffinity =
          shown.affinityScore !== null
            ? `${shown.affinityScore} / 100（${shown.affinityLow}–${shown.affinityHigh}）`
            : '未评分';
        const metrics = [
          [shown.messages.length, '双方消息'],
          [`${shown.selfMessages} / ${shown.targetMessages}`, '你 / 对方'],
          [shown.turns, '交流轮次'],
          [shown.medianReplyMinutes === null ? undefined : shown.medianReplyMinutes + ' 分钟', '对方回复中位间隔'],
          [shown.perfunctoryReplies, '敷衍/收尾回合'],
          [shown.activityScore, '活跃度'],
          [shownAffinity, '当天关系指数（v3）'],
          [
            shown.affinityChange === null ? '—' : `${shown.affinityChange > 0 ? '+' : ''}${shown.affinityChange}`,
            '相较上一个已评分日'
          ]
        ];
        const metricCards = metrics.map(([value, label]) =>
          h(
            'div',
            { className: 'rn-metric', key: label },
            h('span', { className: 'rn-muted' }, label),
            h('strong', null, value)
          )
        );
        const messages = shown.messages.map((message, i) =>
          h(
            'article',
            { className: 'rn-message', key: i },
            source(message),
            h('p', { style: { whiteSpace: 'pre-wrap' } }, message.text || '[' + (message.typeName || '媒体消息') + ']'),
            message.attachments?.length ? muted(`媒体附件 ${message.attachments.length} 项`) : null
          )
        );
        const isTimelineBusy = s.timelineAnalysisContact === contact.id;
        const channelToday = [
            ['qq', 'QQ'],
            ['wechat', '微信']
          ].filter(([channel]) => (shown?.messages || []).some(message => channelOf(message) === channel)),
          cleanSummary = cleanTimelineDisplayText(aiDay?.summary),
          cleanReason = cleanTimelineDisplayText(aiDay?.activityReason || shown.reason),
          cleanAffinity = cleanTimelineDisplayText(aiDay?.affinityContext);
        const aiDetails = box(
          '当天内容总结',
          channelToday.length
            ? h(
                'div',
                null,
                ...channelToday.map(([channel, label]) => {
                  const entry = contact.timelineAnalysis?.[selectedDate + '#' + channel],
                    summary = entry?.version === 4 ? cleanTimelineDisplayText(entry.summary) : '';
                  return h(
                    'section',
                    { key: channel, className: 'rn-channel-block' },
                    h('h4', null, label + ' 渠道'),
                    summary
                      ? h('p', { style: { whiteSpace: 'pre-wrap' } }, summary)
                      : muted(
                          isTimelineBusy
                            ? s.timelineAnalysisProgress || '正在生成…'
                            : '这个渠道当天还没有总结，可用下方按钮生成。'
                        )
                  );
                })
              )
            : muted('当天没有可分渠道的聊天记录。'),
          isTimelineBusy
            ? null
            : button('生成当天总结', () => analyzeTimeline(contact.id, { force: true, onlyDate: selectedDate }), {
                className: 'primary'
              })
        );
        const addDayGoal = () => {
          set({ goalPrefill: { contactId: contact.id, date: selectedDate, title: '' } });
          nav('goals', 'current');
        };
        details = h(
          'div',
          { className: 'rn-day-detail' },
          box(
            selectedDate + ' · 当天概览',
            h('div', { className: 'rn-metrics' }, ...metricCards),
            button('添加当天约定', addDayGoal),
            button('查看打分依据', () => {
              set({ behaviorDate: selectedDate });
              nav('behavior', 'basis');
            })
          ),
          aiDetails,
          box(
            '聊天量与互动变化',
            cleanReason && h('p', null, cleanReason),
            cleanAffinity && h('p', null, cleanAffinity)
          )
        );
      } else details = box('选择一个日期', muted('点击有记录的日期查看当天概览。'));
      return h('div', null, buildAnnualPanel());
    }
    if (tab === 'basis')
      return h(ScoringBasisView, {
        contact,
        date: s.behaviorDate || timeline?.days.at(-1)?.date || '',
        onDateChange: value => set({ behaviorDate: value }),
        onOpenDaily: value => {
          set({ behaviorDate: value });
          nav('behavior', 'daily');
        },
        onOpenRules: () => nav('behavior', 'rules'),
        onOpenInsight: () => nav('behavior', 'insight')
      });
    if (tab === 'rules')
      return h(ScoringRulesView, {
        onOpenInsight: () => nav('behavior', 'insight'),
        onRegenerate: () => analyzeTimeline(contact.id, { force: true })
      });
    if (tab === 'evidence') {
      const view = buildEvidenceView(a.evidence, {
          order: evidenceOrder,
          type: filter,
          query: evidenceAppliedQuery,
          page: evidencePage,
          pageSize: EVIDENCE_PAGE_SIZE
        }),
        rows = view.items.map(e =>
          h(
            'article',
            { className: 'rn-message', key: e.id },
            h('strong', null, e.label),
            h('blockquote', null, e.quote),
            source(e.message)
          )
        ),
        clearSearch = () => {
          setEvidenceQuery('');
          setEvidenceAppliedQuery('');
          evidenceSearch.current.cancel();
        };
      return box(
        '可核对的行为记录',
        h(
          'div',
          { className: 'rn-evidence-toolbar' },
          select('记录类型', filter, EVIDENCE_FILTERS, setFilter),
          h(
            'label',
            { className: 'rn-evidence-search' },
            '搜索消息原文',
            h('input', {
              type: 'search',
              value: evidenceQuery,
              placeholder: '输入关键词，匹配消息原文',
              'aria-label': '搜索记录原文',
              onChange: e => {
                const value = e.target.value;
                setEvidenceQuery(value);
                evidenceSearch.current(value);
              }
            })
          ),
          button(
            '排序：' + orderLabel(evidenceOrder),
            () => setEvidenceOrder(evidenceOrder === 'desc' ? 'asc' : 'desc'),
            {
              'aria-pressed': evidenceOrder === 'desc',
              'aria-label': '切换排序方向，当前' + (evidenceOrder === 'desc' ? '最新在上' : '最早在上')
            }
          )
        ),
        h(
          'p',
          { className: 'rn-evidence-status', role: 'status', 'aria-live': 'polite' },
          `${view.total ? `第 ${view.start + 1}–${view.end} 条 / 共 ${view.total} 条` : '共 0 条'} · 第 ${view.page} / ${view.pageCount} 页 · ${orderLabel(evidenceOrder)}${view.searching ? ` · 关键词「${view.query}」` : ''}`
        ),
        ...(view.items.length
          ? rows
          : [
              muted(
                view.searching
                  ? `没有匹配「${view.query}」的记录，换个关键词或切换记录类型试试。`
                  : '当前筛选下没有匹配记录。'
              )
            ]),
        h(
          'div',
          { className: 'rn-evidence-pager' },
          button('上一页', () => setEvidencePage(view.page - 1), { disabled: view.page <= 1 }),
          h('span', { className: 'rn-evidence-page' }, `第 ${view.page} / ${view.pageCount} 页`),
          button('下一页', () => setEvidencePage(view.page + 1), { disabled: view.page >= view.pageCount }),
          view.searching ? button('清除搜索', clearSearch) : null
        )
      );
    }
    return h(
      'div',
      null,
      h(InteractionEvidence, { contact }),
      h(
        'div',
        { className: 'rn-metrics' },
        ...[
          [contact.messages.length, '完整记录', ''],
          [
            a.messageBalanceScore === null ? '—' : a.messageBalanceScore,
            '互动均衡分',
            '口径：只比较双方发言条数是否接近，100 表示条数持平。'
          ],
          [
            overallIndex === null ? '未评分' : overallIndex,
            '关系指数（全部记录）',
            '口径：关系分析 v3 规则层，把全部回合合并后评分；50 为缺少证据时的中性值。'
          ],
          [a.scoringTurns, '交流轮次', ''],
          [a.boundaryCount, '明确边界', ''],
          [media.image, '图片附件', ''],
          [media.video, '视频附件', '']
        ].map(([value, label, note]) =>
          h(
            'div',
            { className: 'rn-metric', key: label },
            h('span', { className: 'rn-muted' }, label),
            h('strong', null, value),
            note && h('small', { className: 'rn-metric-note' }, note)
          )
        )
      ),
      h(
        'p',
        { className: 'rn-metric-scale' },
        '互动均衡分与关系指数不是同一标尺，不可直接相比：前者数的是双方发言条数，后者按关系分析 v3 评估互动过程。'
      ),
      h(
        'details',
        { className: 'rn-metric-why' },
        h('summary', null, '两个分数各自怎么算'),
        h(
          'p',
          null,
          '互动均衡分按双方发言条数计算；关系指数（关系分析 v3）合并全部回合，评估回应性、自我开示、相互性、积极回应、主动投入与语言同步六个维度，按证据量向中性 0.5 收缩，再按摩擦折减、明确边界封顶 30。回复时延与条数失衡只作统计。'
        )
      ),
      box(
        '统计依据',
        h('p', null, a.summary),
        h(
          'p',
          null,
          `${contact.self}：${a.selfCount} 条；${contact.target}：${a.targetCount} 条；双方共 ${a.total} 条消息。`
        ),
        h(
          'p',
          null,
          overallIndex === null ? '关系指数（全部记录）未评分' : `关系指数（全部记录） ${overallIndex} / 100`
        ),
        h(
          'p',
          null,
          `媒体附件：图片 ${media.image}、视频 ${media.video}、语音 ${media.audio}、表情 ${media.sticker}。可在联系人档案 → 图片与视频中逐项分析。`
        ),
        h(
          'div',
          { className: 'rn-actions' },
          button('查看每日历程', () => nav('behavior', 'daily')),
          button('核对原文记录', () => nav('behavior', 'evidence')),
          button('查看打分依据', () => nav('behavior', 'basis')),
          button('查看评分规则', () => nav('behavior', 'rules'))
        )
      )
    );
  };
}
