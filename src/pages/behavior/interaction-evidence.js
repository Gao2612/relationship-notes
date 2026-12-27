// 「互动评分」页的识别证据：各类识别的原文证据，可逐条标记误识别。
import { formatChatTimestamp } from '../../ui/format.js';

export function createInteractionEvidence(app) {
  const { h, E } = app,
    { box, button, muted, source } = app.ui;

  return function InteractionEvidence({ contact, analysis }) {
    const correct = (row, excluded) =>
      app.contacts.update(contact.id, c =>
        E.correctInteraction(c, {
          key: row.key,
          kind: row.kind,
          excluded,
          note: excluded ? '用户标记误识别' : '用户恢复识别'
        })
      );
    const found = analysis.indicators.filter(item => item.count || item.evidence.length),
      missing = analysis.indicators.filter(item => !found.includes(item)).map(item => item.label),
      corrections = contact.interactionCorrections || [];
    return box(
      '识别证据',
      muted(
        '这些识别是关系指数的输入，可逐条对照原文；标记误识别后所有页面立即重算。系统与媒体占位不计分。指数概括可观察的互动过程，不是好感概率。'
      ),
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
      ...found.map(indicator =>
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
      missing.length > 0 && muted('没有识别到：' + missing.join('、') + '。'),
      corrections.length > 0 &&
        h(
          'details',
          null,
          h('summary', null, '纠正历史 · ' + corrections.length + ' 条'),
          ...corrections.map((item, index) =>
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
