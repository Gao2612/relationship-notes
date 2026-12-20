// 「沟通」页（会话、回复建议、AI 聊天分析）
// 从 workspace.js 拆出。deps() 在渲染时取 createPlugin / apply 中的共享工具与状态（见 workspace.js 中的调用处）。
import { formatChatDayKey, formatChatTimestamp } from '../workspace-format.js';

export function createRepliesPage(deps) {
  return function Replies({ s, contact }) {
    const {
      DraftEditor,
      E,
      InterpretationView,
      React,
      ReplyFeedbackView,
      TopicSuggestionsView,
      analyzeTimeline,
      button,
      cancelTimelineRun,
      chooseContact,
      empty,
      emptyMessages,
      generate,
      h,
      historyViews,
      localFileUrl,
      mediaLabels,
      messageMediaKind,
      muted,
      nav,
      select,
      selected,
      set,
      showEvidence,
      source,
      store
    } = deps();
    const formatTimestamp = formatChatTimestamp;
    const nextSuggestions = React.useMemo(
      () => E.suggestNextSteps({ ...contact, selfProfile: s.selfProfile }),
      [contact?.messages, contact?.profileSummary, contact?.topicFeedback, s.selfProfile]
    );
    const [toolsOpen, setToolsOpen] = React.useState(false),
      [listHidden, setListHidden] = React.useState(false),
      [messagePreview, setMessagePreview] = React.useState(null);
    const [search, setSearch] = React.useState(''),
      [jumpDate, setJumpDate] = React.useState(''),
      [messageSide, setMessageSide] = React.useState('target'),
      [messageText, setMessageText] = React.useState(''),
      [messageTime, setMessageTime] = React.useState(''),
      [chatSource, setChatSource] = React.useState('all');
    const photoInput = React.useRef(null),
      selfAvatarInput = React.useRef(null),
      targetAvatarInput = React.useRef(null),
      historyRef = React.useRef(null),
      [recordOpen, setRecordOpen] = React.useState(false),
      messageCount = contact?.messages?.length || 0,
      contactMessages = contact?.messages || emptyMessages;
    const latestMessages = React.useMemo(
      () =>
        contact
          ? contactMessages.filter(
              message =>
                (message.sender === contact.self || message.sender === contact.target) &&
                (chatSource === 'all' ||
                  (chatSource === 'qq'
                    ? /QQ/i.test((message.file || '') + ' ' + (message.source || ''))
                    : !/QQ/i.test((message.file || '') + ' ' + (message.source || ''))))
            )
          : emptyMessages,
      [contactMessages, contact?.self, contact?.target, chatSource]
    );
    const historyChunkSize = 120,
      [historyStart, setHistoryStart] = React.useState(() => Math.max(0, latestMessages.length - historyChunkSize)),
      historyAnchor = React.useRef(null),
      restoredHistory = React.useRef(false);
    const rememberAnchor = () => {
      const pane = historyRef.current;
      if (!pane) return;
      const top = pane.getBoundingClientRect().top,
        row = [...pane.querySelectorAll('[data-message-index]')].find(
          node => node.getBoundingClientRect().bottom > top
        );
      if (row)
        historyAnchor.current = { index: row.dataset.messageIndex, offset: row.getBoundingClientRect().top - top };
    };
    const loadOlder = () => {
      if (historyStart <= 0 || historyAnchor.current) return;
      rememberAnchor();
      setHistoryStart(start => Math.max(0, start - historyChunkSize));
    };
    const loadNewer = () => {
      if (historyStart + 360 >= latestMessages.length || historyAnchor.current) return;
      rememberAnchor();
      setHistoryStart(start =>
        Math.min(Math.max(0, latestMessages.length - historyChunkSize), start + historyChunkSize)
      );
    };
    const daily = React.useMemo(
      () =>
        contact && (!E.isAnalysisReady || E.isAnalysisReady(contact))
          ? E.analyzeDailyTimeline(contactMessages, contact.self, contact.target, contact.interactionCorrections || [])
          : { days: [] },
      [
        contactMessages,
        contact?.self,
        contact?.target,
        contact?.interactionCorrections,
        !E.isAnalysisReady || E.isAnalysisReady(contact)
      ]
    );
    React.useLayoutEffect(() => {
      const pane = historyRef.current;
      if (!pane) return;
      if (restoredHistory.current !== contact?.id + ':' + chatSource) {
        restoredHistory.current = contact?.id + ':' + chatSource;
        pane.scrollTop = pane.scrollHeight;
        return;
      }
      const anchor = historyAnchor.current;
      if (anchor) {
        const row = pane.querySelector('[data-message-index="' + anchor.index + '"]');
        if (row) pane.scrollTop += row.getBoundingClientRect().top - pane.getBoundingClientRect().top - anchor.offset;
        historyAnchor.current = null;
        return;
      }
      pane.scrollTop = search.trim() ? 0 : pane.scrollHeight;
    }, [contact?.id, messageCount, Boolean(s.draft), historyStart, search, chatSource]);
    React.useEffect(() => {
      setHistoryStart(Math.max(0, latestMessages.length - historyChunkSize));
    }, [contact?.id, messageCount, chatSource]);
    const [listDrawer, setListDrawer] = React.useState(false),
      [toolsHidden, setToolsHidden] = React.useState(false),
      [shellWidth, setShellWidth] = React.useState(0),
      shellRef = React.useRef(null);
    // 与样式中的容器断点一致：>900 三栏；621–900 隐藏列表；≤620 只保留聊天栏。按钮状态按“实际是否可见”计算。
    (React.useLayoutEffect || React.useEffect)(() => {
      const node = shellRef.current;
      if (!node) return;
      const measure = () => setShellWidth(Math.round(node.getBoundingClientRect().width));
      measure();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(measure);
      observer.observe(node);
      return () => observer.disconnect();
    }, [Boolean(contact)]);
    const layout = E.sessionPaneLayout(shellWidth, { listHidden, listDrawer, toolsOpen, toolsHidden });
    const toggleList = () => {
      if (layout.listMode === 'drawer') setListDrawer(!listDrawer);
      else setListHidden(!listHidden);
    };
    const toggleTools = () => {
      if (layout.toolsMode === 'overlay') setToolsOpen(!toolsOpen);
      else setToolsHidden(!toolsHidden);
    };
    React.useEffect(() => {
      if (!layout.listVisible || layout.listMode !== 'drawer') return;
      const onKey = e => {
        if (e.key === 'Escape') setListDrawer(false);
      };
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    }, [layout.listVisible, layout.listMode]);
    if (!contact) return empty();
    const provider = s.models.find(p => p.id === s.provider),
      modelOptions = (provider?.models || [])
        .map(m => {
          const id = typeof m === 'string' ? m : m?.id || m?.modelId || m?.model_id || m?.model || m?.name;
          return typeof id === 'string' && id.trim()
            ? [id.trim(), typeof m === 'string' ? m : m.displayName || m.name || id.trim()]
            : null;
        })
        .filter(Boolean),
      lastDay = daily.days.at(-1),
      latestAffinity = [...daily.days].reverse().find(day => day.affinityScore !== null);
    const stamp = message => formatTimestamp(message.timestamp);
    const dayKey = message => formatChatDayKey(message.timestamp);
    const fileAvatar = (file, name) => {
      const src = typeof file === 'string' ? file : file ? localFileUrl(file) : '';
      return h(
        'span',
        { className: 'rn-session-avatar' },
        src ? h('img', { src, alt: name + ' 头像' }) : Array.from(name || '?')[0]
      );
    };
    const updateContact = patch => {
      const current = store.getSnapshot();
      set({ contacts: current.contacts.map(item => (item.id === contact.id ? { ...item, ...patch } : item)) });
    };
    const choosePhoto = file => {
      if (!file) return;
      if (!file.type.startsWith('image/') || file.size > 12 * 1024 * 1024) {
        set({ status: '请选择 12 MiB 以内的图片文件。' });
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => set({ status: '图片读取失败，请重新选择。' });
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          updateContact({ sessionPhoto: reader.result });
          set({ status: '展示图片已更新。' });
        }
      };
      reader.readAsDataURL(file);
    };
    const chooseAvatar = (file, side) => {
      if (!file) return;
      if (!file.type.startsWith('image/') || file.size > 12 * 1024 * 1024) {
        set({ status: '请选择 12 MiB 以内的图片文件。' });
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => set({ status: '头像读取失败，请重新选择。' });
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          updateContact(side === 'self' ? { selfAvatarData: reader.result } : { targetAvatarData: reader.result });
          set({ status: (side === 'self' ? '你的' : '对方') + '头像已保存。' });
        }
      };
      reader.readAsDataURL(file);
    };
    const previewMedia = (attachment, index, inferredKind) => {
      const kind = attachment.kind === 'file' ? inferredKind || attachment.kind : attachment.kind || 'file',
        label = mediaLabels[kind] || '文件',
        url = attachment.file ? localFileUrl(attachment.file) : '';
      return h(
        'div',
        { key: index },
        h('span', { className: 'rn-media-placeholder' }, `【${label}】`),
        url && (kind === 'image' || kind === 'sticker')
          ? h('img', { className: 'rn-session-media', src: url, alt: `【${label}】`, loading: 'lazy' })
          : url && kind === 'video'
            ? h('video', { className: 'rn-session-media video', src: url, controls: true, preload: 'metadata' })
            : url && kind === 'audio'
              ? h('audio', { className: 'rn-session-media audio', src: url, controls: true, preload: 'none' })
              : null
      );
    };
    const mediaFallback = message => {
      const kind = messageMediaKind(message);
      return kind ? h('span', { className: 'rn-media-placeholder' }, `【${mediaLabels[kind] || '文件'}】`) : null;
    };
    const visibleMessages = search.trim()
      ? latestMessages.filter(m =>
          String(m.text || '')
            .toLowerCase()
            .includes(search.trim().toLowerCase())
        )
      : latestMessages;
    const jumpToDate = value => {
      setJumpDate(value);
      if (!value) return;
      setSearch('');
      const index = latestMessages.findIndex(m => dayKey(m) >= value);
      if (index < 0) {
        set({ status: '该日期之后没有记录。' });
        return;
      }
      historyAnchor.current = null;
      setHistoryStart(Math.max(0, index - 20));
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          historyRef.current
            ?.querySelector('[data-date="' + dayKey(latestMessages[index]) + '"]')
            ?.scrollIntoView({ block: 'start' })
        )
      );
    };
    const addMessage = () => {
      if (!messageText.trim()) return;
      if (!messagePreview) {
        const lines = messageText.split(/\r?\n/).filter(line => line.trim()),
          recognized = lines.map(line => {
            const match = /^([^：:]{1,30})[：:]\s*(.+)$/.exec(line);
            return match && ['我', contact.self, contact.target, '对方'].includes(match[1])
              ? {
                  sender: match[1] === '我' || match[1] === contact.self ? contact.self : contact.target,
                  text: match[2]
                }
              : null;
          });
        setMessagePreview(
          recognized.length > 1 && recognized.every(Boolean)
            ? recognized
            : [{ sender: messageSide === 'self' ? contact.self : contact.target, text: messageText.trim() }]
        );
        return;
      }
      const current = store.getSnapshot(),
        active = selected(current),
        timestamp = messageTime
          ? messageTime.replace('T', ' ')
          : new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai', hour12: false });
      const message = {
          sender: messageSide === 'self' ? active.self : active.target,
          text: messageText.trim(),
          timestamp,
          source: 'manual'
        },
        messages = E.sortChatMessages([...active.messages, ...messagePreview.map(row => ({ ...message, ...row }))]);
      set({
        contacts: current.contacts.map(c =>
          c.id === active.id
            ? {
                ...c,
                messages,
                pairCount: messages.filter(m => m.sender === c.self || m.sender === c.target).length,
                timelineAnalysis: Object.fromEntries(
                  Object.entries(c.timelineAnalysis || {}).filter(
                    ([date]) => String(date).split('#')[0] !== formatChatDayKey(timestamp)
                  )
                ),
                timelineAnalysisUpdatedAt: null,
                profileSummaryUpdatedAt: null
              }
            : c
        ),
        undoMessageContact: active,
        status: '新消息已加入时间线。'
      });
      setMessageText('');
      setMessagePreview(null);
      analyzeTimeline(active.id, { onlyDate: formatChatDayKey(timestamp) });
    };
    const history = [];
    let prior = '';
    visibleMessages
      .slice(search.trim() ? 0 : historyStart, search.trim() ? undefined : historyStart + 360)
      .forEach((message, visibleIndex) => {
        const index = historyStart + visibleIndex,
          date = dayKey(message);
        if (date !== prior) {
          history.push(h('div', { className: 'rn-session-day', 'data-date': date, key: 'day-' + index }, date));
          prior = date;
        }
        const own = message.sender === contact.self,
          attachments = message.attachments || [],
          kind = messageMediaKind(message),
          avatarFile = own
            ? contact.selfAvatarData || contact.selfAvatarFile
            : contact.targetAvatarData || contact.targetAvatarFile;
        history.push(
          h(
            'article',
            {
              className: 'rn-session-message ' + (own ? 'self' : 'other'),
              key: 'message-' + index,
              'data-message-index': index,
              onDoubleClick: () => {
                if (search.trim()) {
                  const found = latestMessages.indexOf(message);
                  setSearch('');
                  historyAnchor.current = null;
                  setHistoryStart(Math.max(0, found - 20));
                  requestAnimationFrame(() =>
                    requestAnimationFrame(() => {
                      const pane = historyRef.current,
                        row = pane?.querySelector('[data-message-index="' + found + '"]');
                      if (row) pane.scrollTop += row.getBoundingClientRect().top - pane.getBoundingClientRect().top;
                    })
                  );
                }
                set({
                  replyContextMessages: latestMessages.slice(
                    Math.max(0, latestMessages.indexOf(message) - 11),
                    latestMessages.indexOf(message) + 1
                  ),
                  status: '已选择这段对话作为生成背景。'
                });
              }
            },
            fileAvatar(avatarFile, message.sender),
            h(
              'div',
              { className: 'rn-session-message-body' },
              h(
                'div',
                { className: 'rn-session-message-meta' },
                h('span', null, message.sender),
                stamp(message) && h('time', null, stamp(message))
              ),
              h(
                'div',
                { className: 'rn-session-bubble' },
                message.text &&
                  !(kind && /^【[^】]+】$/.test(message.text.trim())) &&
                  h('div', { className: 'rn-session-bubble-text' }, message.text),
                ...attachments.map((attachment, i) => previewMedia(attachment, i, kind)),
                !attachments.length && kind ? mediaFallback(message) : null,
                !message.text && !attachments.length && !kind
                  ? h('span', { className: 'rn-media-placeholder' }, '【消息】')
                  : null
              )
            )
          )
        );
      });
    const saveExchange = () => {
      const current = store.getSnapshot(),
        active = selected(current),
        sent = (current.exchangeSent || current.draft || '').trim(),
        received = (current.exchangeReply || '').trim();
      if (!active || !sent || !received) {
        set({ status: '请填写实际发送内容和对方回复后再记录。' });
        return;
      }
      const timestamp = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai', hour12: false }),
        nextMessages = [
          ...active.messages,
          { sender: active.self, text: sent, timestamp, source: 'manual' },
          { sender: active.target, text: received, timestamp, source: 'manual' }
        ],
        targetMessages = nextMessages.filter(message => message.sender === active.target),
        updated = {
          ...active,
          timelineAnalysis: Object.fromEntries(
            Object.entries(active.timelineAnalysis || {}).filter(
              ([date]) => String(date).split('#')[0] !== formatChatDayKey(timestamp)
            )
          ),
          timelineAnalysisUpdatedAt: null,
          messages: nextMessages,
          pairCount: nextMessages.filter(message => message.sender === active.self || message.sender === active.target)
            .length,
          facts: E.extractFacts(targetMessages)
        },
        next = E.generateLocalDraft({
          ...updated,
          scenario: current.scenario,
          tone: current.tone,
          intent: current.intent
        });
      set({
        contacts: current.contacts.map(item => (item.id === active.id ? updated : item)),
        draft: next.draft,
        draftReason: next.reason,
        draftSource: '本地规则（根据新回复）',
        draftEvidence: next.evidence,
        exchangeSent: '',
        exchangeReply: '',
        status: `已把本轮实际往来加入 ${timestamp.slice(0, 10)} 的时间线；日历和每日统计已更新。`
      });
      setRecordOpen(false);
      analyzeTimeline(active.id, { onlyDate: formatChatDayKey(timestamp) });
    };
    const evidence = s.draftEvidence.map((item, i) =>
        h('div', { className: 'rn-message', key: i }, h('blockquote', null, item.quote), source(item.message))
      ),
      lastCount = lastDay?.messages.length ?? 0,
      latestScore = latestAffinity ? latestAffinity.affinityScore : null,
      photo = contact.sessionPhoto || '',
      targetAvatar =
        contact.targetAvatarData || (contact.targetAvatarFile ? localFileUrl(contact.targetAvatarFile) : '');
    const photoPane = photo
      ? h('img', { src: photo, alt: '会话展示图片', style: { objectFit: s.photoFit || 'cover' } })
      : h(
          'div',
          { className: 'rn-session-photo-empty' },
          h('span', { 'aria-hidden': true }, '▧'),
          h('span', null, '选择一张图片作为会话展示'),
          h(
            'button',
            {
              type: 'button',
              onClick: e => {
                e.stopPropagation();
                photoClick();
              }
            },
            '选择图片'
          )
        );
    const photoClick = () => photoInput.current?.click();
    const scenarioLabels = {
        continue: '继续当前话题',
        question: '轻量提问',
        invite: '发出邀请',
        boundary: '表达自己的边界'
      },
      toneLabels = { gentle: '真诚', casual: '轻松', concise: '简短', direct: '直接清晰' };
    const copyPrompt = async () => {
      const text =
        '请以「' +
        contact.self +
        '」的身份回复「' +
        contact.target +
        '」。场景：' +
        (scenarioLabels[s.scenario] || '继续当前话题') +
        '；语气：' +
        (toneLabels[s.tone] || '真诚') +
        '。' +
        (String(s.intent || '').trim()
          ? '我想表达的意思是：' + String(s.intent).trim() + '。'
          : '回复要具体、简短，不给对方下结论。') +
        '只依据聊天原文，不推测对方的真实想法；需要什么就直接说清，不靠试探或冷处理；鼓励对方按自己的意愿回应。';
      try {
        await navigator.clipboard.writeText(text);
        set({ status: '提示词已复制，可粘贴到 DSH 主对话使用。' });
      } catch {
        set({ status: '无法复制，请手动选中文字复制。' });
      }
    };
    return h(
      'div',
      { ref: shellRef, className: 'rn-session-shell ' + layout.classes.join(' ') },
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
        layout.listMode === 'drawer' &&
          layout.listVisible &&
          h('div', { className: 'rn-session-scrim', 'aria-hidden': true, onClick: () => setListDrawer(false) }),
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
                  onClick: () => {
                    chooseContact(item.id);
                    setListDrawer(false);
                  }
                },
                fileAvatar(item.targetAvatarData || item.targetAvatarFile, item.target),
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
        ),
        h(
          'main',
          {
            className: 'rn-session-main',
            style: { gridArea: 'main', display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }
          },
          h(
            'header',
            { className: 'rn-session-pane rn-session-header' },
            h(
              'button',
              {
                type: 'button',
                onClick: () => targetAvatarInput.current?.click(),
                title: '更换对方头像',
                style: { padding: 0, border: 0 }
              },
              fileAvatar(contact.targetAvatarData || contact.targetAvatarFile, contact.target)
            ),
            h(
              'button',
              {
                type: 'button',
                onClick: () => selfAvatarInput.current?.click(),
                title: '更换我的头像',
                style: { padding: 0, border: 0 }
              },
              fileAvatar(contact.selfAvatarData || contact.selfAvatarFile, contact.self)
            ),
            h('div', { className: 'rn-session-heading' }, h('strong', null, contact.target)),
            button('☰ 列表', toggleList, {
              'aria-pressed': layout.listVisible,
              'aria-expanded': layout.listVisible,
              'aria-label': layout.listVisible ? '隐藏会话列表' : '显示会话列表',
              title: layout.listVisible ? '隐藏会话列表' : '显示会话列表'
            }),
            button(layout.toolsVisible ? '收起工具' : '工具', toggleTools, {
              'aria-pressed': layout.toolsVisible,
              'aria-expanded': layout.toolsVisible,
              title: layout.toolsVisible ? '收起沟通工具与头像' : '显示沟通工具与头像'
            })
          ),
          h(
            'div',
            { className: 'rn-history-toolbar' },
            select(
              '来源',
              chatSource,
              [
                ['all', '全部'],
                ['qq', 'QQ'],
                ['wechat', '微信']
              ],
              setChatSource
            ),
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
              onChange: e => jumpToDate(e.target.value),
              'aria-label': '跳转日期'
            }),
            button('最新', () => {
              setSearch('');
              setHistoryStart(Math.max(0, latestMessages.length - historyChunkSize));
              requestAnimationFrame(() => {
                if (historyRef.current) historyRef.current.scrollTop = historyRef.current.scrollHeight;
              });
            })
          ),
          h(
            'section',
            {
              className: 'rn-session-history',
              'aria-label': '聊天历史',
              ref: historyRef,
              onScroll: event => {
                if (!search.trim())
                  historyViews.set(contact.id + ':' + chatSource, {
                    start: historyStart,
                    top: event.currentTarget.scrollTop,
                    count: messageCount
                  });
                if (!search.trim()) {
                  const pane = event.currentTarget;
                  if (pane.scrollTop <= 24) loadOlder();
                  else if (pane.scrollHeight - pane.scrollTop - pane.clientHeight <= 24) loadNewer();
                }
              }
            },
            ...(history.length ? history : [h('p', { className: 'rn-muted', key: 'empty' }, '还没有双方聊天记录。')])
          ),
          h(
            'div',
            { className: 'rn-session-draft' },
            h('strong', null, 'AI 草稿 · 未发送'),
            s.replyContextMessages && button('恢复最新对话', () => set({ replyContextMessages: null, status: '' })),
            (s.draftVersions || []).length > 0 &&
              h(
                'div',
                { className: 'rn-actions' },
                ...(s.draftVersions || []).map((v, i) =>
                  button(v.label, () => set({ draft: v.text }), { key: i, 'aria-pressed': s.draft === v.text })
                )
              ),
            !s.draft &&
              (!s.provider || !s.model) &&
              h(
                'div',
                { className: 'rn-empty' },
                h('strong', null, '尚未配置模型，暂时不能生成 AI 草稿'),
                muted(
                  '未配置模型时不会调用模型，也不会推断对方的真实想法；可以先用「生成本地草稿」按本地规则拼出模板。'
                ),
                h(
                  'div',
                  { className: 'rn-actions', style: { justifyContent: 'center' } },
                  button('去设置选择模型', () => nav('settings', 'general'), { className: 'primary' }),
                  button('复制提示词', copyPrompt),
                  h(
                    'details',
                    null,
                    h('summary', null, '查看如何配置'),
                    h(
                      'p',
                      null,
                      '设置 → 回复设置与模型授权 → 选择服务商与模型，保存后回到会话点「生成回复」。也可以把提示词粘贴到 DSH 主对话手动生成。'
                    )
                  )
                )
              ),
            s.draft
              ? h(DraftEditor, { value: s.draft, onChange: e => set({ draft: e.target.value }) })
              : h(
                  'p',
                  { className: 'rn-session-draft-empty' },
                  !s.draft && (!s.provider || !s.model)
                    ? '未配置模型：可先用「生成本地草稿」，或按上面的步骤配置模型。'
                    : '生成的回复草稿会显示在这里。'
                ),
            h(ReplyFeedbackView, {
              contactId: contact.id,
              draft: s.draft,
              selfProfile: s.selfProfile,
              onChange: value => set({ selfProfile: value })
            }),
            s.draftSource && muted('来源：' + s.draftSource),
            s.draft && s.draftReason && h('p', { className: 'rn-session-draft-preview' }, s.draftReason),
            ...evidence,
            s.draft &&
              h(
                'div',
                { className: 'rn-actions' },
                button('短一点', () => generate(true, '短一点'), { disabled: s.replyBusy }),
                button('换个说法', () => generate(true, '换个说法'), { disabled: s.replyBusy }),
                button('像我的表达', () => generate(true, '贴近我在历史聊天中的表达习惯'), {
                  disabled: s.replyBusy
                }),
                s.previousDraft && button('上一版', () => set({ draft: s.previousDraft, previousDraft: s.draft })),
                button(
                  '复制草稿',
                  async () => {
                    try {
                      await navigator.clipboard.writeText(store.getSnapshot().draft);
                      set({ status: '草稿已复制，尚未发送。' });
                    } catch {
                      set({ status: '无法复制，请选中文字手动复制。' });
                    }
                  },
                  { className: 'primary' }
                )
              )
          ),
          h(
            'section',
            { className: 'rn-session-pane rn-session-compose' },
            h('textarea', {
              value: s.intent,
              onChange: e => set({ intent: e.target.value }),
              maxLength: 500,
              placeholder: '写下你想表达的意思，可选补充真实意图与边界。（Ctrl/⌘ + Enter 生成）',
              rows: 2,
              'aria-label': '回复意图',
              onKeyDown: e => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent?.isComposing) {
                  e.preventDefault();
                  const cur = store.getSnapshot();
                  if (cur.replyBusy) return;
                  generate(Boolean(cur.provider && cur.model && !cur.modelBusy));
                }
              }
            }),
            h(
              'div',
              { className: 'rn-session-compose-tools' },
              select(
                '场景',
                s.scenario,
                [
                  ['continue', '继续当前话题'],
                  ['question', '轻量提问'],
                  ['invite', '发出邀请'],
                  ['boundary', '表达自己的边界']
                ],
                scenario => set({ scenario })
              ),
              select(
                '语气',
                s.tone,
                [
                  ['gentle', '真诚'],
                  ['casual', '轻松'],
                  ['concise', '简短'],
                  ['direct', '直接清晰']
                ],
                tone => set({ tone })
              ),
              button('生成本地草稿', () => generate(false), { disabled: s.replyBusy }),
              button(s.replyBusy ? '生成中…' : '生成回复', () => generate(true), {
                className: 'primary',
                disabled: !s.provider || !s.model || s.replyBusy || s.modelBusy
              })
            )
          )
        ),
        h(
          'aside',
          { className: 'rn-session-right', style: { gridArea: 'right', display: 'grid', minWidth: 0 } },
          h(
            'div',
            {
              className: 'rn-session-photo',
              role: 'button',
              tabIndex: 0,
              'aria-label': photo ? '点击更换会话展示图片' : '选择会话展示图片',
              onClick: photoClick,
              onKeyDown: e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  photoClick();
                }
              }
            },
            photoPane,
            h('input', {
              ref: photoInput,
              type: 'file',
              accept: 'image/*',
              'aria-label': '选择会话展示图片',
              onClick: e => e.stopPropagation(),
              onChange: e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                choosePhoto(file);
              }
            })
          ),
          h(
            'section',
            { className: 'rn-session-pane rn-session-tools' },
            h('h3', null, '沟通工具'),
            h(InterpretationView, {
              contact,
              s,
              onPause: id => deps().autoAnalysisScheduler?.pause(id),
              onResume: id => deps().autoAnalysisScheduler?.resume(id),
              onOpenSettings: () => nav('settings', 'general'),
              onEvidence: ref => showEvidence(contact.id, ref)
            }),
            h(TopicSuggestionsView, {
              result: nextSuggestions,
              onFeedback: (item, status) =>
                updateContact(contact.id, current => E.recordTopicFeedback(current, item, status)),
              onEvidence: ref => showEvidence(contact.id, ref)
            }),
            h(
              'div',
              { className: 'rn-session-stat' },
              h('strong', null, `${lastCount} 条消息`),
              h(
                'small',
                null,
                [
                  lastDay ? `${lastDay.date.slice(5)} · 活跃 ${lastDay.activityScore}` : '暂无带日期的记录',
                  latestScore === null ? '关系指数 —' : `关系指数 ${latestScore}`
                ].join(' · ')
              )
            ),
            h(
              'div',
              { className: 'rn-session-tool-buttons' },
              button(recordOpen ? '收起回复记录' : '记录本轮回复', () => setRecordOpen(!recordOpen)),
              button(
                s.timelineAnalysisContact === contact.id ? '正在重算…' : '重算评分',
                () => analyzeTimeline(contact.id, { force: true }),
                { disabled: s.timelineAnalysisContact === contact.id }
              ),
              button('模型设置', () => nav('settings', 'general'))
            ),
            h(
              'div',
              { className: 'rn-session-avatar-actions' },
              h('input', {
                ref: selfAvatarInput,
                type: 'file',
                accept: 'image/*',
                className: 'rn-session-avatar-input',
                'aria-label': '设置我的头像',
                onChange: e => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  chooseAvatar(file, 'self');
                }
              }),
              h('input', {
                ref: targetAvatarInput,
                type: 'file',
                accept: 'image/*',
                className: 'rn-session-avatar-input',
                'aria-label': '设置对方头像',
                onChange: e => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  chooseAvatar(file, 'target');
                }
              })
            ),
            recordOpen &&
              h(
                'div',
                { className: 'rn-session-exchange' },
                h(
                  'label',
                  null,
                  '我实际发送了',
                  h('textarea', {
                    value: s.exchangeSent || s.draft,
                    onChange: e => set({ exchangeSent: e.target.value }),
                    placeholder: '填入实际发出的内容。'
                  })
                ),
                h(
                  'label',
                  null,
                  '对方回复了',
                  h('textarea', {
                    value: s.exchangeReply,
                    onChange: e => set({ exchangeReply: e.target.value }),
                    placeholder: '填入对方的实际回复。'
                  })
                ),
                button('记录并更新时间线', saveExchange, {
                  className: 'primary',
                  disabled: !((s.exchangeSent || s.draft || '').trim() && s.exchangeReply.trim())
                })
              )
          ),
          h(
            'details',
            { className: 'rn-session-details' },
            h('summary', null, '补充新消息'),
            select(
              '发送者',
              messageSide,
              [
                ['target', contact.target],
                ['self', '我']
              ],
              setMessageSide
            ),
            h('textarea', {
              value: messageText,
              onChange: e => {
                setMessageText(e.target.value);
                setMessagePreview(null);
              },
              placeholder: '输入实际聊天内容；多条可使用“我：… / 对方：…”分行',
              'aria-label': '补充新消息'
            }),
            h('input', {
              type: 'datetime-local',
              value: messageTime,
              onChange: e => setMessageTime(e.target.value),
              'aria-label': '消息时间'
            }),
            s.undoMessageContact &&
              button('撤销上次录入', () => {
                cancelTimelineRun();
                const before = store.getSnapshot().undoMessageContact;
                set({
                  contacts: store.getSnapshot().contacts.map(c => (c.id === before.id ? before : c)),
                  undoMessageContact: null,
                  status: '已撤销。'
                });
              }),
            messagePreview &&
              h(
                'div',
                { className: 'rn-message' },
                ...messagePreview.map((row, i) => h('p', { key: i }, row.sender + '：' + row.text)),
                button('返回修改', () => setMessagePreview(null))
              ),
            button(messagePreview ? '确认保存' : '预览消息', addMessage, { disabled: !messageText.trim() })
          ),
          s.status && h('p', { className: 'rn-session-status', role: 'status' }, s.status)
        )
      )
    );
  };
}
