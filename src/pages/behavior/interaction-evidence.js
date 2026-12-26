// 「互动评分」页上半部分：各类识别的原文证据，可逐条标记误识别。
import { formatChatTimestamp } from '../../ui/format.js';

export function createInteractionEvidence(app) {
  const { React, h, E } = app,
    { box, button, muted, source } = app.ui;

  return function InteractionEvidence({ contact }) {
    // 全部记录与三个场景的评分（2 万条合计约 5 秒）：由 E.analyzeInteractionEvidence 计算并缓存。
    const grouped = React.useMemo(() => E.sceneGroups(contact.messages), [contact.messages]);
    const { analysis, sceneReports } = E.analyzeInteractionEvidence(contact);
    const correct = (row, excluded) =>
      app.contacts.update(contact.id, c =>
        E.correctInteraction(c, {
          key: row.key,
          kind: row.kind,
          excluded,
          note: excluded ? '用户标记误识别' : '用户恢复识别'
        })
      );
    const metricValues = [
      [analysis.score ?? '未评分', '关系指数（全部记录）'],
      [analysis.indicators.find(item => item.kind === 'positive').count, '正向表达条数'],
      [analysis.answeredTurns, '回应问题回合'],
      [analysis.continuedTurns, '承接话题回合']
    ];
    const metricCards = metricValues.map(([value, label]) =>
      h('div', { className: 'rn-metric', key: label }, h('span', null, label), h('strong', null, value))
    );
    const sceneLabels = { work: '工作', daily: '日常', mixed: '混合', unknown: '未分类' };
    const sceneRows = ['work', 'daily', 'mixed'].map(scene => {
      const items = grouped[scene],
        report = sceneReports[scene];
      return muted(sceneLabels[scene] + '场景消息 ' + items.length + ' 条，关系指数 ' + (report.score ?? '未评分'));
    });
    const sceneSummary = Object.entries(sceneLabels)
      .map(([key, label]) => label + ' ' + analysis.scenes[key])
      .join('，');
    const initiativeSummary = Object.entries(sceneLabels)
      .map(([key, label]) => label + ' ' + analysis.startsByScene[key])
      .join('，');
    return box(
      '互动评分与识别证据',
      muted(
        '关系分析 v3 规则层，合并全部回合评分；系统与媒体占位排除计分。下方十类识别是关系指数的输入，标记误识别后所有页面立即重算。指数概括可观察的互动过程，不是好感概率。'
      ),
      h('div', { className: 'rn-metrics' }, ...metricCards),
      analysis.v3?.scored &&
        h(
          'p',
          { className: 'rn-muted' },
          '维度估计：' +
            E.DIMENSIONS.map(d => d.label + ' ' + Math.round(analysis.v3.dims[d.key].estimate * 100) / 100).join('、') +
            '；摩擦 ' +
            Math.round(analysis.v3.friction.estimate * 100) / 100 +
            (analysis.v3.boundary.rule ? '；出现明确边界，指数封顶 30' : '') +
            '。'
        ),
      h('p', null, '对方回合场景：' + sceneSummary),
      h('p', null, '主动发起场景：' + initiativeSummary),
      ...sceneRows,
      analysis.turnEvidence.some(row => row.needsReview) &&
        h(
          'details',
          null,
          h('summary', null, '待核对的含糊回复'),
          ...analysis.turnEvidence
            .filter(row => row.needsReview)
            .map((row, index) =>
              h(
                'article',
                { key: index },
                h('blockquote', null, row.quote),
                source(row.message),
                muted('上下文不足，未计入摩擦分')
              )
            )
        ),
      analysis.ambiguousCorrectionCount > 0 &&
        h(
          'p',
          { role: 'status' },
          '有 ' + analysis.ambiguousCorrectionCount + ' 条旧纠正无法唯一定位，请重新核对原文。'
        ),
      ...analysis.indicators.map(indicator =>
        h(
          'details',
          { key: indicator.kind },
          h('summary', null, indicator.label + ' · ' + indicator.count + ' 条'),
          ...indicator.evidence.map((row, index) =>
            h(
              'article',
              { className: 'rn-message', key: row.key + index },
              h('blockquote', null, row.quote),
              row.signal && h('small', { className: 'rn-muted' }, row.signal.label + ' · 同轮取最高层级'),
              source(row.message),
              h('small', null, row.excluded ? '已排除此项识别' : '计入指标'),
              button(row.excluded ? '恢复识别' : '标记误识别', () => correct(row, !row.excluded))
            )
          )
        )
      ),
      h(
        'details',
        null,
        h('summary', null, '纠正历史'),
        ...(contact.interactionCorrections || []).map((item, index) =>
          h(
            'p',
            { key: index },
            formatChatTimestamp(item.at || item.createdAt) +
              ' · ' +
              item.kind +
              ' · ' +
              (item.excluded ? '排除' : '恢复') +
              ' · ' +
              (item.note || '')
          )
        )
      )
    );
  };
}
