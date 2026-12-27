import { buildAutoAnalysisPlan } from '../reply/auto-analysis.js';
import { AUTO_ANALYSIS_LABELS as labels } from './interpretation-labels.js';
import { createProgressBar } from '../ui/progress-bar.js';

export function createAutoAnalysisStatusView(React) {
  const h = React.createElement,
    bar = createProgressBar(h);
  return function AutoAnalysisStatusView({ contacts, timeline, onPause, onResume }) {
    const real = (contacts || []).filter(c => !c.isSample && c.messages?.length);
    if (!real.length) return null;
    return h(
      'details',
      { className: 'rn-auto-status' },
      h('summary', null, '自动分析进度 · ' + real.length + ' 位联系人'),
      h(
        'p',
        { className: 'rn-muted' },
        '首次自动分批归纳全部导入文本；追加消息只处理新增部分。图片、语音只按已有文字占位处理，不进行媒体识别。模型未配置时等待，可随时暂停。'
      ),
      timeline?.total
        ? h(
            'div',
            { className: 'rn-progress-row' },
            h('strong', null, '聊天时间线分析'),
            h('span', null, ' · ' + (timeline.progress || '正在进行')),
            bar(timeline.done, timeline.total, '聊天日期分析进度')
          )
        : null,
      ...real.map(contact => {
        const cache = contact.autoAnalysis || {},
          total = cache.totalMessages ?? buildAutoAnalysisPlan(contact).totalMessages;
        return h(
          'div',
          { key: contact.id, className: 'rn-auto-status-row' },
          h('strong', null, contact.target),
          h(
            'span',
            null,
            ' · ' +
              (labels[cache.status] || '等待自动分析') +
              ' · ' +
              (cache.coveredMessages || 0) +
              ' / ' +
              total +
              ' 条'
          ),
          bar(cache.coveredMessages || 0, total, contact.target + ' 自动分析进度'),
          cache.paused || cache.status === 'error'
            ? h('button', { type: 'button', onClick: () => onResume?.(contact.id) }, cache.paused ? '继续' : '重试')
            : h('button', { type: 'button', onClick: () => onPause?.(contact.id) }, '暂停')
        );
      })
    );
  };
}
