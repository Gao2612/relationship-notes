// 「记录列表」页：逐条核对被识别出的提问、分享、边界与确认，可筛选、搜索、排序和翻页。
import {
  EVIDENCE_FILTERS,
  EVIDENCE_PAGE_SIZE,
  EVIDENCE_SEARCH_DELAY,
  buildEvidenceView,
  createDebounced,
  orderLabel
} from './evidence-list.js';

export function createEvidencePage(app) {
  const { React, h } = app,
    { box, button, muted, select, source } = app.ui;

  /** 页内状态由上层页面持有：切到其他标签再回来时保留筛选与页码。 */
  function useEvidenceState() {
    const [type, setType] = React.useState('all'),
      [order, setOrder] = React.useState('desc'),
      [input, setInput] = React.useState(''),
      [query, setQuery] = React.useState(''),
      [page, setPage] = React.useState(1);
    const applyQuery = React.useRef(null);
    if (!applyQuery.current) applyQuery.current = createDebounced(value => setQuery(value), EVIDENCE_SEARCH_DELAY);
    React.useEffect(() => () => applyQuery.current?.cancel(), []);
    React.useEffect(() => {
      setPage(1);
    }, [type, query, order]);
    return {
      type,
      setType,
      order,
      toggleOrder: () => setOrder(order === 'desc' ? 'asc' : 'desc'),
      input,
      query,
      page,
      setPage,
      search(value) {
        setInput(value);
        applyQuery.current(value);
      },
      clearSearch() {
        setInput('');
        setQuery('');
        applyQuery.current.cancel();
      }
    };
  }

  function EvidencePage({ evidence, state }) {
    const { order } = state,
      view = buildEvidenceView(evidence, {
        order,
        type: state.type,
        query: state.query,
        page: state.page,
        pageSize: EVIDENCE_PAGE_SIZE
      });
    const status = [
      view.total ? `第 ${view.start + 1}–${view.end} 条 / 共 ${view.total} 条` : '共 0 条',
      `第 ${view.page} / ${view.pageCount} 页`,
      orderLabel(order),
      ...(view.searching ? [`关键词「${view.query}」`] : [])
    ].join(' · ');
    const emptyText = view.searching
      ? `没有匹配「${view.query}」的记录，换个关键词或切换记录类型试试。`
      : '当前筛选下没有匹配记录。';
    return box(
      '可核对的行为记录',
      h(
        'div',
        { className: 'rn-evidence-toolbar' },
        select('记录类型', state.type, EVIDENCE_FILTERS, state.setType),
        h(
          'label',
          { className: 'rn-evidence-search' },
          '搜索消息原文',
          h('input', {
            type: 'search',
            value: state.input,
            placeholder: '输入关键词，匹配消息原文',
            'aria-label': '搜索记录原文',
            onChange: e => state.search(e.target.value)
          })
        ),
        button('排序：' + orderLabel(order), state.toggleOrder, {
          'aria-pressed': order === 'desc',
          'aria-label': '切换排序方向，当前' + (order === 'desc' ? '最新在上' : '最早在上')
        })
      ),
      h('p', { className: 'rn-evidence-status', role: 'status', 'aria-live': 'polite' }, status),
      ...view.items.map(item =>
        h(
          'article',
          { className: 'rn-message rn-evidence-item', key: item.id },
          h('strong', null, item.label),
          h('blockquote', null, item.quote),
          source(item.message)
        )
      ),
      !view.items.length && muted(emptyText),
      h(
        'div',
        { className: 'rn-evidence-pager' },
        view.pageCount > 1 && button('上一页', () => state.setPage(view.page - 1), { disabled: view.page <= 1 }),
        view.pageCount > 1 && h('span', { className: 'rn-evidence-page' }, `第 ${view.page} / ${view.pageCount} 页`),
        view.pageCount > 1 &&
          button('下一页', () => state.setPage(view.page + 1), { disabled: view.page >= view.pageCount }),
        view.searching ? button('清除搜索', state.clearSearch) : null
      )
    );
  }

  return { useEvidenceState, EvidencePage };
}
