/** 一级 / 页内标签：方向键、Home、End 切换。onSelect 的第二个参数表示是否由键盘触发。 */
export function createTabStrip({ React, h, ui: { button, Icon } }) {
  return function TabStrip({ label, items, selected, onSelect, className }) {
    const ref = React.useRef(null);
    const onKeyDown = e => {
      const index = items.findIndex(item => item[0] === selected);
      let next;
      if (e.key === 'ArrowRight') next = (index + 1) % items.length;
      if (e.key === 'ArrowLeft') next = (index + items.length - 1) % items.length;
      if (e.key === 'Home') next = 0;
      if (e.key === 'End') next = items.length - 1;
      if (next !== undefined) {
        e.preventDefault();
        onSelect(items[next][0], true);
        ref.current?.querySelectorAll('button')[next]?.focus();
      }
    };
    return h(
      'div',
      { className: 'rn-tabs ' + className, role: 'tablist', 'aria-label': label, ref, onKeyDown },
      ...items.map(([key, text, icon]) =>
        button(
          icon ? h(React.Fragment, null, h(Icon, { name: icon, size: 20 }), h('span', null, text)) : text,
          () => onSelect(key, false),
          {
            key,
            role: 'tab',
            id: 'rn-tab-' + className + '-' + key,
            'aria-controls': 'rn-panel',
            'aria-selected': selected === key,
            tabIndex: selected === key ? 0 : -1
          }
        )
      )
    );
  };
}
