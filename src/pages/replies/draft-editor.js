/** 随内容自动增高的草稿输入框。 */
export function createDraftEditor({ React, h }) {
  return function DraftEditor({ value, onChange }) {
    const ref = React.useRef(null);
    React.useLayoutEffect(() => {
      const node = ref.current;
      if (!node) return;
      const resize = () => {
        node.style.height = '0px';
        node.style.height = Math.max(64, node.scrollHeight + 2) + 'px';
      };
      resize();
      let width = node.clientWidth;
      const observer =
        typeof ResizeObserver === 'undefined'
          ? null
          : new ResizeObserver(() => {
              if (node.clientWidth !== width) {
                width = node.clientWidth;
                resize();
              }
            });
      observer?.observe(node);
      return () => observer?.disconnect();
    }, [value]);
    return h('textarea', {
      ref,
      value,
      onChange,
      rows: 2,
      'aria-label': '编辑未发送的 AI 草稿',
      style: { resize: 'none', overflow: 'hidden', maxHeight: 'none' }
    });
  };
}
