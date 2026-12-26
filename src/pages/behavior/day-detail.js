// 日历旁的单日概览：当天统计、各渠道 AI 总结与互动变化说明。
import { messageChannel, summaryKey } from '../../chat/channels.js';
import { SUMMARY_VERSION } from '../../controllers/timeline.js';
import { cleanTimelineDisplayText } from '../../ui/format.js';

const CHANNELS = [
  ['qq', 'QQ'],
  ['wechat', '微信']
];

export function createDayDetail(app) {
  const { h, set, nav } = app,
    { box, button, muted } = app.ui;

  const metricsOf = day => [
    [day.messages.length, '双方消息'],
    [`${day.selfMessages} / ${day.targetMessages}`, '你 / 对方'],
    [day.turns, '交流轮次'],
    [day.medianReplyMinutes === null ? '—' : day.medianReplyMinutes + ' 分钟', '对方回复中位间隔'],
    [day.perfunctoryReplies, '敷衍/收尾回合'],
    [day.activityScore, '活跃度'],
    [
      day.affinityScore === null ? '未评分' : `${day.affinityScore} / 100（${day.affinityLow}–${day.affinityHigh}）`,
      '当天关系指数（v3）'
    ],
    [
      day.affinityChange === null ? '—' : `${day.affinityChange > 0 ? '+' : ''}${day.affinityChange}`,
      '相较上一个已评分日'
    ]
  ];

  const summaries = ({ s, contact, day, stored }) => {
    const busy = s.timelineAnalysisContact === contact.id,
      channels = CHANNELS.filter(([channel]) => day.messages.some(m => messageChannel(m) === channel));
    return box(
      '当天内容总结',
      channels.length
        ? h(
            'div',
            null,
            ...channels.map(([channel, label]) => {
              const summary = cleanTimelineDisplayText(stored[channel]?.summary);
              return h(
                'section',
                { key: channel, className: 'rn-channel-block' },
                h('h4', null, label + ' 渠道'),
                summary
                  ? h('p', { style: { whiteSpace: 'pre-wrap' } }, summary)
                  : muted(
                      busy ? s.timelineAnalysisProgress || '正在生成…' : '这个渠道当天还没有总结，可用下方按钮生成。'
                    )
              );
            })
          )
        : muted('当天没有可分渠道的聊天记录。'),
      busy
        ? null
        : button('生成当天总结', () => app.timeline.analyze(contact.id, { force: true, onlyDate: day.date }), {
            className: 'primary'
          })
    );
  };

  return function dayDetail({ s, contact, day }) {
    if (!day) return box('选择一个日期', muted('点击有记录的日期查看当天概览。'));
    const current = key => {
      const entry = contact.timelineAnalysis?.[key];
      return entry?.version === SUMMARY_VERSION ? entry : null;
    };
    const stored = Object.fromEntries(CHANNELS.map(([channel]) => [channel, current(summaryKey(day.date, channel))])),
      ai = stored.qq || stored.wechat || current(day.date),
      reason = cleanTimelineDisplayText(ai?.activityReason || day.reason),
      affinity = cleanTimelineDisplayText(ai?.affinityContext);
    return h(
      'div',
      { className: 'rn-day-detail' },
      box(
        day.date + ' · 当天概览',
        h(
          'div',
          { className: 'rn-metrics' },
          ...metricsOf(day).map(([value, label]) =>
            h(
              'div',
              { className: 'rn-metric', key: label },
              h('span', { className: 'rn-muted' }, label),
              h('strong', null, value)
            )
          )
        ),
        button('添加当天约定', () => {
          set({ goalPrefill: { contactId: contact.id, date: day.date, title: '' } });
          nav('goals', 'current');
        }),
        button('查看打分依据', () => {
          set({ behaviorDate: day.date });
          nav('behavior', 'basis');
        })
      ),
      summaries({ s, contact, day, stored }),
      box('聊天量与互动变化', reason && h('p', null, reason), affinity && h('p', null, affinity))
    );
  };
}
