/** 底部提示。普通提示 6 秒后自动消失；出错、需要操作或正在进行的提示保留。 */
export function createStatusToast({ React, h, store }) {
  return function StatusToast({ text, busy, onClose }) {
    React.useEffect(() => {
      if (busy || /失败|错误|无法|不能|请/.test(text)) return;
      const timer = setTimeout(() => {
        if (store.getSnapshot().status === text) onClose();
      }, 6000);
      return () => clearTimeout(timer);
    }, [text, busy]);
    const error = /失败|错误|无法/.test(text);
    return h(
      'div',
      { className: 'rn-status rn-toast' + (error ? ' rn-toast-error' : ''), role: 'status', 'aria-live': 'polite' },
      h('span', null, text),
      h('button', { type: 'button', onClick: onClose, 'aria-label': '关闭提示', title: '关闭' }, '×')
    );
  };
}
