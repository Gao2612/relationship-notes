// 每日互动日历：一格一天，颜色深浅为活跃度；没有记录的日子画成虚线空心格。
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const activityLevel = score => (score >= 70 ? '2' : score >= 35 ? '1' : '0');

/** 月历的格子：月初用 null 补齐到周日。 */
export function monthCells(month) {
  const [year, number] = month.split('-').map(Number),
    offset = new Date(Date.UTC(year, number - 1, 1)).getUTCDay(),
    count = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return [
    ...Array(offset).fill(null),
    ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
  ];
}

export function shiftMonth(month, delta) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + delta, 1)).toISOString().slice(0, 7);
}

export function createCalendar({ h, ui: { box, button, muted } }) {
  const dayCell = (date, day, { selectedDate, onSelect }) => {
    const number = String(Number(date.slice(-2)));
    if (!day)
      return h('span', { className: 'rn-day-gap', title: date + ' 当天无记录（缺口），不代表分数下降' }, number);
    const { activityScore, affinityScore, messages } = day;
    return h(
      'button',
      {
        className: 'rn-day',
        type: 'button',
        'aria-pressed': selectedDate === date,
        'data-level': activityLevel(activityScore),
        'aria-label': `${date}，${messages.length} 条消息，活跃度 ${activityScore}，${affinityScore !== null ? '关系指数 ' + affinityScore : '未评分（对方无回合）'}`,
        onClick: () => onSelect(date)
      },
      h('strong', null, number),
      h('span', { className: 'rn-day-count' }, `${messages.length} 条 · 活跃 ${activityScore}`),
      h('span', { className: 'rn-day-affinity' }, affinityScore !== null ? `指数 ${affinityScore}` : '未评分')
    );
  };

  return function calendar({ days, month, onMonth, selectedDate, onSelect, ref }) {
    const byDate = new Map(days.map(day => [day.date, day])),
      [year, number] = month.split('-').map(Number),
      range = days.length ? `${days[0].date} 至 ${days.at(-1).date}` : '暂无可识别日期';
    return h(
      'section',
      { ref },
      box(
        '每日互动日历',
        muted(`识别到的聊天日期：${range} · 共 ${days.length} 个有记录日期；活跃度按每天消息数和轮次数相对比较。`),
        h(
          'div',
          { className: 'rn-calendar-wrap' },
          h(
            'div',
            { className: 'rn-calendar-head' },
            button('上个月', () => onMonth(shiftMonth(month, -1))),
            h('strong', null, `${year} 年 ${number} 月`),
            button('下个月', () => onMonth(shiftMonth(month, 1)))
          ),
          h(
            'div',
            { className: 'rn-calendar' },
            ...WEEKDAYS.map((label, i) => h('div', { className: 'rn-calendar-weekday', key: 'weekday-' + i }, label)),
            ...monthCells(month).map((date, i) =>
              date
                ? h(
                    'div',
                    { className: 'rn-calendar-cell', key: date },
                    dayCell(date, byDate.get(date), { selectedDate, onSelect })
                  )
                : h('div', { className: 'rn-calendar-cell empty', key: 'empty-' + i })
            )
          )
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
  };
}
