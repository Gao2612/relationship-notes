// 宿主适配。有 subdsh 容器（DSH 桌面版）时注册为子页面；公开版 DSH Web 没有 subdsh，
// 若把它列为必需注入，整个 DSH 会卡在“Failed to load plugins”，因此改为嵌套注入，缺失时退回原生侧栏面板。
const PANEL_ID = 'relationship-notes';

function createNativePanelIcon(h) {
  return function NativePanelIcon({ size = 20 }) {
    return h(
      'svg',
      {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true
      },
      h('path', { d: 'M5 4.5h10.5a3 3 0 0 1 3 3V19.5H8a3 3 0 0 1-3-3z' }),
      h('path', { d: 'M5 16.5a3 3 0 0 1 3-3h10.5' }),
      h('path', {
        d: 'M11.8 10.6c-.9-.9-2.6-.4-2.6 1 0 1.3 2.6 2.6 2.6 2.6s2.6-1.3 2.6-2.6c0-1.4-1.7-1.9-2.6-1z',
        fill: 'currentColor',
        stroke: 'none'
      })
    );
  };
}

export function mountWorkspace(ctx, { h, entry, label, namespace }) {
  const Page = entry.render;
  const NativePanel = () =>
    h(
      'div',
      { className: 'rn-native-panel', style: { height: '100%', minHeight: 0, overflow: 'hidden' } },
      h(Page, {})
    );
  const hasService = name => {
    try {
      return Boolean(typeof ctx.get === 'function' && ctx.get(name));
    } catch {
      return false;
    }
  };
  if (typeof ctx.inject !== 'function') {
    if (ctx.subdsh) ctx.effect(() => ctx.subdsh.register(entry), 'local-relationship-notes: module');
    return;
  }
  let fallback = null;
  ctx.inject(['subdsh'], sub => {
    try {
      fallback?.dispose?.();
    } catch {}
    fallback = null;
    sub.effect(() => sub.subdsh.register(entry), 'local-relationship-notes: module');
  });
  if (hasService('subdsh')) return;
  fallback = ctx.inject(['slots'], ui => {
    if (hasService('subdsh')) return;
    ui.effect(function* () {
      yield ui.slots.inject('main', () =>
        ui.slots.register({ name: 'main', key: PANEL_ID, locale: namespace }, NativePanel)
      );
      yield ui.slots.inject('sidebar.panellist', () =>
        ui.slots.register(
          { name: 'sidebar.panellist', id: PANEL_ID, order: 30, locale: namespace, label },
          createNativePanelIcon(h)
        )
      );
    }, 'local-relationship-notes: native panel');
  });
}
