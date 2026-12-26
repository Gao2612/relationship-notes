// 「互动评分」页：识别证据 + 两个总分及其口径。
import { createInteractionEvidence } from './interaction-evidence.js';

export function createMetricsPage(app) {
  const { h, nav } = app,
    { box, button } = app.ui;
  const InteractionEvidence = createInteractionEvidence(app);

  const countAttachments = messages => {
    const counts = { image: 0, video: 0, audio: 0, sticker: 0 };
    for (const message of messages)
      for (const { kind } of message.attachments || []) counts[kind] = (counts[kind] || 0) + 1;
    return counts;
  };

  return function MetricsPage({ contact, conversation, overallIndex }) {
    const media = countAttachments(contact.messages);
    return h(
      'div',
      null,
      h(InteractionEvidence, { contact }),
      h(
        'div',
        { className: 'rn-metrics' },
        ...[
          [contact.messages.length, '完整记录'],
          [
            conversation.messageBalanceScore ?? '—',
            '互动均衡分',
            '口径：只比较双方发言条数是否接近，100 表示条数持平。'
          ],
          [
            overallIndex ?? '未评分',
            '关系指数（全部记录）',
            '口径：关系分析 v3 规则层，把全部回合合并后评分；50 为缺少证据时的中性值。'
          ],
          [conversation.scoringTurns, '交流轮次'],
          [conversation.boundaryCount, '明确边界'],
          [media.image, '图片附件'],
          [media.video, '视频附件']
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
        h('p', null, conversation.summary),
        h(
          'p',
          null,
          `${contact.self}：${conversation.selfCount} 条；${contact.target}：${conversation.targetCount} 条；双方共 ${conversation.total} 条消息。`
        ),
        h(
          'p',
          null,
          overallIndex === null ? '关系指数（全部记录）未评分' : `关系指数（全部记录） ${overallIndex} / 100`
        ),
        h(
          'p',
          null,
          `媒体附件：图片 ${media.image}、视频 ${media.video}、语音 ${media.audio}、表情 ${media.sticker}。`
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
