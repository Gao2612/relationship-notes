// 工作区外壳：页头、两级导航、来源筛选、后台分析等待，以及各页面的切换。
import { messageChannel } from '../../chat/channels.js';
import { hostCss } from '../../ui/styles.js';
import { createBehaviorPage } from '../behavior/index.js';
import { createGoalsPage } from '../goals.js';
import { createImportPage } from '../import.js';
import { createProfilePage } from '../profile.js';
import { createRepliesPage } from '../replies/index.js';
import { createSettingsPage } from '../settings/index.js';
import { createHeader } from './header.js';
import { createStartGuide } from './start-guide.js';
import { createStatusToast } from './status-toast.js';
import { createTabStrip } from './tab-strip.js';

const SOURCES = [
  ['all', '全部'],
  ['wechat', '微信'],
  ['qq', 'QQ']
];

/** 只含某个来源消息的联系人视图。按联系人缓存：每次新建消息数组会让所有分析缓存失效。 */
function createSourceViews() {
  const views = new WeakMap();
  return (contact, source) => {
    const cached = views.get(contact)?.[source];
    if (cached) return cached;
    const messages = contact.messages.filter(m => messageChannel(m) === source),
      view = {
        ...contact,
        messages,
        pairCount: messages.filter(m => m.sender === contact.self || m.sender === contact.target).length,
        timelineAnalysis: {}
      };
    views.set(contact, { ...views.get(contact), [source]: view });
    return view;
  };
}

export function createShell(app) {
  const { React, h, E, offload, store, set, nav, views } = app,
    { box, button } = app.ui;
  const pages = {
    import: createImportPage(app),
    profile: createProfilePage(app),
    behavior: createBehaviorPage(app),
    goals: createGoalsPage(app),
    replies: createRepliesPage(app),
    settings: createSettingsPage(app)
  };
  const Header = createHeader(app),
    TabStrip = createTabStrip(app),
    StartGuide = createStartGuide(app),
    StatusToast = createStatusToast(app),
    sourceView = createSourceViews();

  /** 切换页面后的焦点：键盘切标签时留在标签上，页内跳转时移到内容区，鼠标点标签时不动。 */
  function useRouteFocus(route) {
    const panel = React.useRef(null),
      mode = React.useRef('panel'),
      mounted = React.useRef(false),
      page = route.item.id;
    React.useEffect(() => {
      if (!mounted.current) {
        mounted.current = true;
        return;
      }
      const node = panel.current;
      // 页面切换时的一次短淡入；减少动态效果时跳过。
      if (
        node?.animate &&
        !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
      )
        node.animate(
          [
            { opacity: 0, transform: 'translateY(6px)' },
            { opacity: 1, transform: 'none' }
          ],
          { duration: 220, easing: 'cubic-bezier(.2,.7,.2,1)' }
        );
      const target = mode.current;
      mode.current = 'panel';
      if (target === 'none') return;
      const tabId = {
        context: 'rn-tab-rn-context-tabs-' + page + '__' + route.tab,
        group: 'rn-tab-rn-group-tabs-' + route.group.id
      }[target];
      const focusable = tabId ? document.getElementById(tabId) : node;
      focusable?.focus?.({ preventScroll: true });
    }, [route.group.id, page, route.tab]);
    return { panel, keepFocusOn: value => (mode.current = value) };
  }

  const SourceFilter = ({ contact, choice }) => {
    const qq = contact.messages.filter(m => messageChannel(m) === 'qq').length,
      counts = { all: contact.messages.length, qq, wechat: contact.messages.length - qq };
    return h(
      'div',
      {
        className: 'rn-actions rn-source-filter',
        role: 'group',
        'aria-label': '记录来源',
        style: { marginBottom: 16 }
      },
      ...SOURCES.map(([key, label]) =>
        button(`${label} ${counts[key]} 条`, () => set({ recordSource: key }), {
          key,
          'aria-pressed': choice === key,
          disabled: key !== 'all' && choice !== key && !counts[key],
          title: key !== 'all' && !counts[key] ? '该来源暂无记录' : undefined
        })
      )
    );
  };

  /** 大联系人在后台分析完成前，需要整段分析的页面先显示等待，避免主线程卡住数秒。 */
  const analysisWaiting = contact =>
    box(
      '正在后台分析',
      h(
        'p',
        { role: 'status', className: 'rn-muted' },
        `正在后台分析 ${contact.messages.length} 条消息，完成后自动显示；其他页面可以照常使用。`
      )
    );

  function useWorkspaceState() {
    // 后台分析完成时也要重渲染：等待中的页面据此换成结果。
    React.useSyncExternalStore(offload.subscribe, offload.version, offload.version);
    return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  }

  return function Page() {
    const s = useWorkspaceState(),
      contact = app.contacts.selected(s),
      route = E.resolveNavigation(s.feature, s.tab),
      { group, item, tab } = route,
      { panel, keepFocusOn } = useRouteFocus(route);
    const filterable = contact && item.id === 'behavior' && tab !== 'insight',
      choice = s.recordSource || 'all',
      shown = filterable && choice !== 'all' ? sourceView(contact, choice) : contact;
    React.useEffect(() => {
      if (item.id === 'replies' || (item.id === 'behavior' && tab === 'insight')) app.models.load();
    }, [item.id, tab]);
    React.useEffect(() => {
      if (contact) offload.warm(contact);
      if (shown && shown !== contact) offload.warm(shown);
    });

    const needsAnalysis = item.id === 'behavior' || (item.id === 'profile' && tab === 'stage'),
      firstUse = !s.contacts.length && item.id === 'profile' && tab === 'basic';
    let content;
    if (firstUse) content = h(StartGuide);
    else if (contact && needsAnalysis && !E.isAnalysisReady(shown)) content = analysisWaiting(shown);
    else content = h(pages[item.id], { s, contact: shown, tab });

    const openGroup = (id, byKeyboard) => {
      const first = E.NAVIGATION.find(entry => entry.id === id)?.items.find(entry => !entry.hidden);
      if (!first) return;
      keepFocusOn(byKeyboard ? 'group' : 'none');
      nav(first.id, first.tabs[0][0]);
    };
    const openTab = (key, byKeyboard) => {
      keepFocusOn(byKeyboard ? 'context' : 'none');
      nav(...key.split('__'));
    };
    const tabs = E.groupTabs(group);
    return h(
      'main',
      {
        className: 'rnw',
        style: {
          '--rn-font': (s.displayFontSize || 13) + 'px',
          '--rn-gap': s.displayDensity === 'compact' ? '8px' : '14px'
        }
      },
      h('style', null, hostCss),
      h(Header, { s, contact, group }),
      h(TabStrip, {
        label: '主导航',
        items: E.NAVIGATION.map(entry => [entry.id, entry.label, entry.id]),
        selected: group.id,
        onSelect: openGroup,
        className: 'rn-group-tabs'
      }),
      h('div', { className: 'rn-page-head' }, h('h1', null, item.label)),
      tabs.length > 1 &&
        h(TabStrip, {
          label: group.label + '页面',
          items: tabs.map(entry => [entry.key, entry.label]),
          selected: item.id + '__' + tab,
          onSelect: openTab,
          className: 'rn-context-tabs'
        }),
      h(
        'div',
        {
          id: 'rn-panel',
          ref: panel,
          tabIndex: -1,
          style: { width: '100%', minWidth: 0, maxWidth: 'none' },
          role: 'tabpanel',
          'aria-label': item.label
        },
        filterable && h(SourceFilter, { contact, choice }),
        content
      ),
      h(views.AutoAnalysisStatusView, {
        contacts: s.contacts,
        timeline: {
          contactId: s.timelineAnalysisContact,
          progress: s.timelineAnalysisProgress,
          done: s.timelineAnalysisDone,
          total: s.timelineAnalysisTotal
        },
        onPause: app.autoAnalysis.pause,
        onResume: app.autoAnalysis.resume
      }),
      s.evidenceContext &&
        h(views.EvidenceContextView, {
          contact: s.contacts.find(c => c.id === s.evidenceContext.contactId),
          reference: s.evidenceContext.reference,
          onClose: () => set({ evidenceContext: null })
        }),
      s.status &&
        h(StatusToast, {
          text: s.status,
          busy: Boolean(s.replyBusy || s.profileBusy || s.importBusy || s.modelBusy || s.timelineAnalysisContact),
          onClose: () => set({ status: '' })
        })
    );
  };
}
