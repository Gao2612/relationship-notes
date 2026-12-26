/** 进度条。suffix 为百分比后的补充说明（例如“ · 3/12 个日期”）。 */
export function createProgressBar(h) {
  return function progressBar(done, total, label, suffix = '') {
    const percent = total
      ? Math.max(0, Math.min(100, Math.round(((Number(done) || 0) / (Number(total) || 1)) * 100)))
      : 0;
    return h(
      'div',
      { className: 'rn-progress' },
      h(
        'div',
        {
          className: 'rn-progress-track',
          role: 'progressbar',
          'aria-label': label || '分析进度',
          'aria-valuenow': percent,
          'aria-valuemin': 0,
          'aria-valuemax': 100
        },
        h('div', { className: 'rn-progress-fill', style: { width: percent + '%' } })
      ),
      h('span', { className: 'rn-progress-value' }, percent + '%' + suffix)
    );
  };
}
