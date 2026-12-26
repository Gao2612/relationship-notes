/** 页头右侧的设置菜单：Esc 或点击外部关闭，Esc 关闭后焦点回到按钮。 */
export function createSettingsMenu({ React, h, nav, ui: { button } }) {
  return function SettingsMenu() {
    const detailsRef = React.useRef(null),
      summaryRef = React.useRef(null),
      [open, setOpen] = React.useState(false);
    const close = restoreFocus => {
      const details = detailsRef.current;
      if (details) details.open = false;
      setOpen(false);
      if (restoreFocus) summaryRef.current?.focus();
    };
    React.useEffect(() => {
      if (!open) return;
      const details = detailsRef.current;
      details?.querySelector('button')?.focus();
      const onKeyDown = event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          close(true);
        }
      };
      const onPointerDown = event => {
        if (!details?.contains(event.target)) close(false);
      };
      document.addEventListener('keydown', onKeyDown);
      document.addEventListener('pointerdown', onPointerDown);
      return () => {
        document.removeEventListener('keydown', onKeyDown);
        document.removeEventListener('pointerdown', onPointerDown);
      };
    }, [open]);
    return h(
      'details',
      {
        className: 'rn-settings-menu',
        ref: detailsRef,
        onToggle: event => setOpen(Boolean(event.currentTarget.open))
      },
      h('summary', { 'aria-label': '设置', title: '设置', ref: summaryRef }, '⚙'),
      h(
        'div',
        { className: 'rn-settings-menu-items', role: 'group', 'aria-label': '设置菜单' },
        button('聊天导入', () => {
          close(false);
          nav('import', 'file');
        }),
        button('通用设置', () => {
          close(false);
          nav('settings', 'general');
        })
      )
    );
  };
}
