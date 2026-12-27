// 页头：当前联系人（多位时点名字即可切换）、关系脉搏与设置入口。
import { formatChatDayKey } from '../../ui/format.js';
import { createSettingsMenu } from './settings-menu.js';

const PULSE_MAX_MESSAGES = 40000;

export function createHeader(app) {
  const { React, h, E, nav, mediaUrl } = app,
    { button, Icon } = app.ui;
  const SettingsMenu = createSettingsMenu(app);

  function HeadSummary({ contact }) {
    const info = React.useMemo(() => {
      const msgs = contact.messages || [];
      let last = '';
      for (let i = msgs.length - 1; i >= 0 && !last; i--) {
        const key = formatChatDayKey(msgs[i]?.timestamp);
        if (key !== '日期未知') last = key;
      }
      return { count: msgs.length, last };
    }, [contact.messages]);
    return h(
      'p',
      { className: 'rn-head-sub' },
      contact.isSample && h('span', { className: 'rn-chip' }, '虚构示例'),
      h('span', null, `${info.count} 条消息`),
      info.last && h('span', null, '最近聊天 ' + info.last.slice(5))
    );
  }
  function HeadAvatar({ contact }) {
    const data = contact.targetAvatarData || contact.targetAvatarFile,
      src = typeof data === 'string' ? data : data ? mediaUrl(data) : '';
    return h(
      'span',
      { className: 'rn-identity-avatar', 'aria-hidden': true },
      src ? h('img', { src, alt: '' }) : Array.from(contact.target || '?')[0]
    );
  }
  // 页头的“关系脉搏”：最近 20 周的互动指数折线 + 最新平滑值。点击进入关系分析。
  function Pulse({ contact }) {
    const analysis =
      (contact.messages?.length || 0) <= PULSE_MAX_MESSAGES && E.isAnalysisReady(contact)
        ? E.analyzeRelationshipCached(contact)
        : null;
    if (!analysis?.current) return null;
    const pts = analysis.points.slice(-20),
      W = 112,
      H = 30,
      x = i => (pts.length < 2 ? W / 2 : 3 + (i * (W - 6)) / (pts.length - 1)),
      y = v => H - 3 - (v / 100) * (H - 6);
    const segs = [];
    let cur = [];
    pts.forEach((p, i) => {
      if (!E.isScored(p)) {
        if (cur.length) segs.push(cur);
        cur = [];
      } else cur.push([x(i), y(p.index)]);
    });
    if (cur.length) segs.push(cur);
    const last = pts
        .map((p, i) => [p, i])
        .filter(([p]) => E.isScored(p))
        .at(-1),
      value = Math.round(analysis.current.ewma ?? analysis.current.index);
    return h(
      'button',
      {
        type: 'button',
        className: 'rn-pulse',
        onClick: () => nav('behavior', 'insight'),
        'aria-label': `关系指数 ${value}，查看关系分析`,
        title: '最近 20 周的关系互动指数，点击查看关系分析'
      },
      h(
        'svg',
        { className: 'rn-pulse-line', width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': true },
        h('line', { x1: 0, x2: W, y1: y(50), y2: y(50), className: 'rn-pulse-mid' }),
        ...segs.map((seg, i) => h('polyline', { key: i, points: seg.map(p => p.join(',')).join(' ') })),
        last && h('circle', { cx: x(last[1]), cy: y(last[0].index), r: 3 })
      ),
      h(
        'span',
        { className: 'rn-pulse-copy' },
        h('strong', { className: 'rn-num' }, value),
        h('small', null, '关系指数')
      )
    );
  }

  /**
   * 多位联系人时，名字本身就是切换器：透明的原生下拉框盖在名字上，
   * 手机上弹出系统选择器，也不再另占一格宽度。
   */
  const NameSwitcher = ({ s, contact }) =>
    h(
      'span',
      { className: 'rn-identity-switch' },
      h('strong', { className: 'rn-identity-name' }, contact ? contact.target : '请选择联系人'),
      h('span', { className: 'rn-identity-caret', 'aria-hidden': true }),
      h(
        'select',
        {
          'aria-label': '切换联系人',
          title: '切换联系人',
          value: s.selectedId,
          onChange: e => app.contacts.choose(e.target.value)
        },
        !contact && h('option', { value: '' }, '请选择联系人'),
        ...s.contacts.map(c => h('option', { key: c.id, value: c.id }, c.target + (c.isSample ? '（示例）' : '')))
      )
    );

  return function Header({ s, contact }) {
    return h(
      'header',
      { className: 'rn-head' },
      h(
        'div',
        { className: 'rn-identity-strip' },
        contact
          ? h(HeadAvatar, { contact })
          : h(
              'span',
              { className: 'rn-identity-avatar brand', 'aria-hidden': true },
              h(Icon, { name: 'book', size: 22 })
            ),
        h(
          'div',
          { className: 'rn-identity' },
          s.contacts.length > 1
            ? h(NameSwitcher, { s, contact })
            : h('strong', { className: 'rn-identity-name' }, contact ? contact.target : '关系手记'),
          contact
            ? h(HeadSummary, { contact })
            : h('p', { className: 'rn-head-sub' }, h('span', null, '导入一段聊天，开始记录你们的关系'))
        )
      ),
      h(
        'div',
        { className: 'rn-head-tools' },
        contact && h(Pulse, { contact }),
        !s.contacts.length &&
          button(
            h(React.Fragment, null, h(Icon, { name: 'import', size: 18 }), '导入聊天'),
            () => nav('import', 'file'),
            { className: 'primary' }
          ),
        h(SettingsMenu)
      )
    );
  };
}
