// 每日历程的图表：关系指数趋势、双方消息量、消息占比与完整数据表。只负责把时段数据画出来。
import { scoreBucketState } from '../../ui/format.js';

const LEFT = 48,
  RIGHT = 704,
  WIDTH = RIGHT - LEFT,
  TOP = 30,
  HEIGHT = 210,
  LABEL_Y = 278;
export const COLORS = {
  line: 'var(--rn-chart-line,#68aa70)',
  self: 'var(--rn-chart-self,#8acb8e)',
  target: 'var(--rn-chart-target,#8da3b3)'
};
const GAP_STROKE = '#9db3a4',
  GRID_STROKE = '#e7ece8';

/** 首尾时段离坐标轴留出的距离，柱子和数字不会压到纵轴刻度。 */
const INSET = 24,
  PLOT = WIDTH - INSET * 2;
const xScale = count => index => LEFT + INSET + (count <= 1 ? PLOT / 2 : (index * PLOT) / (count - 1));

/** 日写成 月/日；跨年的月份（YYYY-MM）只在一月带上年份。 */
function axisLabel(label, granularity) {
  if (granularity === 'day') return Number(label.slice(5, 7)) + '/' + Number(label.slice(8, 10));
  const month = /^(\d{4})-(\d{2})$/.exec(label);
  if (month) return month[2] === '01' ? month[1].slice(2) + '/1' : String(Number(month[2]));
  return label.replace(/ [月年]$/, '');
}

/** 横轴只标部分时段，避免文字重叠；月视图固定 12 个，全部标出。 */
function labelledIndexes(count, granularity) {
  const step = Math.max(1, Math.ceil(count / (granularity === 'day' ? 7 : 10)));
  return Array.from({ length: count }, (_, index) => index).filter(
    index => granularity === 'month' || index === 0 || index === count - 1 || index % step === 0
  );
}

/** 纵轴范围贴近实际分数（按 10 取整），让变化看得清。 */
function scoreScale(values) {
  const low = values.length ? Math.max(0, Math.floor((Math.min(...values) - 4) / 10) * 10) : 0,
    high = values.length ? Math.min(100, Math.ceil((Math.max(...values) + 4) / 10) * 10) : 100,
    span = Math.max(10, high - low);
  return { low, high, y: value => TOP + ((high - value) * HEIGHT) / span };
}

/** 连续已评分的时段连成一段；缺口处断开，不补线。 */
function scoredSegments(buckets) {
  const segments = [];
  let segment = null;
  buckets.forEach(({ averageAffinity: value }, index) => {
    if (value === null) segment = null;
    else {
      if (!segment) segments.push((segment = []));
      segment.push({ index, value });
    }
  });
  return segments;
}

/** 以 12 点方向为起点、占 fraction 的扇形；整圆要拆成两段弧。 */
function slicePath(fraction, startAngle, { x, y, r }) {
  if (fraction >= 0.999999) return `M ${x} ${y - r} A ${r} ${r} 0 1 1 ${x} ${y + r} A ${r} ${r} 0 1 1 ${x} ${y - r} Z`;
  const endAngle = startAngle + fraction * Math.PI * 2,
    point = angle => `${x + r * Math.cos(angle)} ${y + r * Math.sin(angle)}`;
  return `M ${x} ${y} L ${point(startAngle)} A ${r} ${r} 0 ${fraction > 0.5 ? 1 : 0} 1 ${point(endAngle)} Z`;
}

export function createCharts({ h, ui: { button, muted } }) {
  /** 点击或按 Enter / 空格选中一个时段。 */
  const bucketActions = (bucket, onSelect) => ({
    tabIndex: bucket.messages ? 0 : undefined,
    role: bucket.messages ? 'button' : undefined,
    'aria-label': bucket.label + '，' + bucket.messages + ' 条消息，查看日历',
    style: { cursor: bucket.messages ? 'pointer' : 'default' },
    onClick: () => onSelect(bucket),
    onKeyDown: event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onSelect(bucket);
      }
    }
  });
  const swatch = style => h('i', { className: 'rn-annual-swatch', style });
  const chart = ({ id, viewBox = '0 0 720 300', label, title, description }, ...children) =>
    h(
      'svg',
      {
        className: 'rn-annual-chart',
        viewBox,
        role: 'img',
        'aria-labelledby': `rn-${id}-chart-title rn-${id}-chart-desc`,
        'aria-label': label
      },
      h('title', { id: `rn-${id}-chart-title` }, title),
      h('desc', { id: `rn-${id}-chart-desc` }, description),
      ...children
    );

  function scoreChart({ buckets, granularity, title, onSelect }) {
    const values = buckets.map(bucket => bucket.averageAffinity).filter(value => value !== null),
      { low, high, y } = scoreScale(values),
      x = xScale(buckets.length),
      labelled = labelledIndexes(buckets.length, granularity),
      daily = granularity === 'day',
      gaps = buckets.length - values.length,
      range = values.length ? Math.min(...values) + '–' + Math.max(...values) : '暂无',
      summary = `共 ${buckets.length} 个时段，已评分 ${values.length} 个、关系指数 ${range}，${gaps} 个无记录或未评分（缺口不代表分数下降）`;
    const grid = [low, Math.round((low + high) / 2), high].map(value =>
      h(
        'g',
        { key: 'score-grid-' + value },
        h('line', { x1: 46, y1: y(value), x2: RIGHT, y2: y(value), stroke: GRID_STROKE }),
        h('text', { x: 34, y: y(value) + 5, textAnchor: 'end' }, value)
      )
    );
    const lines = scoredSegments(buckets)
      .filter(segment => segment.length > 1)
      .map((segment, index) =>
        h('path', {
          key: 'score-line-' + index,
          d: segment.map((point, position) => (position ? 'L' : 'M') + x(point.index) + ' ' + y(point.value)).join(' '),
          fill: 'none',
          stroke: COLORS.line,
          strokeWidth: 3,
          strokeLinecap: 'round',
          strokeLinejoin: 'round'
        })
      );
    const points = [],
      valueLabels = [],
      gapMarkers = [];
    buckets.forEach((bucket, index) => {
      const value = bucket.averageAffinity;
      if (value === null) {
        gapMarkers.push(
          h(
            'g',
            { key: 'score-gap-' + index },
            h(
              'circle',
              {
                cx: x(index),
                cy: 290,
                r: 3.6,
                fill: 'var(--rn-bg,#fff)',
                stroke: GAP_STROKE,
                strokeWidth: 1.4,
                strokeDasharray: '2 2'
              },
              h(
                'title',
                null,
                bucket.label +
                  '：' +
                  (scoreBucketState(bucket) === 'gap'
                    ? '无记录（缺口），不代表分数下降'
                    : '有记录，但对方没有回合，未评分')
              )
            )
          )
        );
        return;
      }
      points.push(
        h(
          'circle',
          {
            key: 'score-point-' + index,
            ...bucketActions(bucket, onSelect),
            cx: x(index),
            cy: y(value),
            r: daily ? 2.2 : 4,
            fill: COLORS.line
          },
          h(
            'title',
            null,
            bucket.label +
              '：关系指数 ' +
              value +
              (bucket.scoreDays > 1 ? ' · ' + bucket.scoreDays + ' 个已评分日' : '') +
              (bucket.turns ? ' · 对方 ' + bucket.turns + ' 个回合' : '')
          )
        )
      );
      if (!daily || labelled.includes(index))
        valueLabels.push(
          h(
            'text',
            {
              key: 'score-value-' + index,
              x: x(index),
              y: y(value) - 9,
              textAnchor: 'middle',
              fontWeight: 600,
              style: { fill: 'var(--rn-chart-text,#3f5f45)' }
            },
            value
          )
        );
    });
    const labels = labelled.map(index =>
      h(
        'text',
        { key: 'score-label-' + index, x: x(index), y: LABEL_Y, textAnchor: 'middle' },
        axisLabel(buckets[index].label, granularity)
      )
    );
    return chart(
      {
        id: 'score',
        label: title + '关系指数趋势：' + summary,
        title: title + '关系指数（v3）趋势',
        description: summary
      },
      ...grid,
      ...lines,
      ...valueLabels,
      ...points,
      ...gapMarkers,
      ...labels
    );
  }

  const scoreLegend = () =>
    h(
      'div',
      { className: 'rn-annual-note' },
      h('span', null, swatch({ background: COLORS.line }), '实心点与实线：已评分时段的关系指数，低分同样是实线'),
      h(
        'span',
        null,
        swatch({ background: 'var(--rn-bg)', border: '1px dashed ' + GAP_STROKE }),
        '空心点：无记录或未评分'
      ),
      h('span', null, '缺口 = 该时段没有聊天记录，不代表分数下降。')
    );

  function messageChart({ buckets, granularity, title, self, target, onSelect }) {
    const max = Math.max(1, ...buckets.map(bucket => Math.max(bucket.self, bucket.target))),
      bottom = TOP + HEIGHT,
      x = xScale(buckets.length),
      slot = buckets.length > 1 ? PLOT / (buckets.length - 1) : PLOT,
      width = Math.max(2, Math.min(16, slot * 0.34)),
      labelled = labelledIndexes(buckets.length, granularity);
    const grid = [...new Set([0, Math.round(max / 2), max])].map(value => {
      const y = bottom - (value / max) * HEIGHT;
      return h(
        'g',
        { key: 'bar-grid-' + value },
        h('line', { x1: 38, y1: y, x2: 706, y2: y, stroke: GRID_STROKE }),
        h('text', { x: 31, y: y + 4, textAnchor: 'end' }, value)
      );
    });
    const groups = buckets.map((bucket, index) => {
      const center = x(index),
        bars = [
          {
            name: self,
            count: bucket.self,
            left: center - width - 1,
            middle: center - width / 2 - 1,
            fill: COLORS.self,
            text: '--rn-chart-line-strong,#4d8f55'
          },
          {
            name: target,
            count: bucket.target,
            left: center + 1,
            middle: center + width / 2 + 1,
            fill: COLORS.target,
            text: '--rn-chart-target-text,#5b7285'
          }
        ].map(bar => ({ ...bar, height: (bar.count / max) * HEIGHT }));
      return h(
        'g',
        { key: 'bar-period-' + index, ...bucketActions(bucket, onSelect) },
        ...bars.map(bar =>
          h(
            'rect',
            { x: bar.left, y: bottom - bar.height, width, height: bar.height, rx: 2, fill: bar.fill },
            h('title', null, bucket.label + ' ' + bar.name + '：' + bar.count + ' 条')
          )
        ),
        ...bars.map(bar =>
          // 时段多时数字会互相重叠，只保留柱子；具体条数在悬停提示和数据表里。
          (bucket.self || bucket.target) && buckets.length <= 12
            ? h(
                'text',
                {
                  x: bar.middle,
                  y: bottom - bar.height - 4,
                  textAnchor: 'middle',
                  className: 'rn-bar-value',
                  style: { fill: `var(${bar.text})` }
                },
                bar.count
              )
            : null
        ),
        labelled.includes(index) &&
          h('text', { x: center, y: LABEL_Y, textAnchor: 'middle' }, axisLabel(bucket.label, granularity))
      );
    });
    return chart(
      {
        id: 'bar',
        label: title + '双方消息量柱状图：深色为' + self + '，浅色为' + target,
        title: title + '双方消息量',
        description: '每个时段两根柱，深色为' + self + '的消息条数，浅色为' + target + '的消息条数。'
      },
      ...grid,
      ...groups
    );
  }

  const messageLegend = ({ self, target }) =>
    h(
      'div',
      { className: 'rn-annual-legend' },
      ...[
        [self, COLORS.self],
        [target, COLORS.target]
      ].map(([name, background]) => h('span', { className: 'rn-annual-legend-item' }, swatch({ background }), name))
    );

  function shareChart({ buckets, scope, self, target }) {
    const parts = [
        { name: self, count: buckets.reduce((sum, bucket) => sum + bucket.self, 0), color: COLORS.self },
        { name: target, count: buckets.reduce((sum, bucket) => sum + bucket.target, 0), color: COLORS.target }
      ],
      total = parts[0].count + parts[1].count,
      percent = part => Math.round((part.count / total) * 100) + '%';
    let angle = -Math.PI / 2;
    const slices = parts.map(({ count, color }) => {
      const fraction = total ? count / total : 0,
        start = angle;
      angle += fraction * Math.PI * 2;
      return count > 0 && h('path', { d: slicePath(fraction, start, { x: 120, y: 86, r: 62 }), fill: color });
    });
    const graphic = total
      ? chart(
          {
            id: 'pie',
            viewBox: '0 0 240 172',
            label: scope + '双方消息占比：' + parts.map(part => part.name + ' ' + percent(part)).join('，'),
            title: scope + '双方消息占比',
            description:
              '圆形图按消息条数拆分：' +
              parts.map(part => part.name + ' ' + part.count.toLocaleString() + ' 条').join('，') +
              '。'
          },
          ...slices
        )
      : muted('当前范围暂无双方消息。');
    const legend = h(
      'div',
      { className: 'rn-annual-pie-legend' },
      ...parts.map(part =>
        h(
          'div',
          { className: 'rn-annual-pie-row', key: part.name },
          h('span', { className: 'rn-annual-swatch', style: { background: part.color } }),
          h('span', null, part.name),
          h('strong', null, total ? percent(part) : '—'),
          h('small', null, part.count.toLocaleString() + ' 条')
        )
      )
    );
    return [graphic, legend];
  }

  const dataTable = ({ buckets, self, target, onSelect }) =>
    h(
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
              ...['日期 / 时段', self, target, '双方消息', '关系指数（v3）', '已评分日'].map((label, index) =>
                h('th', { key: 'data-head-' + index }, label)
              )
            )
          ),
          h(
            'tbody',
            null,
            ...buckets.map((bucket, index) =>
              h(
                'tr',
                { key: 'period-row-' + index },
                h(
                  'td',
                  null,
                  button(bucket.label, () => onSelect(bucket), { disabled: !bucket.messages })
                ),
                h('td', null, bucket.self.toLocaleString()),
                h('td', null, bucket.target.toLocaleString()),
                h('td', null, bucket.messages.toLocaleString()),
                h('td', null, bucket.averageAffinity === null ? '—' : bucket.averageAffinity),
                h('td', null, bucket.scoreDays.toLocaleString())
              )
            )
          )
        )
      )
    );

  return { scoreChart, scoreLegend, messageChart, messageLegend, shareChart, dataTable };
}
