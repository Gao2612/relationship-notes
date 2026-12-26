// 「沟通」页：会话列表、聊天历史与草稿、沟通工具三栏。
import { sessionPaneLayout } from '../../ui/session-layout.js';
import { createAvatars, selfAvatarOf, targetAvatarOf } from './avatars.js';
import { createDraft } from './draft.js';
import { createHistory } from './history.js';
import { createTools } from './tools.js';

export function createRepliesPage(app) {
  const { React, h, nav } = app,
    { button, empty } = app.ui;
  const avatars = createAvatars(app),
    { avatar, saveImage, imageInput } = avatars,
    History = createHistory(app, avatars),
    { Draft, Compose } = createDraft(app),
    Tools = createTools(app, avatars);

  /** 三栏的可见性。断点与样式中的容器查询一致，按钮状态按“实际是否可见”计算。 */
  function usePaneLayout() {
    const [listHidden, setListHidden] = React.useState(false),
      [listDrawer, setListDrawer] = React.useState(false),
      [toolsOpen, setToolsOpen] = React.useState(false),
      [toolsHidden, setToolsHidden] = React.useState(false),
      [width, setWidth] = React.useState(0),
      shell = React.useRef(null);
    React.useLayoutEffect(() => {
      const node = shell.current,
        measure = () => setWidth(Math.round(node.getBoundingClientRect().width));
      measure();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(measure);
      observer.observe(node);
      return () => observer.disconnect();
    }, []);
    const layout = sessionPaneLayout(width, { listHidden, listDrawer, toolsOpen, toolsHidden }),
      drawerOpen = layout.listVisible && layout.listMode === 'drawer';
    React.useEffect(() => {
      if (!drawerOpen) return;
      const onKey = e => {
        if (e.key === 'Escape') setListDrawer(false);
      };
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    }, [drawerOpen]);
    return {
      ...layout,
      shell,
      drawerOpen,
      closeDrawer: () => setListDrawer(false),
      toggleList: () => (layout.listMode === 'drawer' ? setListDrawer(!listDrawer) : setListHidden(!listHidden)),
      toggleTools: () => (layout.toolsMode === 'overlay' ? setToolsOpen(!toolsOpen) : setToolsHidden(!toolsHidden))
    };
  }

  const ContactList = ({ s, contact, onChoose }) =>
    h(
      'aside',
      {
        className: 'rn-session-pane rn-session-list-pane',
        id: 'rn-session-list',
        'aria-label': '会话列表',
        style: { gridArea: 'list', minWidth: 0 }
      },
      h(
        'div',
        { className: 'rn-session-list' },
        h('h3', null, '会话'),
        ...s.contacts.map(item =>
          h(
            'button',
            {
              type: 'button',
              className: 'rn-session-contact',
              key: item.id,
              'aria-current': item.id === contact.id ? 'true' : undefined,
              onClick: () => onChoose(item.id)
            },
            avatar(targetAvatarOf(item), item.target),
            h('span', { className: 'rn-session-contact-copy' }, h('strong', null, item.target))
          )
        ),
        h(
          'div',
          { className: 'rn-session-links' },
          h('h3', null, '相关页面'),
          button('关系观察', () => nav('behavior', 'metrics')),
          button('每日历程', () => nav('behavior', 'daily'))
        )
      )
    );

  const Header = ({ contact, layout, selfInput, targetInput }) => {
    const avatarButton = (title, input, file, name) =>
      button(avatar(file, name), () => input.current?.click(), { title, style: { padding: 0, border: 0 } });
    const listLabel = layout.listVisible ? '隐藏会话列表' : '显示会话列表';
    return h(
      'header',
      { className: 'rn-session-pane rn-session-header' },
      avatarButton('更换对方头像', targetInput, targetAvatarOf(contact), contact.target),
      avatarButton('更换我的头像', selfInput, selfAvatarOf(contact), contact.self),
      h('div', { className: 'rn-session-heading' }, h('strong', null, contact.target)),
      button('☰ 列表', layout.toggleList, {
        'aria-pressed': layout.listVisible,
        'aria-expanded': layout.listVisible,
        'aria-label': listLabel,
        title: listLabel
      }),
      button(layout.toolsVisible ? '收起工具' : '工具', layout.toggleTools, {
        'aria-pressed': layout.toolsVisible,
        'aria-expanded': layout.toolsVisible,
        title: layout.toolsVisible ? '收起沟通工具与头像' : '显示沟通工具与头像'
      })
    );
  };

  function Session({ s, contact }) {
    const layout = usePaneLayout(),
      selfInput = React.useRef(null),
      targetInput = React.useRef(null);
    const avatarInput = (ref, label, field, saved) =>
      imageInput({
        ref,
        className: 'rn-session-avatar-input',
        'aria-label': label,
        onFile: file => saveImage(contact.id, field, file, { failed: '头像读取失败，请重新选择。', saved })
      });
    const avatarInputs = h(
      'div',
      { className: 'rn-session-avatar-actions' },
      avatarInput(selfInput, '设置我的头像', 'selfAvatarData', '你的头像已保存。'),
      avatarInput(targetInput, '设置对方头像', 'targetAvatarData', '对方头像已保存。')
    );
    return h(
      'div',
      { ref: layout.shell, className: 'rn-session-shell ' + layout.classes.join(' ') },
      h(
        'div',
        {
          className: 'rn-session',
          style: {
            display: 'grid',
            gridTemplateColumns: '190px minmax(0,1fr) 250px',
            gridTemplateAreas: '"list main right"',
            width: '100%',
            minWidth: 0,
            gap: 14
          }
        },
        layout.drawerOpen &&
          h('div', { className: 'rn-session-scrim', 'aria-hidden': true, onClick: layout.closeDrawer }),
        h(ContactList, {
          s,
          contact,
          onChoose: id => {
            app.contacts.choose(id);
            layout.closeDrawer();
          }
        }),
        h(
          'main',
          {
            className: 'rn-session-main',
            style: { gridArea: 'main', display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }
          },
          h(Header, { contact, layout, selfInput, targetInput }),
          h(History, { contact, draftShown: Boolean(s.draft) }),
          h(Draft, { s, contact }),
          h(Compose, { s })
        ),
        h(Tools, { s, contact, avatarInputs })
      )
    );
  }

  return function RepliesPage({ s, contact }) {
    return contact ? h(Session, { s, contact }) : empty();
  };
}
