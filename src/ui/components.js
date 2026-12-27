// 各页面共用的小组件。都是返回元素的普通函数（Icon 除外），不持有状态。
import { formatChatTimestamp } from './format.js';
import { createIcon } from './icons.js';
import { createProgressBar } from './progress-bar.js';

export function createUi(app) {
  const { React, h, E, nav } = app;

  const button = (label, onClick, props = {}) => h('button', { type: 'button', onClick, ...props }, label);
  const box = (title, ...children) => h('section', { className: 'rn-box' }, h('h2', null, title), ...children);
  const muted = text => h('p', { className: 'rn-muted' }, text);

  /** 下拉框；options 为 [值, 显示名]，onChange 收到选中的值。 */
  const select = (label, value, options, onChange, props = {}) =>
    h(
      'label',
      null,
      label,
      h(
        'select',
        { value, onChange: e => onChange(e.target.value), ...props },
        ...options.map(([key, text]) => h('option', { key, value: key }, text))
      )
    );

  /** 还没有联系人时的占位。 */
  const empty = () =>
    h(
      'div',
      { className: 'rn-empty' },
      h('h2', null, '还没有联系人资料'),
      muted('先导入聊天记录并确认双方身份。'),
      button('前往聊天导入', () => nav('import', 'file'), { className: 'primary' })
    );

  const position = message => {
    if (message.messageIndex) return `第 ${message.messageIndex} 条`;
    if (!message.line) return '';
    const end = message.endLine && message.endLine !== message.line ? '–' + message.endLine : '';
    return `第 ${message.line}${end} 行`;
  };

  /** 一条消息的出处：发送者、时间、文件、位置，以及“查看原文上下文”。 */
  const source = message => {
    if (!message) return h('div', { className: 'rn-muted rn-source' });
    const parts = [
      message.sender,
      message.timestamp !== undefined ? formatChatTimestamp(message.timestamp) : '',
      message.file,
      position(message)
    ];
    return h(
      'div',
      { className: 'rn-muted rn-source' },
      h('span', null, parts.filter(Boolean).join(' · ')),
      message.text &&
        button('查看原文上下文', () =>
          app.contacts.showEvidence(app.store.getSnapshot().selectedId, {
            messageId: E.profileMessageId(message),
            message,
            quote: message.text
          })
        )
    );
  };

  return { button, box, muted, select, empty, source, progressBar: createProgressBar(h), Icon: createIcon(React) };
}
