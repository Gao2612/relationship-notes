// 「互动评分」页：两个总分及其口径、六个维度、分场景统计，以及逐条可核对的识别证据。
import { createInteractionEvidence } from './interaction-evidence.js';

const SCENES = [
  ['work', '工作'],
  ['daily', '日常'],
  ['mixed', '混合'],
  ['unknown', '未分类']
];

export function createMetricsPage(app) {
  const { React, h, E, nav } = app,
    { box, button, muted } = app.ui;
  const InteractionEvidence = createInteractionEvidence(app);

  const countAttachments = messages => {
    const counts = { image: 0, video: 0, audio: 0, sticker: 0 };
    for (const message of messages)
      for (const { kind } of message.attachments || []) counts[kind] = (counts[kind] || 0) + 1;
    return counts;
  };

  const tiles = items =>
    h(
      'div',
      { className: 'rn-metrics' },
      ...items.map(([value, label, note]) =>
        h(
          'div',
          { className: 'rn-metric', key: label },
          h('span', null, label),
          h('strong', null, value),
          note && h('small', { className: 'rn-metric-note' }, note)
        )
      )
    );

  const Scores = ({ conversation, overallIndex }) =>
    box(
      '两个总分',
      tiles([
        [
          overallIndex ?? '未评分',
          '关系指数（全部记录）',
          '口径：关系分析 v3 规则层，把全部回合合并后评分；50 为缺少证据时的中性值。'
        ],
        [conversation.messageBalanceScore ?? '—', '互动均衡分', '口径：只比较双方发言条数是否接近，100 表示条数持平。']
      ]),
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
      h(
        'div',
        { className: 'rn-actions' },
        button('查看打分依据', () => nav('behavior', 'basis')),
        button('查看评分规则', () => nav('behavior', 'rules'))
      )
    );

  /** 六个维度的估计值（0–1）；竖线是中性 0.5。 */
  const Dimensions = ({ v3 }) => {
    const row = (label, estimate, friction) =>
      h(
        'div',
        { className: 'rn-dim-row', key: label },
        h('span', null, label),
        h(
          'span',
          { className: 'rn-insight-bar' + (friction ? ' friction' : ''), 'aria-hidden': true },
          h('i', { style: { width: Math.round(estimate * 100) + '%' } }),
          !friction && h('span', { className: 'rn-insight-tick rule', style: { left: '50%' } })
        ),
        h('strong', { className: 'rn-num' }, estimate.toFixed(2))
      );
    return box(
      '维度估计',
      muted('0–1，越高越积极；竖线是缺少证据时的中性值 0.5。摩擦只会折减指数。'),
      ...E.DIMENSIONS.map(d => row(d.label, v3.dims[d.key].estimate)),
      row('摩擦', v3.friction.estimate, true),
      v3.boundary.rule && h('p', null, '出现明确边界，指数封顶 30。')
    );
  };

  const Scenes = ({ analysis, sceneReports, grouped }) =>
    box(
      '分场景统计',
      h(
        'table',
        { className: 'rn-compact-table' },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            ...['场景', '消息', '对方回合', '主动发起', '关系指数'].map(label => h('th', { key: label }, label))
          )
        ),
        h(
          'tbody',
          null,
          ...SCENES.map(([key, label]) =>
            h(
              'tr',
              { key },
              h('th', { scope: 'row' }, label),
              h('td', null, grouped[key] ? grouped[key].length : '—'),
              h('td', null, analysis.scenes[key]),
              h('td', null, analysis.startsByScene[key]),
              h('td', null, sceneReports[key] ? (sceneReports[key].score ?? '未评分') : '—')
            )
          )
        )
      )
    );

  return function MetricsPage({ contact, conversation, overallIndex }) {
    // 全部记录与三个场景的评分（2 万条合计约 5 秒）：由 E.analyzeInteractionEvidence 计算并缓存。
    const { analysis, sceneReports } = E.analyzeInteractionEvidence(contact),
      grouped = React.useMemo(() => E.sceneGroups(contact.messages), [contact.messages]),
      media = countAttachments(contact.messages);
    return h(
      'div',
      { className: 'rn-stack' },
      h(Scores, { conversation, overallIndex }),
      h(
        'div',
        { className: 'rn-pair' },
        analysis.v3?.scored && h(Dimensions, { v3: analysis.v3 }),
        h(Scenes, { analysis, sceneReports, grouped })
      ),
      h(InteractionEvidence, { contact, analysis }),
      box(
        '统计依据',
        tiles([
          [conversation.total, '双方消息'],
          [conversation.selfCount, contact.self + ' 发出'],
          [conversation.targetCount, contact.target + ' 发出'],
          [conversation.scoringTurns, '交流轮次'],
          [analysis.answeredTurns, '回应问题回合'],
          [analysis.continuedTurns, '承接话题回合']
        ]),
        h('p', null, conversation.summary),
        h(
          'p',
          null,
          `媒体附件：图片 ${media.image}、视频 ${media.video}、语音 ${media.audio}、表情 ${media.sticker}。`
        ),
        h(
          'div',
          { className: 'rn-actions' },
          button('查看每日历程', () => nav('behavior', 'daily')),
          button('核对原文记录', () => nav('behavior', 'evidence'))
        )
      )
    );
  };
}
