// 聊天历史：只渲染一段窗口，滚到两端时向前 / 向后加载；支持搜索、按日期跳转、双击选作生成背景。
import { messageChannel } from '../../chat/channels.js';
import { formatChatDayKey, formatChatTimestamp } from '../../ui/format.js';
import { mediaKind, MEDIA_LABELS } from '../../ui/media.js';
import { selfAvatarOf, targetAvatarOf } from './avatars.js';

const CHUNK = 120,
  WINDOW = CHUNK * 3,
  /** 跳转到某条时，在它前面多渲染几条。 */
  LEAD = 20,
  EDGE_PX = 24,
  /** 双击一条消息时，连同它之前共取多少条作为生成背景。 */
  CONTEXT_MESSAGES = 12;
const SOURCES = [
  ['all', '全部'],
  ['qq', 'QQ'],
  ['wechat', '微信']
];

const dayOf = message => formatChatDayKey(message.timestamp);
/** 等 React 提交并完成布局后再滚动。 */
const afterLayout = action => requestAnimationFrame(() => requestAnimationFrame(action));

export function createHistory(app, { avatar }) {
  const { React, h, set, mediaUrl } = app,
    { button, select } = app.ui;

  const placeholder = label => h('span', { className: 'rn-media-placeholder' }, `【${label}】`);

  const mediaElement = (kind, src, label) => {
    if (kind === 'image' || kind === 'sticker')
      return h('img', { className: 'rn-session-media', src, alt: `【${label}】`, loading: 'lazy' });
    if (kind === 'video')
      return h('video', { className: 'rn-session-media video', src, controls: true, preload: 'metadata' });
    if (kind === 'audio')
      return h('audio', { className: 'rn-session-media audio', src, controls: true, preload: 'none' });
    return null;
  };
  const attachmentView = (attachment, index, inferredKind) => {
    const kind = attachment.kind === 'file' ? inferredKind || attachment.kind : attachment.kind || 'file',
      label = MEDIA_LABELS[kind] || '文件';
    return h(
      'div',
      { key: index },
      placeholder(label),
      attachment.file && mediaElement(kind, mediaUrl(attachment.file), label)
    );
  };

  const bubble = message => {
    const attachments = message.attachments || [],
      kind = mediaKind(message),
      onlyPlaceholder = kind && /^【[^】]+】$/.test(message.text?.trim() || '');
    return h(
      'div',
      { className: 'rn-session-bubble' },
      message.text && !onlyPlaceholder && h('div', { className: 'rn-session-bubble-text' }, message.text),
      ...attachments.map((attachment, i) => attachmentView(attachment, i, kind)),
      !attachments.length && kind ? placeholder(MEDIA_LABELS[kind] || '文件') : null,
      !message.text && !attachments.length && !kind ? placeholder('消息') : null
    );
  };

  const messageRow = (contact, message, index, onPick) => {
    const own = message.sender === contact.self,
      time = formatChatTimestamp(message.timestamp);
    return h(
      'article',
      {
        className: 'rn-session-message ' + (own ? 'self' : 'other'),
        key: 'message-' + index,
        'data-message-index': index,
        onDoubleClick: () => onPick(message)
      },
      avatar(own ? selfAvatarOf(contact) : targetAvatarOf(contact), message.sender),
      h(
        'div',
        { className: 'rn-session-message-body' },
        h(
          'div',
          { className: 'rn-session-message-meta' },
          h('span', null, message.sender),
          time && h('time', null, time)
        ),
        bubble(message)
      )
    );
  };

  /** 消息行，每天开头插入一条日期分隔。 */
  const rowsOf = (contact, messages, offset, onPick) => {
    const rows = [];
    let previous = '';
    messages.forEach((message, i) => {
      const index = offset + i,
        date = dayOf(message);
      if (date !== previous) {
        rows.push(h('div', { className: 'rn-session-day', 'data-date': date, key: 'day-' + index }, date));
        previous = date;
      }
      rows.push(messageRow(contact, message, index, onPick));
    });
    return rows;
  };

  /** 历史窗口的起点与滚动位置。加载更早 / 更新的消息时，用锚点让正在看的那条保持原位。 */
  function useHistoryWindow({ messages, resetKey, count, draftShown, searching }) {
    const latestStart = Math.max(0, messages.length - CHUNK),
      [start, setStart] = React.useState(latestStart),
      pane = React.useRef(null),
      anchor = React.useRef(null),
      restored = React.useRef(''),
      /** 是否停在最新一条：草稿区展开、消息渲染出实际高度后，都要继续停在底部。 */
      pinned = React.useRef(true);
    const toBottom = (frames = 6) => {
      const node = pane.current;
      if (!node) return;
      pinned.current = true;
      node.scrollTop = node.scrollHeight;
      // 屏外消息按估算高度占位（content-visibility），露出后总高会变，再校正几帧。
      if (frames) requestAnimationFrame(() => toBottom(frames - 1));
    };
    const topOf = node => node.getBoundingClientRect().top - pane.current.getBoundingClientRect().top;
    const rowAt = index => pane.current?.querySelector('[data-message-index="' + index + '"]');

    React.useLayoutEffect(() => {
      const node = pane.current;
      if (!node) return;
      if (restored.current !== resetKey) {
        restored.current = resetKey;
        toBottom();
        return;
      }
      if (anchor.current) {
        const row = rowAt(anchor.current.index);
        if (row) node.scrollTop += topOf(row) - anchor.current.offset;
        anchor.current = null;
        return;
      }
      if (searching) node.scrollTop = 0;
      else toBottom();
    }, [resetKey, count, draftShown, start, searching]);
    React.useEffect(() => {
      setStart(latestStart);
    }, [resetKey, count]);

    React.useEffect(() => {
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => {
        if (pinned.current && pane.current) pane.current.scrollTop = pane.current.scrollHeight;
      });
      observer.observe(pane.current);
      return () => observer.disconnect();
    }, []);

    const shift = nextStart => {
      if (anchor.current || nextStart === start) return;
      const top = pane.current.getBoundingClientRect().top,
        row = [...pane.current.querySelectorAll('[data-message-index]')].find(
          node => node.getBoundingClientRect().bottom > top
        );
      if (row) anchor.current = { index: row.dataset.messageIndex, offset: topOf(row) };
      setStart(nextStart);
    };
    return {
      start,
      pane,
      onScroll() {
        const node = pane.current;
        pinned.current = node.scrollHeight - node.scrollTop - node.clientHeight <= EDGE_PX;
        if (node.scrollTop <= EDGE_PX) shift(Math.max(0, start - CHUNK));
        else if (node.scrollHeight - node.scrollTop - node.clientHeight <= EDGE_PX && start + WINDOW < messages.length)
          shift(Math.min(latestStart, start + CHUNK));
      },
      showLatest() {
        setStart(latestStart);
        requestAnimationFrame(() => toBottom());
      },
      /** 渲染包含 index 的一段，再把它滚到顶部。 */
      showIndex(index) {
        anchor.current = null;
        setStart(Math.max(0, index - LEAD));
        afterLayout(() => {
          const row = rowAt(index);
          if (row) pane.current.scrollTop += topOf(row);
        });
      },
      showDate(index, date) {
        anchor.current = null;
        setStart(Math.max(0, index - LEAD));
        afterLayout(() =>
          pane.current?.querySelector('[data-date="' + date + '"]')?.scrollIntoView({ block: 'start' })
        );
      }
    };
  }

  return function History({ contact, draftShown }) {
    const [search, setSearch] = React.useState(''),
      [jumpDate, setJumpDate] = React.useState(''),
      [channel, setChannel] = React.useState('all');
    const messages = React.useMemo(
      () =>
        contact.messages.filter(
          m =>
            (m.sender === contact.self || m.sender === contact.target) &&
            (channel === 'all' || messageChannel(m) === channel)
        ),
      [contact.messages, contact.self, contact.target, channel]
    );
    const query = search.trim().toLowerCase(),
      view = useHistoryWindow({
        messages,
        resetKey: contact.id + ':' + channel,
        count: contact.messages.length,
        draftShown,
        searching: query
      });
    const jumpTo = value => {
      setJumpDate(value);
      if (!value) return;
      setSearch('');
      const index = messages.findIndex(m => dayOf(m) >= value);
      if (index < 0) set({ status: '该日期之后没有记录。' });
      else view.showDate(index, dayOf(messages[index]));
    };
    const pick = message => {
      const index = messages.indexOf(message);
      if (query) {
        setSearch('');
        view.showIndex(index);
      }
      set({
        replyContextMessages: messages.slice(Math.max(0, index + 1 - CONTEXT_MESSAGES), index + 1),
        status: '已选择这段对话作为生成背景。'
      });
    };
    const shown = query
        ? messages.filter(m =>
            String(m.text || '')
              .toLowerCase()
              .includes(query)
          )
        : messages.slice(view.start, view.start + WINDOW),
      rows = rowsOf(contact, shown, view.start, pick);
    return h(
      React.Fragment,
      null,
      h(
        'div',
        { className: 'rn-history-toolbar' },
        select('来源', channel, SOURCES, setChannel),
        h('input', {
          type: 'search',
          value: search,
          onChange: e => setSearch(e.target.value),
          placeholder: '搜索聊天记录',
          'aria-label': '搜索聊天记录'
        }),
        h('input', {
          type: 'date',
          value: jumpDate,
          onChange: e => jumpTo(e.target.value),
          'aria-label': '跳转日期'
        }),
        button('最新', () => {
          setSearch('');
          view.showLatest();
        })
      ),
      h(
        'section',
        {
          className: 'rn-session-history',
          'aria-label': '聊天历史',
          ref: view.pane,
          onScroll: () => {
            if (!query) view.onScroll();
          }
        },
        ...(rows.length ? rows : [h('p', { className: 'rn-muted', key: 'empty' }, '还没有双方聊天记录。')])
      )
    );
  };
}
