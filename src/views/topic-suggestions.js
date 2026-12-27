export function createTopicSuggestionsView(React) {
  const h = React.createElement;
  const compact = { padding: '2px 6px', fontSize: 12, flex: '0 0 auto' };
  return function TopicSuggestionsView({ result, onFeedback, onEvidence }) {
    const acts = (item, suppressed) =>
      item.type === 'topic'
        ? suppressed
          ? [
              h(
                'button',
                { type: 'button', key: 'reset', style: compact, onClick: () => onFeedback(item, 'reset') },
                '恢复此话题'
              )
            ]
          : [
              h(
                'button',
                { type: 'button', key: 'discussed', style: compact, onClick: () => onFeedback(item, 'discussed') },
                '已经聊过'
              ),
              h(
                'button',
                { type: 'button', key: 'unsuitable', style: compact, onClick: () => onFeedback(item, 'unsuitable') },
                '不合适'
              )
            ]
        : [];
    const text = b => b.description + (b.quote ? '：' + b.quote : '');
    const render = (item, suppressed = false) => {
      const basis = item.basis || [],
        source = basis[0]?.quote ? basis[0] : null,
        actions = [
          source &&
            h(
              'button',
              { type: 'button', key: 'context', style: compact, onClick: () => onEvidence(source) },
              '上下文'
            ),
          ...acts(item, suppressed)
        ].filter(Boolean);
      return h(
        'article',
        { className: 'rn-suggestion', key: item.id },
        h('p', null, item.text),
        h('small', null, [...basis.map(text), item.risk || '供你选择'].join(' · ')),
        actions.length > 0 && h('div', { className: 'rn-suggestion-actions' }, ...actions)
      );
    };
    return h(
      'section',
      { className: 'rn-session-suggestions' },
      h('h3', null, '下一步建议'),
      ...(result.suggestions || []).map(item => render(item)),
      !result.suggestions?.length &&
        h('p', { className: 'rn-muted' }, '暂无新的合适话题，可先等待对方回应或补充近况。'),
      h('details', { className: 'rn-metric-why' }, h('summary', null, '口径说明'), h('small', null, result.disclaimer)),
      (result.suppressed || []).length > 0 &&
        h(
          'details',
          null,
          h('summary', null, '已隐藏的话题 · ' + result.suppressed.length),
          ...result.suppressed.map(item => render(item, true))
        )
    );
  };
}
