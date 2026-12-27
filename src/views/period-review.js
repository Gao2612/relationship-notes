import { formatChatDayKey } from '../ui/format.js';

/** 最后一条有日期的消息是哪天；导入的记录往往不到今天，默认从这里开始复盘。 */
function lastRecordedDay(messages) {
  const today = formatChatDayKey(Date.now());
  for (let i = messages.length - 1; i >= 0; i--) {
    const day = formatChatDayKey(messages[i]?.timestamp);
    if (day !== '日期未知') return day < today ? day : today;
  }
  return today;
}

export function createPeriodReviewView(React, E) {
  const h = React.createElement;
  return function PeriodReviewView({ contact, preferences = {}, onPreferencesChange, onEvidence }) {
    const period = preferences.period || 'week',
      anchor = preferences.anchor || lastRecordedDay(contact.messages || []);
    let result, error;
    try {
      result = E.buildPeriodReview(contact, { period, anchor });
    } catch (err) {
      error = err.message;
    }
    return h(
      'section',
      { className: 'rn-box' },
      h('h2', null, '周 / 月沟通复盘'),
      h(
        'div',
        { className: 'rn-inline-form' },
        h(
          'label',
          null,
          '复盘周期',
          h(
            'select',
            { value: period, onChange: event => onPreferencesChange({ period: event.target.value, anchor }) },
            h('option', { value: 'week' }, '按周（周一至周日）'),
            h('option', { value: 'month' }, '按月')
          )
        ),
        h(
          'label',
          null,
          '选择所在日期',
          h('input', {
            type: 'date',
            value: anchor,
            onChange: event => onPreferencesChange({ period, anchor: event.target.value })
          })
        )
      ),
      error
        ? h('p', { role: 'alert' }, error)
        : h(
            'div',
            null,
            h('p', { className: 'rn-muted' }, result.start + ' 至 ' + result.end),
            result.summary && h('p', null, result.summary),
            h(
              'div',
              { className: 'rn-metrics' },
              ...[
                [result.messageCount, '本期消息'],
                [result.selfCount, '我发出'],
                [result.targetCount, '对方发出']
              ].map(([value, label]) =>
                h('div', { className: 'rn-metric', key: label }, h('span', null, label), h('strong', null, value))
              )
            ),
            h('h3', null, '本期常见话题'),
            ...result.topics.map(topic =>
              h(
                'details',
                { key: topic.label },
                h(
                  'summary',
                  null,
                  topic.label +
                    (topic.keywords?.length ? '（' + topic.keywords.join('、') + '）' : '') +
                    ' · ' +
                    topic.count +
                    ' 条'
                ),
                ...topic.evidence.map((e, index) =>
                  h(
                    'p',
                    { key: index, className: 'rn-quote-row' },
                    h('span', null, e.quote),
                    h('button', { type: 'button', onClick: () => onEvidence(e) }, '查看上下文')
                  )
                )
              )
            ),
            !result.topics.length &&
              h('p', { className: 'rn-muted' }, '本期暂无匹配话题。你可以补充聊天记录，或多聊几轮后自动归类。'),
            h('h3', null, '可能尚未回应的问题'),
            ...result.unanswered.map((e, index) =>
              h(
                'p',
                { key: index, className: 'rn-quote-row' },
                h('span', null, e.quote),
                h('button', { type: 'button', onClick: () => onEvidence(e) }, '查看问题上下文')
              )
            ),
            !result.unanswered.length &&
              h('p', { className: 'rn-muted' }, '未发现尚无本人后续回应的问题。你可以到「会话」里翻看原文再判断。'),
            h('h3', null, '当前待跟进事项（不限本期）'),
            ...result.followups.map((fact, index) =>
              h(
                'p',
                { key: fact.uid || index, className: 'rn-quote-row' },
                h('span', null, fact.value),
                fact.quote &&
                  h(
                    'button',
                    {
                      type: 'button',
                      onClick: () =>
                        onEvidence({
                          sourceMessageIds: fact.sourceMessageIds,
                          message: fact.message,
                          quote: fact.quote
                        })
                    },
                    '查看事项来源'
                  )
              )
            ),
            !result.followups.length && h('p', { className: 'rn-muted' }, '暂无待跟进事项。'),
            result.unknownDateCount > 0 && h('p', null, result.unknownDateCount + ' 条消息日期未知，未计入本期统计。'),
            h('p', { className: 'rn-muted' }, result.disclaimer)
          )
    );
  };
}
