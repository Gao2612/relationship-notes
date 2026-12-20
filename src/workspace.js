import {
  EVIDENCE_FILTERS,
  EVIDENCE_PAGE_SIZE,
  EVIDENCE_SEARCH_DELAY,
  buildEvidenceView,
  createDebounced,
  orderLabel
} from './evidence-list.js';
import {
  createWorkspacePersistence,
  PERSISTED_KEYS as persistedKeys,
  persistableState
} from './workspace-persistence.js';
import { hostPost } from './host-api.js';
import { startImportQueue } from './workspace-import.js';
import { hostCss } from './workspace-styles.js';
import {
  channelOf,
  cleanTimelineDisplayText,
  formatChatDayKey,
  formatChatTimestamp,
  scoreBucketState
} from './workspace-format.js';
import { createBehaviorPage } from './pages/behavior.js';
import { createRepliesPage } from './pages/replies.js';
import { createSettingsPage } from './pages/settings.js';
export { css, hostCss } from './workspace-styles.js';
export { formatChatDayKey, formatChatTimestamp, scoreBucketState } from './workspace-format.js';
import { createMediaUrls, downloadObjectUrl, mediaKind, MEDIA_LABELS } from './workspace-media.js';
const autoSummaryTried = new Set(),
  autoProfileTried = new Set();
export const textPairs = {
  nav: ['关系手记', 'Relationship Notes'],
  privacy: [
    '联系人档案、每日互动分析与沟通辅助。',
    'Contact profiles, daily interaction analysis, and communication assistance.'
  ]
};
export function createPlugin(React, E, dictionaries) {
  // 大体量聊天的整段分析在 Web Worker 中预先计算；E 换成读缓存的同名函数（见 analysis-offload.js）。
  const analysisWorkerSource = typeof ANALYSIS_WORKER_SOURCE === 'string' ? ANALYSIS_WORKER_SOURCE : '';
  const offload = E.createAnalysisOffload(E, {
    createWorker:
      analysisWorkerSource &&
      typeof Worker === 'function' &&
      typeof Blob === 'function' &&
      typeof URL?.createObjectURL === 'function'
        ? () => {
            const url = URL.createObjectURL(new Blob([analysisWorkerSource], { type: 'text/javascript' }));
            try {
              return new Worker(url);
            } finally {
              URL.revokeObjectURL(url);
            }
          }
        : null
  });
  E = offload.engine;
  const ScoringBasisView = E.createScoringBasisView(React, E),
    ScoringRulesView = E.createScoringRulesView(React, E),
    AutoAnalysisStatusView = E.createAutoAnalysisStatusView(React),
    InterpretationView = E.createInterpretationView(React),
    EvidenceContextView = E.createEvidenceContextView(React, E),
    ProfileLifecycleView = E.createProfileLifecycleView(React, E),
    ReplyFeedbackView = E.createReplyFeedbackView(React, E),
    TopicSuggestionsView = E.createTopicSuggestionsView(React, E),
    PeriodReviewView = E.createPeriodReviewView(React, E),
    ShareScopeView = E.createShareScopeView(React, E),
    SelfPlanView = E.createSelfPlanView(React, E),
    RelationStageView = E.createRelationStageView(React, E),
    RelationshipInsightView = E.createRelationshipInsightView(React, E),
    Icon = E.createIcon(React);
  const h = React.createElement,
    id = 'local-relationship-notes',
    emptyMessages = [];
  const localFileUrl = createMediaUrls(),
    mediaLabels = MEDIA_LABELS,
    messageMediaKind = mediaKind;
  let pdfWorkerUrl = '';
  return {
    inject: ['locale'],
    apply(ctx) {
      const t = ctx.locale.bind(id);
      ctx.effect(() => Object.entries(dictionaries).map(([lang, dict]) => ctx.locale.register(id, lang, dict)));
      const historyViews = new Map();
      const store = E.createWorkspaceStore({ persistenceReady: false, persistenceStatus: '' });
      let affinityController = null,
        autoAnalysisScheduler = null,
        profileRequest = 0,
        profileController = null,
        request = 0,
        modelRequest = 0,
        controller = null,
        timelineRequest = 0,
        timelineController = null,
        importEpoch = 0;
      const persistence = createWorkspacePersistence({ E, store });
      const set = change => store.set(change),
        nav = (feature, tab) => store.navigate(feature, tab);
      const useState = () => {
        // 后台分析完成时也要重渲染：等待中的页面据此换成结果。
        React.useSyncExternalStore(offload.subscribe, offload.version, offload.version);
        return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
      };
      const selected = s => s.contacts.find(c => c.id === s.selectedId);
      const cancel = () => {
        request++;
        controller?.abort();
        controller = null;
      };
      // 拆出的页面不能直接改写这些计数器，改由这里的辅助函数更新。
      const cancelTimelineRun = () => {
        if (timelineController) {
          timelineController.abort();
          timelineRequest++;
          timelineController = null;
        }
      };
      const invalidateRequests = () => {
        modelRequest++;
        importEpoch++;
      };
      ctx.effect(() => {
        let id = store.getSnapshot().selectedId,
          messages = selected(store.getSnapshot())?.messages,
          voice = store.getSnapshot().selfProfile;
        return store.subscribe(() => {
          const current = store.getSnapshot(),
            next = selected(current)?.messages;
          if (id === current.selectedId && messages === next && voice === current.selfProfile) return;
          id = current.selectedId;
          messages = next;
          voice = current.selfProfile;
          cancel();
          profileRequest++;
          profileController?.abort();
          profileController = null;
          if (current.replyBusy || current.profileBusy) set({ replyBusy: false, profileBusy: false });
        });
      });
      const resetDraft = () => ({
        draft: '',
        draftReason: '',
        draftSource: '',
        draftEvidence: [],
        draftVersions: [],
        previousDraft: '',
        exchangeSent: '',
        exchangeReply: '',
        status: '',
        replyBusy: false
      });
      const savedDraft = s => ({
        draft: s.draft,
        draftReason: s.draftReason,
        draftSource: s.draftSource,
        draftEvidence: s.draftEvidence,
        draftVersions: s.draftVersions,
        previousDraft: s.previousDraft
      });
      const chooseContact = selectedId => {
        const s = store.getSnapshot();
        if (selectedId === s.selectedId) return;
        cancel();
        const drafts = { ...(s.drafts || {}) };
        if (s.selectedId) drafts[s.selectedId] = savedDraft(s);
        set({
          selectedId,
          drafts,
          evidenceContext: null,
          sharedContactId: '',
          replyContextMessages: null,
          ...resetDraft(),
          ...(drafts[selectedId] || {})
        });
      };
      ctx.effect(() => {
        const clientId = 'workspace-' + Date.now() + '-' + Math.random().toString(36).slice(2);
        let stopped = false,
          busy = false,
          shared = '',
          lastSync = 0,
          lastContact = null,
          lastScope = '';
        const post = async (path, body) => {
          const response = await fetch('api/relationship-notes/profile/' + path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
          });
          const data = await response.json();
          if (!response.ok || !data.ok) throw new Error(data.error || 'DSH 档案连接失败');
          return data;
        };
        const pump = async () => {
          if (stopped || busy) return;
          busy = true;
          try {
            const s = store.getSnapshot(),
              contact = selected(s),
              enabled = Boolean(s.sharedContactId && s.sharedContactId === contact?.id);
            if (shared && (!enabled || shared !== contact.id)) {
              await post('sync', { clientId, enabled: false });
              shared = '';
              lastContact = null;
              lastSync = 0;
              if (s.sharedContactId) set({ sharedContactId: '' });
              return;
            }
            if (!enabled) return;
            if (
              shared !== contact.id ||
              lastContact !== contact ||
              lastScope !== JSON.stringify(s.shareScope || {}) ||
              Date.now() - lastSync > 20000
            ) {
              await post('sync', {
                clientId,
                enabled: true,
                snapshot: E.createProfileBridgeSnapshot(contact, s.shareScope || {})
              });
              shared = contact.id;
              if (
                stopped ||
                store.getSnapshot().selectedId !== contact.id ||
                store.getSnapshot().sharedContactId !== contact.id
              ) {
                await post('sync', { clientId, enabled: false });
                shared = '';
                return;
              }
              lastSync = Date.now();
              lastContact = contact;
              lastScope = JSON.stringify(s.shareScope || {});
            }
            const pending = await post('pending', { clientId, contactId: contact.id });
            if (stopped) return;
            if (pending.values?.length) {
              const current = store.getSnapshot();
              if (current.sharedContactId !== contact.id || current.selectedId !== contact.id) return;
              set({
                contacts: current.contacts.map(c =>
                  c.id === contact.id
                    ? {
                        ...c,
                        profileSummary: [
                          ...(c.profileSummary || []),
                          ...pending.values
                            .filter(f => !(c.profileSummary || []).some(old => old.uid === f.uid))
                            .map(f => ({ ...f, status: 'pending', confirmed: false }))
                        ]
                      }
                    : c
                ),
                profileBridgeStatus: 'DSH 提议了新资料，请到联系人档案的“待确认”查看。'
              });
              await persistence.flush();
              const after = store.getSnapshot(),
                saved = after.contacts.find(c => c.id === contact.id);
              if (
                stopped ||
                after.selectedId !== contact.id ||
                after.sharedContactId !== contact.id ||
                !pending.values.every(f => saved?.profileSummary?.some(row => row.uid === f.uid))
              )
                return;
              await post('ack', { clientId, contactId: contact.id, ids: pending.values.map(f => f.uid) });
            }
          } catch (error) {
            if (!stopped) set({ sharedContactId: '', profileBridgeStatus: error.message });
            if (shared) {
              hostPost('profile/sync', { clientId, enabled: false }, { keepalive: true }).catch(() => {});
              shared = '';
            }
          } finally {
            busy = false;
            if (shared) {
              const current = store.getSnapshot();
              if (stopped) {
                hostPost('profile/sync', { clientId, enabled: false }, { keepalive: true }).catch(() => {});
                shared = '';
              } else if (current.sharedContactId !== shared || current.selectedId !== shared) queueMicrotask(pump);
            }
          }
        };
        const unsubscribe = store.subscribe(pump),
          timer = setInterval(pump, 5000);
        return () => {
          stopped = true;
          unsubscribe();
          clearInterval(timer);
          if (shared) hostPost('profile/sync', { clientId, enabled: false }, { keepalive: true }).catch(() => {});
        };
      });
      ctx.effect(() => {
        let previous = store.getSnapshot();
        const unsubscribe = store.subscribe(() => {
          const current = store.getSnapshot();
          if (
            current.contacts !== previous.contacts ||
            current.undoData !== previous.undoData ||
            current.undoRestore !== previous.undoRestore ||
            current.undoImportContacts !== previous.undoImportContacts ||
            current.undoMessageContact !== previous.undoMessageContact
          ) {
            localFileUrl.retain(current);
          }
          previous = current;
        });
        return () => {
          unsubscribe();
          localFileUrl.dispose();
          if (pdfWorkerUrl) URL.revokeObjectURL(pdfWorkerUrl);
        };
      });
      ctx.effect(() => persistence.start());
      ctx.effect(() => () => {
        cancel();
        affinityController?.abort();
        profileRequest++;
        profileController?.abort();
        modelRequest++;
        timelineRequest++;
        timelineController?.abort();
        importEpoch++;
      });
      // The native DSH tool queues the conversation; the workspace consumes it once.
      ctx.effect(() => startImportQueue({ E, store, set, persistence, savedDraft, resetDraft, cancel }));
      const button = (label, onClick, props = {}) => h('button', { type: 'button', onClick, ...props }, label);
      const box = (title, ...children) => h('section', { className: 'rn-box' }, h('h2', null, title), ...children);
      const muted = text => h('p', { className: 'rn-muted' }, text);
      const progressBar = (done, total, label) => {
        const percent = total
          ? Math.max(0, Math.min(100, Math.round(((Number(done) || 0) / (Number(total) || 1)) * 100)))
          : 0;
        return h(
          'div',
          { className: 'rn-progress' },
          h(
            'div',
            {
              className: 'rn-progress-track',
              role: 'progressbar',
              'aria-label': label || '分析进度',
              'aria-valuenow': percent,
              'aria-valuemin': 0,
              'aria-valuemax': 100
            },
            h('div', { className: 'rn-progress-fill', style: { width: percent + '%' } })
          ),
          h(
            'span',
            { className: 'rn-progress-value' },
            percent + '%' + (total ? ` · ${Number(done) || 0}/${total} 个日期` : '')
          )
        );
      };
      const updateContact = (contactId, transform) => {
        const current = store.getSnapshot();
        set({ contacts: current.contacts.map(c => (c.id === contactId ? transform(c) : c)) });
      };
      const showEvidence = (contactId, reference) => {
        const contact = store.getSnapshot().contacts.find(c => c.id === contactId),
          fact = reference.factId && (contact?.profileSummary || []).find(f => f.uid === reference.factId);
        set({
          evidenceContext: {
            contactId,
            reference: fact
              ? {
                  ...reference,
                  sourceMessageIds: fact.sourceMessageIds,
                  message: fact.message,
                  quote: fact.quote || reference.quote
                }
              : reference
          }
        });
      };
      ctx.effect(() => {
        autoAnalysisScheduler = E.createAutoAnalysisScheduler({
          getState: store.getSnapshot,
          subscribe: store.subscribe,
          updateContact,
          request: async (path, body, signal) => {
            const response = await fetch('api/relationship-notes/' + path, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal
              }),
              data = await response.json();
            if (!response.ok || !data.ok)
              throw Object.assign(new Error(data.error || '自动分析失败。'), { status: response.status });
            return data;
          },
          persist: async () => {
            await persistence.flush();
          }
        });
        autoAnalysisScheduler.start();
        return () => {
          autoAnalysisScheduler?.stop();
          autoAnalysisScheduler = null;
        };
      });
      ctx.effect(() => {
        let cancelled = false,
          tries = 0,
          timer = null;
        const attempt = async () => {
          await models();
          if (cancelled) return;
          const s = store.getSnapshot();
          if ((!s.provider || !s.model) && tries < 5) {
            const delay = [400, 1200, 3000, 8000, 20000][tries++] || 20000;
            timer = setTimeout(() => {
              timer = null;
              void attempt();
            }, delay);
          }
        };
        void attempt();
        return () => {
          cancelled = true;
          if (timer) clearTimeout(timer);
        };
      });
      ctx.effect(() => {
        let cancelled = false;
        const wait = (predicate, steps = 60) =>
          new Promise(resolve => {
            let left = steps;
            const tick = () => {
              if (cancelled) return resolve(false);
              if (predicate(store.getSnapshot())) return resolve(true);
              if (left-- <= 0) return resolve(false);
              setTimeout(tick, 500);
            };
            tick();
          });
        const sweep = async () => {
          if (!(await wait(s => s.persistenceReady || s.persistenceReadOnly))) return;
          await wait(s => Boolean(s.provider && s.model), 40);
          if (cancelled) return;
          const s = store.getSnapshot();
          if (!s.persistenceReady || s.persistenceReadOnly) return;
          for (const contact of s.contacts) {
            if (cancelled) return;
            if (contact.isSample || !contact.messages?.length) continue;
            const key = contact.id + '#' + contact.messages.length;
            if (autoSummaryTried.has(key)) continue;
            autoSummaryTried.add(key);
            await analyzeTimeline(contact.id, {});
          }
        };
        void sweep();
        return () => {
          cancelled = true;
        };
      });
      const source = m =>
        h(
          'div',
          { className: 'rn-muted rn-source' },
          [
            m?.sender,
            m?.timestamp !== undefined ? formatChatTimestamp(m.timestamp) : '',
            m?.file,
            m?.messageIndex
              ? `第 ${m.messageIndex} 条`
              : m?.line
                ? `第 ${m.line}${m.endLine && m.endLine !== m.line ? '–' + m.endLine : ''} 行`
                : ''
          ]
            .filter(Boolean)
            .join(' · '),
          m?.text &&
            button('查看原文上下文', () =>
              showEvidence(store.getSnapshot().selectedId, {
                messageId: E.profileMessageId(m),
                message: m,
                quote: m.text
              })
            )
        );
      const select = (label, value, options, onChange, props = {}) =>
        h(
          'label',
          null,
          label,
          h(
            'select',
            { value, onChange: e => onChange(e.target.value), ...props },
            ...options.map(([value, label]) => h('option', { key: value, value }, label))
          )
        );
      const empty = () =>
        h(
          'div',
          { className: 'rn-empty' },
          h('h2', null, '还没有联系人资料'),
          muted('先导入聊天记录并确认双方身份。'),
          button('前往聊天导入', () => nav('import', 'file'), { className: 'primary' })
        );
      function StartGuide() {
        const loadSample = () => importFile(new File([E.sampleChat], '示例对话.txt', { type: 'text/plain' }), true);
        const steps = [
          [
            '导入聊天',
            '从微信 / QQ 导出文件选择，或粘贴 TXT / JSON 文本。',
            () => nav('import', 'file'),
            '导入聊天',
            'primary'
          ],
          [
            '确认身份',
            '指定哪位是你、哪位是联系人；只有双方消息进入分析。',
            () => nav('import', 'identity'),
            '确认身份',
            ''
          ],
          [
            '查看评分与时间线',
            '完成后查看互动评分、每日历程与可行动线索。',
            () => nav('behavior', 'metrics'),
            '查看评分与时间线',
            ''
          ]
        ];
        return h(
          'section',
          { className: 'rn-empty', 'aria-label': '三步开始' },
          h('h2', null, '三步开始'),
          muted('还没有聊天记录。按下面三步完成首次配置，所有数据只保存在本机。'),
          h(
            'ol',
            {
              className: 'rn-onboarding-steps',
              style: { display: 'grid', gap: 12, margin: '16px 0', paddingLeft: 20, textAlign: 'left' }
            },
            ...steps.map(([title, body, action, label, className], index) =>
              h('li', { key: title }, h('strong', null, title), muted(body), button(label, action, { className }))
            )
          ),
          h(
            'div',
            { className: 'rn-actions', style: { justifyContent: 'center' } },
            button('载入内置示例聊天（虚构）', loadSample)
          ),
          muted('示例联系人会带「虚构示例」标记，不参与自动分析；随时可以在设置里删除。')
        );
      }
      async function parsePdfFile(file) {
        if (typeof loadPDFJS !== 'function') throw new Error('PDF 解析组件未加载，请重新构建关系手记。');
        // PDF.js 以字符串内嵌在 client.js 中，第一次导入 PDF 时才执行（见 tools/pdf-runtime.mjs）。
        const PDFJS = await loadPDFJS();
        if (file.size > 256 * 1024 * 1024) throw new Error('PDF 超过 256 MiB，无法在本机读取。');
        if (!pdfWorkerUrl) {
          pdfWorkerUrl = URL.createObjectURL(new Blob([PDF_WORKER_SOURCE], { type: 'text/javascript' }));
          PDFJS.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        }
        const loadingTask = PDFJS.getDocument({
          data: new Uint8Array(await file.arrayBuffer()),
          isEvalSupported: false,
          useWasm: false
        });
        const pdf = await loadingTask.promise;
        try {
          const lines = [];
          for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
            const page = await pdf.getPage(pageNumber),
              content = await page.getTextContent(),
              rows = [];
            for (const item of content.items) {
              if (!item.str?.trim()) continue;
              const x = Number(item.transform?.[4]) || 0,
                y = Number(item.transform?.[5]) || 0,
                height = Number(item.height) || 10;
              let row = rows.find(value => Math.abs(value.y - y) <= Math.max(2, height * 0.32));
              if (!row) {
                row = { y, items: [] };
                rows.push(row);
              }
              row.items.push({ x, str: item.str });
            }
            rows.sort((a, b) => b.y - a.y);
            for (const row of rows) {
              row.items.sort((a, b) => a.x - b.x);
              let text = '';
              let right = null;
              for (const item of row.items) {
                if (
                  right !== null &&
                  item.x - right > 7 &&
                  !/\s$/.test(text) &&
                  !/^[，。！？；：、）】」』]/.test(item.str)
                )
                  text += ' ';
                text += item.str;
                right = item.x + Math.max(1, item.str.length * 5);
              }
              if (text.trim()) lines.push(text.trim());
            }
            page.cleanup();
          }
          const messages = E.parseChat(lines.join('\n'), 'txt');
          return messages.map(message => ({ ...message, typeName: 'text', attachments: [] }));
        } finally {
          await loadingTask.destroy();
        }
      }
      // 关系分析 v3：按周把聊天交给 DSH 模型做有引用的上下文评定，从最早的待分析周开始，前一周 AI 摘要作为背景。
      // 每周结果都绑定消息指纹；聊天在分析期间变化时丢弃该周结果，避免把旧分析挂到新内容上。
      async function runAffinity(contactId) {
        const start = store.getSnapshot();
        if (start.affinityBusy) return;
        affinityController?.abort();
        const controller = new AbortController();
        affinityController = controller;
        const first = start.contacts.find(c => c.id === contactId);
        if (!first) return;
        const pending = E.analyzeRelationship(first).pending,
          failed = [];
        let done = 0,
          stored = 0,
          consecutive = 0;
        // buildTurns 对全部消息重建回合（2 万条约 1 秒）；只要消息、身份与纠正不变就复用，
        // 不再在每周请求前后各重建一次。
        let turnsCache = null;
        const turnsFor = c => {
          if (
            turnsCache &&
            turnsCache.messages === c.messages &&
            turnsCache.self === c.self &&
            turnsCache.target === c.target &&
            turnsCache.corrections === c.interactionCorrections
          )
            return turnsCache.turns;
          const turns = E.buildTurns(c);
          turnsCache = {
            messages: c.messages,
            self: c.self,
            target: c.target,
            corrections: c.interactionCorrections,
            turns
          };
          return turns;
        };
        set({ affinityBusy: contactId, affinityProgress: '准备中…', affinityError: '' });
        try {
          for (const week of pending) {
            if (controller.signal.aborted) break;
            const current = store.getSnapshot(),
              contact = current.contacts.find(c => c.id === contactId);
            if (!contact) break;
            const turns = turnsFor(contact),
              fingerprint = E.weekFingerprint(contact, week, turns);
            const previous = Object.entries(contact.affinityV3?.weeks || {})
              .filter(([key, entry]) => key < week && entry?.result?.summary)
              .sort((a, b) => b[0].localeCompare(a[0]))[0];
            const body = E.buildAffinityRequest(contact, week, {
              previousSummary: previous?.[1].result.summary,
              turns
            });
            if (current.provider && current.model) {
              body.provider = current.provider;
              body.model = current.model;
            }
            set({ affinityProgress: `正在分析 ${week} 这一周（${done + 1} / ${pending.length}）…` });
            const response = await hostPost('affinity-analysis', body, { signal: controller.signal });
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data.ok) {
              if ([405, 499, 503].includes(response.status)) throw new Error(data.error || '模型分析暂不可用。');
              failed.push(week + '：' + (data.error || 'HTTP ' + response.status));
              done++;
              // 连续两周失败多半是模型不可用（凭据、额度或网络），停止而不是逐周重复请求。
              if (++consecutive >= 2) {
                failed.splice(0, failed.length);
                throw new Error(
                  `连续 2 周分析失败，已停止：${String(data.error || 'HTTP ' + response.status).replace(/[。.]+$/, '')}。请检查 DSH 的模型配置后重试，已完成的周会保留。`
                );
              }
              continue;
            }
            consecutive = 0;
            const latest = store.getSnapshot(),
              target = latest.contacts.find(c => c.id === contactId);
            if (!target) break;
            if (E.weekFingerprint(target, week, turnsFor(target)) === fingerprint) {
              set({
                contacts: latest.contacts.map(c =>
                  c.id === contactId
                    ? E.storeAiWeek(c, week, {
                        result: data.analysis,
                        provider: data.provider,
                        model: data.model,
                        fingerprint,
                        request: body
                      })
                    : c
                )
              });
              stored++;
            }
            done++;
          }
          if (!controller.signal.aborted)
            set({ status: stored ? `关系分析已更新 ${stored} 周。` : '没有新的周需要分析。' });
        } catch (error) {
          if (error?.name !== 'AbortError' && !controller.signal.aborted)
            set({ affinityError: error.message || '模型分析暂不可用。' });
        } finally {
          if (affinityController === controller) affinityController = null;
          set({
            affinityBusy: '',
            affinityProgress: '',
            ...(failed.length
              ? { affinityError: `${failed.length} 周未完成（可再次点击重试）：${failed.slice(0, 3).join('；')}` }
              : {})
          });
          await persistence.flush?.();
        }
      }
      function cancelAffinity() {
        affinityController?.abort();
        affinityController = null;
        set({ affinityBusy: '', affinityProgress: '', status: '已取消关系分析；已完成的周会保留。' });
      }
      // 只有两位发言人且能可靠识别“我”时才预选身份；其余情况仍由用户手动确认。
      function guessIdentity(messages) {
        const senders = [...new Set((messages || []).map(m => m.sender).filter(Boolean))];
        if (senders.length !== 2) return {};
        const known = new Set(
          store
            .getSnapshot()
            .contacts.filter(c => !c.isSample)
            .map(c => c.self)
        );
        const self =
          senders.find(v => /^(?:我|me|myself|自己|本人)$/i.test(String(v).trim())) || senders.find(v => known.has(v));
        return self ? { self, target: senders.find(v => v !== self) } : {};
      }
      async function importFile(file, isSample = false) {
        if (!file) return;
        const epoch = ++importEpoch;
        set({ importBusy: true, importError: '', pending: null, self: '', target: '', importName: file.name });
        try {
          const extension = file.name.split('.').pop().toLowerCase();
          let messages;
          if (extension === 'bak') throw new E.ImportError('qqBackup');
          if (extension === 'pdf') messages = await parsePdfFile(file);
          else {
            const limit = /^(?:json|html)$/.test(extension) ? 25 * 1024 * 1024 : E.MAX_BYTES;
            if (file.size > limit) throw new Error(`文件超过 ${Math.round(limit / 1024 / 1024)} MiB。`);
            const bytes = await file.arrayBuffer();
            let text;
            if (extension === 'html' || extension === 'json') {
              try {
                text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
              } catch {
                throw new E.ImportError('encoding');
              }
            }
            messages =
              extension === 'html'
                ? E.parseWechatHtml(text)
                : extension === 'json' && text.trimStart().startsWith('[')
                  ? E.parseWechatJson(text)
                  : E.decodeFile(bytes, file.name, file.size);
          }
          if (epoch !== importEpoch) return;
          const mediaCount = messages.reduce((count, message) => count + (message.attachments?.length || 0), 0);
          set({
            pending: {
              messages: messages.map((m, i) => ({ ...m, file: file.name, messageIndex: i + 1 })),
              isSample,
              assets: [],
              media: { linked: 0, missing: mediaCount, total: mediaCount }
            },
            importBusy: false,
            ...guessIdentity(messages)
          });
          nav('import', 'identity');
        } catch (error) {
          if (epoch === importEpoch)
            set({
              importBusy: false,
              importError:
                {
                  qqBackup: '已识别 QQ 加密备份；完整备份解析尚未接通，本次没有导入消息。',
                  parse10: '无法识别此文件格式，请选择 JSON、HTML、PDF 或 TXT。',
                  encoding: '文件不是有效的 UTF-8 编码。',
                  size: '文件超过大小限制。',
                  empty: '没有找到可识别的聊天记录。'
                }[error.code] || '导入失败：' + (error.message || error.code || '请检查文件内容')
            });
        }
      }
      async function importFiles(fileList) {
        const files = Array.from(fileList || []);
        if (!files.length) return;
        const current = store.getSnapshot().pending;
        if (current) {
          const linked = E.linkWechatMediaFiles(current.messages, files),
            assets = files
              .map(file => {
                const parts = (file.webkitRelativePath || file.name).replaceAll('\\', '/').toLowerCase().split('/');
                const folder = parts.find(part => ['image', 'video', 'voice', 'emoji', 'emoji_sticker'].includes(part));
                if (!folder) return null;
                const kind =
                  folder === 'video'
                    ? 'video'
                    : folder === 'voice'
                      ? 'audio'
                      : folder === 'image'
                        ? 'image'
                        : 'sticker';
                return { file, kind };
              })
              .filter(Boolean),
            avatars = files.filter(file => {
              const parts = (file.webkitRelativePath || '').replaceAll('\\', '/').split('/');
              return (
                parts.length >= 3 &&
                parts.at(-2).toLowerCase() === 'avatar' &&
                /\.(?:jpe?g|png|webp|gif|bmp)$/i.test(file.name)
              );
            });
          if (!assets.length && !avatars.length) {
            set({ importError: '这个文件夹没有找到媒体或头像文件。' });
            return;
          }
          set({
            pending: {
              ...current,
              messages: linked.messages,
              assets,
              avatars,
              media: {
                linked: linked.linked,
                missing: linked.missing,
                total: linked.linked + linked.missing,
                files: assets.length
              }
            },
            importError: ''
          });
          return;
        }
        const jsonFiles = files.filter(file => /\.json$/i.test(file.name));
        if (!jsonFiles.length) {
          if (files.length === 1) return importFile(files[0]);
          set({ importError: '没有找到可导入的聊天记录，请选择聊天文件或导出文件夹。' });
          return;
        }
        const epoch = ++importEpoch;
        set({
          importBusy: true,
          importError: '',
          pending: null,
          self: '',
          target: '',
          importName: files[0].webkitRelativePath?.split('/')[0] || files[0].name
        });
        try {
          const candidates = [];
          for (const file of jsonFiles) {
            if (file.size > 25 * 1024 * 1024) continue;
            candidates.push({ name: file.name, text: await file.text() });
          }
          const selected = E.selectBestWechatExport(candidates),
            linked = E.linkWechatMediaFiles(selected.messages, files),
            assets = files
              .map(file => {
                const parts = (file.webkitRelativePath || file.name).replaceAll('\\', '/').toLowerCase().split('/');
                const folder = parts.find(part => ['image', 'video', 'voice', 'emoji', 'emoji_sticker'].includes(part));
                if (!folder) return null;
                const kind =
                  folder === 'video'
                    ? 'video'
                    : folder === 'voice'
                      ? 'audio'
                      : folder === 'image'
                        ? 'image'
                        : 'sticker';
                return { file, kind };
              })
              .filter(Boolean),
            avatars = files.filter(file => {
              const parts = (file.webkitRelativePath || '').replaceAll('\\', '/').split('/');
              return (
                parts.length >= 3 &&
                parts.at(-2).toLowerCase() === 'avatar' &&
                /\.(?:jpe?g|png|webp|gif|bmp)$/i.test(file.name)
              );
            });
          if (epoch !== importEpoch) return;
          set({
            pending: {
              messages: linked.messages.map(message => ({
                ...message,
                file: selected.name,
                messageIndex: message.index
              })),
              assets,
              avatars,
              isSample: false,
              media: {
                linked: linked.linked,
                missing: linked.missing,
                total: linked.linked + linked.missing,
                files: assets.length
              }
            },
            importSource: selected.name,
            importBusy: false,
            ...guessIdentity(linked.messages)
          });
          nav('import', 'identity');
        } catch (error) {
          if (epoch === importEpoch)
            set({ importBusy: false, importError: '没有找到可导入的聊天记录，请重新选择文件。' });
        }
      }
      async function canvasJpeg(drawable, width, height, maxSide = 1280) {
        const scale = Math.min(1, maxSide / Math.max(width, height)),
          canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('无法创建本地图片预览。');
        context.drawImage(drawable, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve, reject) =>
          canvas.toBlob(
            result => (result ? resolve(result) : reject(new Error('无法读取媒体帧。'))),
            'image/jpeg',
            0.78
          )
        );
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return { data: btoa(binary), mimeType: 'image/jpeg' };
      }
      async function analysisFrames(file, kind) {
        if (kind !== 'video') {
          const bitmap = await createImageBitmap(file);
          try {
            return [{ ...(await canvasJpeg(bitmap, bitmap.width, bitmap.height)), timestamp: 0 }];
          } finally {
            bitmap.close?.();
          }
        }
        const url = URL.createObjectURL(file),
          video = document.createElement('video');
        video.muted = true;
        video.preload = 'auto';
        video.src = url;
        try {
          await new Promise((resolve, reject) => {
            video.onloadedmetadata = resolve;
            video.onerror = () => reject(new Error('DSH 无法读取此视频格式。'));
          });
          if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error('视频时长无效。');
          const positions = [Math.min(0.2, video.duration / 2), video.duration / 2, Math.max(0, video.duration - 0.2)],
            frames = [];
          for (const time of [...new Set(positions)]) {
            video.currentTime = time;
            await new Promise((resolve, reject) => {
              video.onseeked = resolve;
              video.onerror = () => reject(new Error('读取视频画面失败。'));
            });
            frames.push({ ...(await canvasJpeg(video, video.videoWidth, video.videoHeight, 960)), timestamp: time });
          }
          return frames;
        } finally {
          video.pause();
          video.removeAttribute('src');
          video.load();
          URL.revokeObjectURL(url);
        }
      }
      async function analyzeMedia(file, kind, contact, index) {
        const state = store.getSnapshot(),
          key = contact.id + ':' + index;
        if (!state.mediaConsent) return;
        set({ mediaAnalysisBusy: { ...state.mediaAnalysisBusy, [key]: true }, status: '本地提取媒体画面…' });
        try {
          const frames = await analysisFrames(file, kind);
          const response = await hostPost('media-analysis', {
            mediaType: kind === 'video' ? 'video' : 'image',
            frames
          });
          const data = await response.json();
          if (!response.ok || data.ok === false || typeof data.analysis !== 'string')
            throw new Error(data.error || '媒体分析失败。');
          const latest = store.getSnapshot();
          set({
            mediaAnalysis: { ...latest.mediaAnalysis, [key]: data.analysis },
            status: '媒体画面已交给 DSH 默认模型分析，请核对结果。'
          });
        } catch (error) {
          set({ status: '媒体分析失败：' + (error.message || '请重试。') });
        } finally {
          const latest = store.getSnapshot(),
            busy = { ...latest.mediaAnalysisBusy };
          delete busy[key];
          set({ mediaAnalysisBusy: busy });
        }
      }
      async function analyzeTimeline(contactId, { force = false, onlyDate = '' } = {}) {
        const channelOf = m => (/QQ/i.test(((m && m.file) || '') + ' ' + ((m && m.source) || '')) ? 'qq' : 'wechat');
        const initial = store.getSnapshot(),
          contact = initial.contacts.find(item => item.id === contactId);
        if (!contact) return;
        if (timelineController) timelineController.abort();
        const ticket = ++timelineRequest;
        timelineController = new AbortController();
        const channelSets = [
            ['qq', contact.messages.filter(message => channelOf(message) === 'qq')],
            ['wechat', contact.messages.filter(message => channelOf(message) !== 'qq')]
          ],
          known = contact.timelineAnalysis || {},
          // 大联系人的每日分析交给 Worker（E.computeAsync），不在点击时卡住界面。
          timelines = E.computeAsync
            ? await Promise.all(
                channelSets.map(([, messages]) =>
                  E.computeAsync(
                    'analyzeDailyTimeline',
                    messages,
                    contact.self,
                    contact.target,
                    contact.interactionCorrections || []
                  )
                )
              )
            : channelSets.map(([, messages]) =>
                E.analyzeDailyTimeline(messages, contact.self, contact.target, contact.interactionCorrections || [])
              );
        if (ticket !== timelineRequest) return;
        const days = channelSets.flatMap(([channel], index) =>
          timelines[index].days
            .filter(
              day => (force || known[day.date + '#' + channel]?.version !== 4) && (!onlyDate || day.date === onlyDate)
            )
            .map(day => ({ ...day, channel, key: day.date + '#' + channel }))
        );
        if (!days.length) {
          timelineController = null;
          set({ status: '没有可分析的聊天日期。' });
          return;
        }
        const controllerForRun = timelineController;
        set({
          timelineAnalysisContact: contactId,
          timelineAnalysisProgress: `准备分析 ${days.length} 个日期`,
          timelineAnalysisDone: 0,
          timelineAnalysisTotal: days.length,
          status: '正在使用 DSH 默认模型分析聊天时间线…'
        });
        try {
          const requestDays = days.map(day => ({
              date: day.date,
              channel: day.channel,
              key: day.key,
              messageCount: day.messages.length,
              selfMessages: day.selfMessages,
              targetMessages: day.targetMessages,
              turns: day.turns,
              activityScore: day.activityScore,
              affinityScore: day.affinityScore,
              affinityChange: day.affinityChange,
              transcript: day.messages.map(message => {
                const body = String(message.text || '').trim(),
                  kind = messageMediaKind(message);
                return {
                  sender: message.sender,
                  text: body
                    ? body.slice(0, 300) + (body.length > 300 ? '…' : '')
                    : `【${mediaLabels[kind] || '媒体消息'}】`
                };
              })
            })),
            batches = [];
          let pendingBatch = [];
          for (const day of requestDays) {
            const candidate = [...pendingBatch, day],
              size = JSON.stringify({ self: contact.self, target: contact.target, days: candidate }).length;
            if (pendingBatch.length && (size > 24000 || candidate.length > 4)) {
              batches.push(pendingBatch);
              pendingBatch = [];
            }
            if (JSON.stringify({ self: contact.self, target: contact.target, days: [day] }).length > 58000)
              throw new Error(`${day.date} 的聊天内容过长，无法放入单次分析请求。`);
            pendingBatch.push(day);
          }
          if (pendingBatch.length) batches.push(pendingBatch);
          let completed = 0;
          const failedDates = [],
            stopIfAborted = () => {
              const current = store.getSnapshot().contacts.find(item => item.id === contactId);
              if (
                controllerForRun.signal.aborted ||
                ticket !== timelineRequest ||
                !current ||
                current.messages !== contact.messages ||
                current.self !== contact.self ||
                current.target !== contact.target ||
                current.interactionCorrections !== contact.interactionCorrections
              ) {
                controllerForRun.abort();
                throw Object.assign(new Error('聊天或评分修正已变化，请重新分析。'), { name: 'AbortError' });
              }
            };
          const saveBatch = async batch => {
            stopIfAborted();
            const wire = batch.map(({ channel, key, ...day }) => day),
              response = await hostPost(
                'timeline-analysis',
                { self: contact.self, target: contact.target, days: wire },
                { signal: controllerForRun.signal }
              ),
              data = await response.json();
            stopIfAborted();
            if (!response.ok || data.ok === false || !Array.isArray(data.days))
              throw new Error(data.error || '未收到有效的日期分析');
            if (Array.isArray(data.missing) && data.missing.length)
              throw new Error(
                '模型没有返回这些日期的可解析结果：' +
                  ((data.missingDetails || []).length
                    ? data.missingDetails.map(item => item.date + '（' + (item.reason || '未知') + '）').join('；')
                    : data.missing.join('、'))
              );
            const current = store.getSnapshot(),
              updatedContact = current.contacts.find(item => item.id === contactId);
            if (!updatedContact) throw new Error('联系人已不存在。');
            const timelineAnalysis = {
              ...(updatedContact.timelineAnalysis || {}),
              ...Object.fromEntries(
                data.days.map((day, index) => {
                  const request =
                    batch.find(item => item.date === day.date && item.channel === day.channel) || batch[index] || {};
                  return [
                    request.key || day.date,
                    {
                      summary: cleanTimelineDisplayText(day.summary),
                      activityReason: cleanTimelineDisplayText(day.activityReason),
                      affinityContext: cleanTimelineDisplayText(day.affinityContext),
                      channel: request.channel || null,
                      version: 4
                    }
                  ];
                })
              )
            };
            set({
              contacts: current.contacts.map(item =>
                item.id === contactId
                  ? {
                      ...item,
                      timelineAnalysis,
                      timelineAnalysisModel: data.model || 'DSH 默认模型',
                      timelineAnalysisUpdatedAt: Date.now()
                    }
                  : item
              )
            });
            const savedKeys = new Set(
              data.days.map((day, index) => {
                const request =
                  batch.find(item => item.date === day.date && item.channel === day.channel) || batch[index] || {};
                return request.key || day.date;
              })
            );
            return {
              saved: savedKeys.size,
              missing: batch.map(day => day.key || day.date).filter(key => !savedKeys.has(key))
            };
          };
          for (const batch of batches) {
            stopIfAborted();
            set({
              timelineAnalysisProgress: `正在分析 ${completed} / ${days.length} 个日期`,
              timelineAnalysisDone: completed,
              timelineAnalysisTotal: days.length
            });
            try {
              const result = await saveBatch(batch);
              completed += result.saved;
              for (const date of result.missing) {
                stopIfAborted();
                try {
                  const retried = await saveBatch(batch.filter(day => (day.key || day.date) === date));
                  completed += retried.saved;
                  if (!retried.saved) failedDates.push(date + '（重试后仍无该日期结果）');
                } catch (error) {
                  if (error.name === 'AbortError') throw error;
                  failedDates.push(date + '（' + (error.message || '重试失败') + '）');
                }
              }
            } catch (error) {
              if (error.name === 'AbortError') throw error;
              for (const day of batch) {
                stopIfAborted();
                set({
                  timelineAnalysisProgress: `正在逐日重试 ${completed} / ${days.length} 个日期`,
                  timelineAnalysisDone: completed,
                  timelineAnalysisTotal: days.length
                });
                try {
                  const result = await saveBatch([day]);
                  completed += result.saved;
                  if (!result.saved) failedDates.push((day.key || day.date) + '（接口没有返回该日期的结果）');
                } catch (inner) {
                  if (inner.name === 'AbortError') throw inner;
                  failedDates.push(day.date + '（' + (inner.message || '分析失败') + '）');
                }
              }
            }
            set({
              timelineAnalysisProgress: `已分析 ${completed} / ${days.length} 个日期`,
              timelineAnalysisDone: completed,
              timelineAnalysisTotal: days.length
            });
          }
          if (ticket === timelineRequest)
            set({
              timelineAnalysisContact: '',
              timelineAnalysisProgress: '',
              status: failedDates.length
                ? `已分析 ${completed} / ${days.length} 个日期，${failedDates.length} 个日期未能分析（${failedDates.slice(0, 2).join('；')}），可再次点击继续分析重试。`
                : `已完成 ${days.length} 个日期的 AI 分析。`
            });
        } catch (error) {
          if (ticket === timelineRequest)
            set({
              timelineAnalysisContact: '',
              timelineAnalysisProgress: '',
              status:
                error.name === 'AbortError'
                  ? '已停止 AI 日期分析。'
                  : 'AI 日期分析中断：' + (error.message || '请求失败') + '；已完成的日期已保存，点击可继续。'
            });
        } finally {
          if (ticket === timelineRequest) timelineController = null;
        }
      }
      function commitImport() {
        const s = store.getSnapshot();
        if (!E.identityReady(s.pending, s.self, s.target)) return;
        cancel();
        const messages = s.pending.messages,
          pairMessages = messages.filter(m => m.sender === s.self || m.sender === s.target),
          avatarFor = name => {
            const id = messages.find(message => message.sender === name && message.senderId)?.senderId;
            if (!id) return null;
            return (
              (s.pending.avatars || []).find(
                file => file.name.replace(/\.[^.]+$/, '').toLowerCase() === id.toLowerCase()
              ) || null
            );
          },
          contact = {
            id: 'contact-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
            self: s.self,
            target: s.target,
            selfAvatarFile: avatarFor(s.self),
            targetAvatarFile: avatarFor(s.target),
            messages,
            pairCount: pairMessages.length,
            mediaAssets: s.pending.assets || [],
            facts: E.extractFacts(pairMessages.filter(m => m.sender === s.target)),
            isSample: s.pending.isSample
          };
        const merged = E.mergeContactImport(s.contacts, contact);
        set({
          undoImportContacts: s.contacts,
          importHistory: [
            ...(s.importHistory || []),
            { name: s.importName || '聊天记录', at: Date.now(), added: merged.added || 0 }
          ].slice(-20),
          lastImportResult: {
            added: merged.added || 0,
            dates: [...new Set(messages.map(m => formatChatDayKey(m.timestamp)))].filter(d => d !== '日期未知').sort(),
            name: s.importName
          },
          contacts: merged.contacts,
          selectedId: merged.contact.id,
          drafts: { ...(s.drafts || {}), ...(s.selectedId ? { [s.selectedId]: savedDraft(s) } : {}) },
          pending: null,
          ...resetDraft(),
          status: ''
        });
        nav('import', 'result');
        analyzeProfile(merged.contact);
        analyzeTimeline(merged.contact.id, {});
      }
      function ImportView({ s, contact, tab }) {
        const senders = s.pending ? [...new Set(s.pending.messages.map(m => m.sender))] : [];
        if (!s.persistenceReady) return box('正在加载联系人…');
        if (tab === 'result')
          return contact
            ? h(
                'div',
                null,
                box(
                  '导入完成',
                  h('h3', null, contact.target + (contact.isSample ? ' · 虚构示例' : '')),
                  h('p', null, `新增 ${s.lastImportResult?.added || 0} 条 · 共 ${contact.messages.length} 条消息`),
                  s.lastImportResult?.dates?.length > 0 &&
                    h('p', null, `本次记录日期：${s.lastImportResult.dates[0]} 至 ${s.lastImportResult.dates.at(-1)}`),
                  h(
                    'div',
                    { className: 'rn-actions' },
                    button('查看联系人档案', () => nav('profile', 'basic'), { className: 'primary' }),
                    button('查看行为记录', () => nav('behavior', 'metrics')),
                    button('继续导入', () => nav('import', 'file'))
                  )
                ),
                timelineAnalysisCard(s, contact)
              )
            : empty();
        if (tab === 'identity')
          return s.pending
            ? box(
                '确认聊天双方',
                h('p', null, `${s.importName} · ${s.pending.messages.length} 条记录 · ${senders.length} 位发言人`),
                h(
                  'p',
                  { className: 'rn-muted' },
                  `媒体附件：${s.pending.media?.total || 0} 项，已在本地匹配 ${s.pending.media?.linked || 0} 项，未匹配 ${s.pending.media?.missing || 0} 项。`
                ),
                h(
                  'div',
                  { className: 'rn-form rn-identity' },
                  select('哪位是你？', s.self, [['', '请选择'], ...senders.map(v => [v, v])], self =>
                    set(self && self === s.target ? { self, target: s.self } : { self })
                  ),
                  button('⇄ 交换', () => set({ self: s.target, target: s.self }), {
                    disabled: !s.self && !s.target,
                    'aria-label': '交换双方身份',
                    title: '交换双方身份'
                  }),
                  select('哪位是联系人？', s.target, [['', '请选择'], ...senders.map(v => [v, v])], target =>
                    set(target && target === s.self ? { target, self: s.target } : { target })
                  )
                ),
                senders.length > 2 && muted('检测到多位发言人：只有你选定的两位之间的消息会进入分析。'),
                h(
                  'div',
                  { className: 'rn-actions' },
                  button('确认并导入', commitImport, {
                    className: 'primary',
                    disabled: !E.identityReady(s.pending, s.self, s.target)
                  }),
                  button('重新选择文件', () => nav('import', 'file'))
                )
              )
            : box(
                '尚未选择文件',
                muted('先上传聊天文件，再确认双方身份。'),
                button('选择聊天文件', () => nav('import', 'file'))
              );
        const onDrag = (e, on) => {
          e.preventDefault();
          e.currentTarget.classList.toggle('rn-drag', on);
        };
        return box(
          '导入聊天记录',
          h(
            'div',
            {
              className: 'rn-upload',
              onDragOver: e => onDrag(e, true),
              onDragEnter: e => onDrag(e, true),
              onDragLeave: e => onDrag(e, false),
              onDrop: e => {
                onDrag(e, false);
                if (s.importBusy) return;
                const file = e.dataTransfer?.files?.[0];
                if (file) importFile(file);
              }
            },
            h('span', { style: { fontSize: 28 }, 'aria-hidden': true }, '↥'),
            h('strong', null, '拖入或选择单个聊天文件'),
            muted('支持微信 JSON、HTML、PDF，以及 QQ / 微信 TXT。文件只在本机读取。'),
            h('input', {
              type: 'file',
              accept: '.json,.html,.pdf,.txt,.bak',
              'aria-label': '选择聊天文件',
              onChange: e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                importFile(file);
              }
            }),
            button(
              s.importBusy ? '正在读取…' : '选择聊天文件',
              e => {
                const input = e.currentTarget.parentElement.querySelector('input[type=file]');
                input?.click();
              },
              { className: 'primary', disabled: s.importBusy }
            )
          ),
          h(
            'details',
            { className: 'rn-paste-import' },
            h('summary', null, '粘贴聊天记录'),
            h('textarea', {
              'aria-label': '粘贴 TXT 或 JSON 聊天记录',
              style: { width: '100%', minHeight: 120 },
              placeholder: '粘贴 TXT 或 JSON 聊天记录'
            }),
            button(
              '读取粘贴内容',
              e => {
                const text = e.currentTarget.parentElement.querySelector('textarea').value;
                if (text.trim())
                  importFile(
                    new File([text], text.trimStart().startsWith('{') ? '粘贴聊天.json' : '粘贴聊天.txt', {
                      type: 'text/plain'
                    })
                  );
              },
              { disabled: s.importBusy }
            )
          ),
          h(
            'p',
            { role: 'status', className: 'rn-status' + (s.importError ? ' rn-error' : '') },
            s.importError || (s.importBusy ? '正在读取…' : '')
          )
        );
      }
      function timelineAnalysisCard(s, contact) {
        // 有记录日期数由 E.timelineDayCount 计算并缓存；大联系人在后台算完前先显示统计中。
        if (!(!E.isAnalysisReady || E.isAnalysisReady(contact)))
          return box('AI 聊天分析', muted('正在后台统计有记录的日期（' + contact.messages.length + ' 条消息）…'));
        const total = E.timelineDayCount(
            contact.messages,
            contact.self,
            contact.target,
            contact.interactionCorrections || []
          ),
          count = Object.values(contact.timelineAnalysis || {}).filter(day => day?.version === 4).length,
          busy = s.timelineAnalysisContact === contact.id;
        return box(
          'AI 聊天分析',
          muted(
            busy
              ? s.timelineAnalysisProgress || '正在分析…'
              : count
                ? `已分析 ${count} / ${total} 个有记录日期。`
                : '分析全部有记录日期。'
          ),
          busy && progressBar(s.timelineAnalysisDone, s.timelineAnalysisTotal, '日期分析进度'),
          button(
            busy ? '正在分析…' : count >= total ? '重新生成全部日期总结' : count ? '继续分析日期' : '开始 AI 分析',
            () => analyzeTimeline(contact.id, { force: count >= total }),
            { className: 'primary', disabled: busy }
          )
        );
      }
      const messageChannel = m => (/QQ/i.test((m.file || '') + ' ' + (m.source || '')) ? 'qq' : 'wechat');
      function markProfileSettled(contact) {
        set({
          contacts: store
            .getSnapshot()
            .contacts.map(c => (c.id === contact.id ? { ...c, profileNeedsRefresh: false } : c)),
          status: '已标记为整理；需要时可随时手动更新档案。'
        });
      }
      async function analyzeProfile(contact, httpPost = hostPost) {
        if (store.getSnapshot().profileBusy) return;
        const ticket = ++profileRequest;
        profileController?.abort();
        profileController = new AbortController();
        const valid = () =>
          ticket === profileRequest &&
          store.getSnapshot().selectedId === contact.id &&
          selected(store.getSnapshot())?.messages === contact.messages;
        set({ profileBusy: true, status: '正在整理 QQ 与微信联系人资料…' });
        const requestMessages = new Map(
          contact.messages.map((message, id) => [id, { ...message, stableId: E.profileMessageId(message) }])
        );
        try {
          const input = contact.messages
              .map((m, id) => ({ m, id }))
              .filter(
                ({ m }) =>
                  m.sender === contact.target &&
                  m.text?.trim() &&
                  !/^【(?:QQ小程序|图片|视频|语音|表情|系统|媒体|转发)/.test(m.text)
              ),
            batches = [];
          let batch = [];
          for (const { m, id } of input) {
            const row = { id, text: m.text.slice(0, 2000) };
            if (batch.length && (batch.length >= 450 || JSON.stringify([...batch, row]).length > 24000)) {
              batches.push(batch);
              batch = [];
            }
            batch.push(row);
          }
          if (batch.length) batches.push(batch);
          if (!batches.length) throw new Error('没有可整理的对方文本消息。');
          const facts = [...(contact.facts || [])];
          for (let i = 0; i < batches.length; i++) {
            set({ status: `正在整理联系人资料 ${i + 1} / ${batches.length}…` });
            const response = await httpPost(
                'profile-analysis',
                { target: contact.target, messages: batches[i] },
                { signal: profileController.signal }
              ),
              data = await response.json();
            if (!valid()) return;
            if (!response.ok || !data.ok) throw new Error(data.error || '资料分析失败');
            const liveMessages = store.getSnapshot().contacts.find(c => c.id === contact.id)?.messages || [];
            for (const f of data.facts || []) {
              const resolved = E.resolveProfileResponseFact(f, requestMessages, liveMessages, contact.target);
              if (resolved) facts.push(resolved);
            }
            const partial = [...new Map(facts.map(f => [f.field + '|' + f.value, f])).values()],
              snapshot = store.getSnapshot();
            set({ contacts: snapshot.contacts.map(c => (c.id === contact.id ? { ...c, facts: partial } : c)) });
          }
          const unique = [...new Map(facts.map(f => [f.field + '|' + f.value, f])).values()];
          const current = store.getSnapshot();
          set({
            contacts: current.contacts.map(c =>
              c.id === contact.id ? { ...c, facts: unique, profileAnalyzedAt: Date.now() } : c
            ),
            status: `已整理 ${unique.length} 条联系人资料。`
          });
          await summarizeProfile({ ...contact, facts: unique }, ticket);
        } catch (error) {
          if (valid() && error.name !== 'AbortError') set({ status: '资料整理失败：' + error.message });
        } finally {
          if (ticket === profileRequest) set({ profileBusy: false });
        }
      }
      async function summarizeProfile(contact) {
        set({ profileBusy: true, status: '正在归纳联系人档案…' });
        const ticket = profileRequest;
        const valid = () => ticket === profileRequest && store.getSnapshot().selectedId === contact.id;
        const requestMessages = new Map(
          contact.messages.map((message, id) => [id, { ...message, stableId: E.profileMessageId(message) }])
        );
        try {
          const ids = [
            ...new Set(
              (contact.facts || [])
                .filter(
                  f =>
                    (f.quote?.trim().length >= 5 ||
                      /^(?:我)?(?:很)?(?:喜欢|爱好|爱吃|偏好|讨厌|不喜欢).{1,10}$/.test(f.quote || '')) &&
                    !/某食品|某东西/.test(f.value)
                )
                .map(f =>
                  contact.messages.findIndex(
                    m =>
                      m.sender === contact.target &&
                      m.text === f.message?.text &&
                      String(m.timestamp) === String(f.message?.timestamp)
                  )
                )
                .filter(id => id >= 0)
            )
          ];
          const messages = ids.map(id => ({ id, text: contact.messages[id].text.slice(0, 2000) }));
          // Nothing quotable to summarize is not a failure: keeping the "new chats
          // pending" banner forever is worse than clearing it with a plain status.
          if (!messages.length) {
            set({
              contacts: store
                .getSnapshot()
                .contacts.map(c => (c.id === contact.id ? { ...c, profileNeedsRefresh: false } : c)),
              status: '没有可归纳的新资料，已清除「待整理」提示。'
            });
            return;
          }
          const response = await hostPost(
              'profile-analysis',
              { target: contact.target, messages, mode: 'summary' },
              { signal: profileController.signal }
            ),
            data = await response.json();
          if (!valid()) return;
          if (!response.ok || !data.ok) throw new Error(data.error || '档案归纳失败');
          const current = store.getSnapshot(),
            liveMessages = current.contacts.find(c => c.id === contact.id)?.messages || [],
            profileSummary = (data.facts || [])
              .filter(E.supportedProfileSummary)
              .map(f => E.resolveProfileResponseFact(f, requestMessages, liveMessages, contact.target))
              .filter(Boolean);
          set({
            contacts: current.contacts.map(c =>
              c.id === contact.id ? { ...E.mergeProfileAnalysis(c, profileSummary), profileNeedsRefresh: false } : c
            ),
            status: '联系人档案已更新。'
          });
        } catch (error) {
          if (valid() && error.name !== 'AbortError') set({ status: '档案整理失败：' + error.message });
        } finally {
          if (ticket === profileRequest) set({ profileBusy: false });
        }
      }
      function Profile({ contact, tab, s }) {
        React.useEffect(() => {
          if (!contact || !contact.profileNeedsRefresh || s.profileBusy) return;
          const key = contact.id + '#' + (contact.messages?.length || 0);
          if (autoProfileTried.has(key)) return;
          autoProfileTried.add(key);
          analyzeProfile(contact);
        }, [contact?.id, contact?.profileNeedsRefresh, s.profileBusy]);
        const [editing, setEditing] = React.useState(null),
          [editValue, setEditValue] = React.useState(''),
          [addField, setAddField] = React.useState('daily'),
          [editMode, setEditMode] = React.useState('edit'),
          [effectiveAt, setEffectiveAt] = React.useState(''),
          [view, setView] = React.useState('active'),
          [undo, setUndo] = React.useState(null);
        React.useEffect(() => {
          setEditing(null);
          setView('active');
          setUndo(null);
        }, [contact?.id, tab]);
        if (!contact) return empty();
        if (tab === 'stage')
          return box(
            contact.target + (contact.isSample ? ' · 虚构示例' : ''),
            h(RelationStageView, {
              contact,
              onAction: action => {
                const current = store.getSnapshot();
                set({
                  contacts: current.contacts.map(c => (c.id === contact.id ? E.changeRelationProfile(c, action) : c)),
                  status: '关系画像与阶段已保存。'
                });
              },
              onEvidence: ref => showEvidence(contact.id, ref)
            })
          );
        const fields =
            tab === 'basic'
              ? [
                  ['city', '城市'],
                  ['job', '工作情况'],
                  ['daily', '生活习惯'],
                  ['recent', '最近近况'],
                  ['agreement', '重要约定'],
                  ['style', '沟通风格（行为模式）'],
                  ['boundary', '明确边界'],
                  ['followup', '待跟进事项'],
                  ['inference', '可能解释（推测）']
                ]
              : [
                  ['interests', '兴趣爱好'],
                  ['preferences', '个人偏好']
                ],
          all = E.profileRows(contact),
          facts = all.filter(
            f =>
              (f.manual || E.supportedProfileSummary(f)) &&
              (view === 'active'
                ? f.status === 'active'
                : view === 'pending'
                  ? f.status === 'pending'
                  : ['archived', 'superseded'].includes(f.status))
          );
        const act = action => {
          const current = store.getSnapshot();
          set({ contacts: current.contacts.map(c => (c.id === contact.id ? E.changeProfile(c, action) : c)) });
        };
        const open = (fact, mode) => {
          setEditing(fact?.uid || 'new');
          setEditMode(mode);
          setEditValue(mode === 'update' ? '' : fact?.value || '');
          setAddField(fact?.field || fields[0][0]);
          setEffectiveAt(
            new Date()
              .toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai', hour12: false })
              .slice(0, 16)
              .replace(' ', 'T')
          );
        };
        const save = () => {
          if (!editValue.trim()) return;
          act({
            type: editing === 'new' ? 'add' : editMode,
            uid: editing,
            field: addField,
            value: editValue,
            effectiveAt: effectiveAt ? effectiveAt.replace('T', ' ') : undefined
          });
          setEditing(null);
        };
        const editor = h(
          'div',
          { className: 'rn-profile-editor' },
          editing === 'new' && select('资料分类', addField, fields, setAddField),
          h(
            'label',
            null,
            editMode === 'update' ? '现在的情况' : '资料内容',
            h('textarea', {
              value: editValue,
              onChange: e => setEditValue(e.target.value),
              maxLength: 600,
              rows: 3,
              'aria-label': '资料内容',
              placeholder: '填写准确的资料内容'
            })
          ),
          (editMode === 'update' || editing === 'new') &&
            h(
              'label',
              null,
              '生效时间',
              h('input', { type: 'datetime-local', value: effectiveAt, onChange: e => setEffectiveAt(e.target.value) })
            ),
          h(
            'div',
            { className: 'rn-actions' },
            button('保存', save, { className: 'primary', disabled: !editValue.trim() }),
            button('取消', () => setEditing(null))
          )
        );
        const statusLabels = { active: '当前', archived: '已归档', superseded: '历史情况', pending: '待确认' };
        return box(
          contact.target + (contact.isSample ? ' · 虚构示例' : ''),
          h(ProfileLifecycleView, { contact, onAction: act, onEvidence: ref => showEvidence(contact.id, ref) }),
          contact.profileNeedsRefresh &&
            h(
              'div',
              { className: 'rn-profile-undo' },
              '新增聊天待整理',
              button('分析新增资料', () => analyzeProfile(contact), { disabled: s.profileBusy }),
              button('标记为已整理', () => markProfileSettled(contact), { disabled: s.profileBusy })
            ),
          h(
            'div',
            { className: 'rn-profile-filters' },
            ...['active', 'pending', 'history'].map(key =>
              button(
                key === 'active'
                  ? '当前资料'
                  : key === 'pending'
                    ? '待确认 ' + all.filter(f => f.status === 'pending').length
                    : '历史资料',
                () => {
                  setView(key);
                  setEditing(null);
                },
                { 'aria-pressed': view === key }
              )
            )
          ),
          undo &&
            h(
              'div',
              { className: 'rn-profile-undo' },
              h('span', null, '资料已删除'),
              button('撤销', () => {
                act({ type: 'undoDelete', uid: undo });
                setUndo(null);
              })
            ),
          editing === 'new' && editor,
          ...fields.map(([field, label]) => {
            const rows = facts.filter(f => f.field === field);
            if (!rows.length) return null;
            return h(
              'section',
              { className: 'rn-fact', key: field },
              h('h3', null, label),
              ...rows.map(f =>
                h(
                  'article',
                  { key: f.uid, className: 'rn-profile-card' },
                  h(
                    'div',
                    { className: 'rn-profile-card-head' },
                    h(
                      'small',
                      null,
                      statusLabels[f.status],
                      f.confirmed ? ' · 已确认' : '',
                      f.field === 'inference' ? ' · 推测，不代表真实想法' : '',
                      f.provenance === 'model' ? ' · 模型提议' : '',
                      Number.isFinite(f.confidence) ? ' · 可信度 ' + Math.round(f.confidence * 100) + '%' : ''
                    ),
                    h(
                      'details',
                      { className: 'rn-profile-menu' },
                      h('summary', { 'aria-label': '资料操作', title: '资料操作' }, '⋯'),
                      h(
                        'div',
                        { className: 'rn-profile-menu-items' },
                        ...(f.status === 'active'
                          ? [
                              button('编辑纠错', () => open(f, 'edit')),
                              button('更新近况', () => open(f, 'update')),
                              button('归档', () => act({ type: 'archive', uid: f.uid }))
                            ]
                          : f.status === 'pending'
                            ? [
                                button('采用并替换当前资料', () =>
                                  act({ type: 'accept', uid: f.uid, replaceCurrent: true })
                                ),
                                button('作为补充采用', () => act({ type: 'accept', uid: f.uid })),
                                button('编辑后采用', () => open(f, 'edit'))
                              ]
                            : [
                                button('恢复并替换后续版本', () => act({ type: 'restore', uid: f.uid })),
                                button('恢复并保留现有资料', () => act({ type: 'restore', uid: f.uid, keepBoth: true }))
                              ]),
                        button('删除', () => {
                          act({ type: 'delete', uid: f.uid });
                          setUndo(f.uid);
                        })
                      )
                    )
                  ),
                  f.status === 'pending' &&
                    h(
                      'div',
                      { className: 'rn-profile-comparison' },
                      h('small', null, '当前资料'),
                      ...all
                        .filter(old => old.field === f.field && old.status === 'active')
                        .map(old => h('p', { key: old.uid }, old.value)),
                      h('small', null, '新提取的资料')
                    ),
                  editing === f.uid ? editor : h('p', null, f.value),
                  f.effectiveAt &&
                    h(
                      'small',
                      { className: 'rn-profile-date' },
                      '生效：' +
                        formatChatTimestamp(f.effectiveAt) +
                        (f.effectiveUntil ? ' — ' + formatChatTimestamp(f.effectiveUntil) : '')
                    ),
                  f.quote &&
                    h(
                      'details',
                      { className: 'rn-profile-evidence' },
                      h('summary', null, '查看依据'),
                      h('blockquote', null, f.quote),
                      button('定位资料原文', () =>
                        showEvidence(contact.id, {
                          sourceMessageIds: f.sourceMessageIds,
                          message: f.message,
                          quote: f.quote
                        })
                      ),
                      f.message && source(f.message)
                    ),
                  f.revisions?.length > 0 &&
                    h(
                      'details',
                      null,
                      h('summary', null, '修改记录'),
                      ...f.revisions.map((revision, i) =>
                        h('p', { key: i }, formatChatTimestamp(revision.at) + ' · ' + revision.value)
                      )
                    )
                )
              )
            );
          }),
          !facts.length &&
            muted(view === 'active' ? '暂无当前资料。' : view === 'pending' ? '暂无待确认资料。' : '暂无历史资料。')
        );
      }
      function InteractionEvidence({ contact }) {
        // 全部记录与三个场景的评分（2 万条合计约 5 秒）：由 E.analyzeInteractionEvidence 计算并缓存。
        const grouped = React.useMemo(() => E.sceneGroups(contact.messages), [contact.messages]);
        const { analysis, sceneReports } = E.analyzeInteractionEvidence(contact);
        const correct = (row, excluded) => {
          const current = store.getSnapshot();
          set({
            contacts: current.contacts.map(c =>
              c.id === contact.id
                ? E.correctInteraction(c, {
                    key: row.key,
                    kind: row.kind,
                    excluded,
                    note: excluded ? '用户标记误识别' : '用户恢复识别'
                  })
                : c
            )
          });
        };
        const metricValues = [
          [analysis.score ?? '未评分', '关系指数（全部记录）'],
          [analysis.indicators.find(item => item.kind === 'positive').count, '正向表达条数'],
          [analysis.answeredTurns, '回应问题回合'],
          [analysis.continuedTurns, '承接话题回合']
        ];
        const metricCards = metricValues.map(([value, label]) =>
          h('div', { className: 'rn-metric', key: label }, h('span', null, label), h('strong', null, value))
        );
        const sceneLabels = { work: '工作', daily: '日常', mixed: '混合', unknown: '未分类' };
        const sceneRows = ['work', 'daily', 'mixed'].map(scene => {
          const items = grouped[scene],
            report = sceneReports[scene];
          return muted(sceneLabels[scene] + '场景消息 ' + items.length + ' 条，关系指数 ' + (report.score ?? '未评分'));
        });
        const sceneSummary = Object.entries(sceneLabels)
          .map(([key, label]) => label + ' ' + analysis.scenes[key])
          .join('，');
        const initiativeSummary = Object.entries(sceneLabels)
          .map(([key, label]) => label + ' ' + analysis.startsByScene[key])
          .join('，');
        return box(
          '互动评分与识别证据',
          muted(
            '关系分析 v3 规则层，合并全部回合评分；系统与媒体占位排除计分。下方十类识别是关系指数的输入，标记误识别后所有页面立即重算。指数概括可观察的互动过程，不是好感概率。'
          ),
          h('div', { className: 'rn-metrics' }, ...metricCards),
          analysis.v3?.scored &&
            h(
              'p',
              { className: 'rn-muted' },
              '维度估计：' +
                E.DIMENSIONS.map(d => d.label + ' ' + Math.round(analysis.v3.dims[d.key].estimate * 100) / 100).join(
                  '、'
                ) +
                '；摩擦 ' +
                Math.round(analysis.v3.friction.estimate * 100) / 100 +
                (analysis.v3.boundary.rule ? '；出现明确边界，指数封顶 30' : '') +
                '。'
            ),
          h('p', null, '对方回合场景：' + sceneSummary),
          h('p', null, '主动发起场景：' + initiativeSummary),
          ...sceneRows,
          analysis.turnEvidence.some(row => row.needsReview) &&
            h(
              'details',
              null,
              h('summary', null, '待核对的含糊回复'),
              ...analysis.turnEvidence
                .filter(row => row.needsReview)
                .map((row, index) =>
                  h(
                    'article',
                    { key: index },
                    h('blockquote', null, row.quote),
                    source(row.message),
                    muted('上下文不足，未计入摩擦分')
                  )
                )
            ),
          analysis.ambiguousCorrectionCount > 0 &&
            h(
              'p',
              { role: 'status' },
              '有 ' + analysis.ambiguousCorrectionCount + ' 条旧纠正无法唯一定位，请重新核对原文。'
            ),
          ...analysis.indicators.map(indicator =>
            h(
              'details',
              { key: indicator.kind },
              h('summary', null, indicator.label + ' · ' + indicator.count + ' 条'),
              ...indicator.evidence.map((row, index) =>
                h(
                  'article',
                  { className: 'rn-message', key: row.key + index },
                  h('blockquote', null, row.quote),
                  row.signal && h('small', { className: 'rn-muted' }, row.signal.label + ' · 同轮取最高层级'),
                  source(row.message),
                  h('small', null, row.excluded ? '已排除此项识别' : '计入指标'),
                  button(row.excluded ? '恢复识别' : '标记误识别', () => correct(row, !row.excluded))
                )
              )
            )
          ),
          h(
            'details',
            null,
            h('summary', null, '纠正历史'),
            ...(contact.interactionCorrections || []).map((item, index) =>
              h(
                'p',
                { key: index },
                formatChatTimestamp(item.at || item.createdAt) +
                  ' · ' +
                  item.kind +
                  ' · ' +
                  (item.excluded ? '排除' : '恢复') +
                  ' · ' +
                  (item.note || '')
              )
            )
          )
        );
      }
      const Behavior = createBehaviorPage(() => ({
        E,
        InteractionEvidence,
        PeriodReviewView,
        React,
        RelationshipInsightView,
        ScoringBasisView,
        ScoringRulesView,
        analyzeTimeline,
        box,
        button,
        cancelAffinity,
        empty,
        h,
        muted,
        nav,
        runAffinity,
        select,
        set,
        showEvidence,
        source,
        store
      }));
      function Goals({ s, contact, tab }) {
        const [title, setTitle] = React.useState(''),
          [dueDate, setDueDate] = React.useState(''),
          [linkedDate, setLinkedDate] = React.useState('');
        React.useEffect(() => {
          if (s.goalPrefill?.contactId === contact?.id) {
            setTitle(s.goalPrefill.title || '');
            setLinkedDate(s.goalPrefill.date || '');
          }
        }, [s.goalPrefill, contact?.id]);
        if (!contact) return empty();
        const goals = s.goals.filter(g => g.contactId === contact.id),
          shown = tab === 'progress' ? goals.filter(g => g.done) : goals;
        const titleInput = React.useRef(null);
        const update = (goal, change) =>
            set({ goals: store.getSnapshot().goals.map(g => (g.id === goal.id ? { ...g, ...change } : g)) }),
          openDate = date => {
            set({ behaviorDate: date });
            nav('behavior', 'daily');
          };
        return box(
          tab === 'progress' ? '已完成的行动' : '我的行动计划',
          tab === 'current' &&
            h(
              'form',
              {
                className: 'rn-form rn-goal-form',
                onSubmit: e => {
                  e.preventDefault();
                  if (!title.trim()) return;
                  set({
                    goals: [
                      ...store.getSnapshot().goals,
                      {
                        id: 'goal-' + Date.now(),
                        contactId: contact.id,
                        title: title.trim(),
                        done: false,
                        status: 'planned',
                        dueDate,
                        linkedDate
                      }
                    ]
                  });
                  setTitle('');
                  setDueDate('');
                  setLinkedDate('');
                }
              },
              h('input', {
                ref: titleInput,
                value: title,
                onChange: e => setTitle(e.target.value),
                placeholder: '填写约定或具体行动',
                'aria-label': '新行动计划',
                maxLength: 160
              }),
              h(
                'label',
                null,
                '截止日期',
                h('input', { type: 'date', value: dueDate, onChange: e => setDueDate(e.target.value) })
              ),
              h(
                'label',
                null,
                '关联聊天日期',
                h('input', { type: 'date', value: linkedDate, onChange: e => setLinkedDate(e.target.value) })
              ),
              h('button', { type: 'submit', disabled: !title.trim(), className: 'primary' }, '添加目标')
            ),
          h('p', { className: 'rn-muted' }, `已完成 ${goals.filter(g => g.done).length} / ${goals.length}`),
          ...shown.map(goal =>
            h(
              'div',
              { className: 'rn-goal', key: goal.id, style: { display: 'grid', gap: 8 } },
              h('strong', null, goal.title),
              select(
                '状态',
                goal.done ? 'done' : goal.status || 'planned',
                [
                  ['planned', '待进行'],
                  ['active', '进行中'],
                  ['done', '已完成']
                ],
                status =>
                  update(goal, {
                    status,
                    done: status === 'done',
                    completedAt:
                      status === 'done' ? new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) : ''
                  })
              ),
              h(
                'label',
                null,
                '截止日期',
                h('input', {
                  type: 'date',
                  value: goal.dueDate || '',
                  onChange: e => update(goal, { dueDate: e.target.value })
                })
              ),
              goal.linkedDate && button('查看 ' + goal.linkedDate + ' 聊天概览', () => openDate(goal.linkedDate)),
              goal.completedAt && muted('完成于 ' + goal.completedAt),
              button('删除', () => set({ goals: store.getSnapshot().goals.filter(g => g.id !== goal.id) }), {
                'aria-label': '删除目标：' + goal.title
              })
            )
          ),
          !shown.length &&
            (tab === 'progress'
              ? muted('还没有已完成的行动。先到「当前目标」把状态改为「已完成」，这里就会按完成时间列出来。')
              : h(
                  'div',
                  { className: 'rn-empty' },
                  h('h3', null, '还没有行动计划'),
                  muted(
                    '行动计划由你手动记录：一条具体的约定或下一步，例如下次见面的时间、需要回复的话题。目前不会自动从聊天记录生成目标。'
                  ),
                  h(
                    'div',
                    { className: 'rn-actions', style: { justifyContent: 'center' } },
                    button('手动添加目标', () => titleInput.current?.focus(), { className: 'primary' }),
                    button('查看最近对话', () => nav('behavior', 'daily')),
                    button('查看记录列表', () => nav('behavior', 'evidence'))
                  )
                ))
        );
      }
      function payload(s, contact) {
        return E.buildReplyPayload(s, {
          ...contact,
          messages: s.replyContextMessages || contact.messages,
          facts: [...(contact.facts || [])]
        });
      }
      async function models() {
        const ticket = ++modelRequest;
        set({ modelBusy: true, modelError: '' });
        try {
          const response = await hostPost('models', {});
          const data = await response.json();
          if (ticket !== modelRequest) return;
          if (!response.ok || data.ok === false) throw new Error(data.error || '读取模型失败');
          const providers = Array.isArray(data.providers) ? data.providers : [],
            def = data.default;
          const modelId = value =>
            typeof value === 'string'
              ? value
              : typeof value?.id === 'string'
                ? value.id
                : typeof value?.modelId === 'string'
                  ? value.modelId
                  : typeof value?.model_id === 'string'
                    ? value.model_id
                    : typeof value?.model === 'string'
                      ? value.model
                      : typeof value?.name === 'string'
                        ? value.name
                        : '';
          const hasProvider = provider => providers.some(item => item.id === provider),
            hasModel = (provider, model) =>
              providers.some(
                item =>
                  item.id === provider &&
                  Array.isArray(item.models) &&
                  item.models.some(value => modelId(value) === model)
              );
          const validDefault =
              def && typeof def.provider === 'string' && !!def.provider && typeof def.model === 'string' && !!def.model,
            defaultAvailable = validDefault && hasProvider(def.provider),
            current = store.getSnapshot();
          const preserveProvider = current.modelOverride && hasProvider(current.provider),
            provider = preserveProvider ? current.provider : defaultAvailable ? def.provider : providers[0]?.id || '',
            preserveModel = preserveProvider && hasModel(provider, current.model),
            catalog = providers.find(item => item.id === provider),
            fallbackModel =
              (Array.isArray(catalog?.models) ? catalog.models : []).map(modelId).find(value => !!value) || '',
            model = preserveModel
              ? current.model
              : defaultAvailable && provider === def.provider
                ? def.model
                : fallbackModel;
          const modelError = !providers.length
            ? 'DSH 没有返回可用服务商。'
            : !catalog
              ? '请选择服务商。'
              : catalog.modelsError ||
                (!catalog.models?.length && !model
                  ? 'DSH 未返回该服务商的模型列表；可输入已配置的模型 ID。'
                  : !model
                    ? '未找到可用模型，可输入已配置的模型 ID。'
                    : '');
          set({
            models: providers,
            modelCatalogRevision: Date.now(),
            modelBusy: false,
            modelDefault: defaultAvailable ? def : null,
            provider,
            model,
            modelError
          });
        } catch (error) {
          if (ticket === modelRequest) set({ modelBusy: false, modelError: error.message || '无法读取模型列表' });
        }
      }
      async function generate(ai, refine = '') {
        const s = store.getSnapshot(),
          contact = selected(s);
        if (!contact) return;
        cancel();
        const ticket = request,
          previous = s.draft;
        const keep = result => set({ ...result, previousDraft: previous, draftVersions: result.draftVersions || [] });
        if (!ai) {
          try {
            const candidates = ['gentle', 'concise', 'direct'].map(tone => {
              const result = E.generateLocalDraft({ ...contact, scenario: s.scenario, tone, intent: s.intent });
              return {
                label: tone === 'gentle' ? '自然接话' : tone === 'concise' ? '简短回复' : '直接清晰',
                text: result.draft
              };
            });
            keep({
              draft: candidates[0].text,
              draftVersions: candidates,
              draftReason: '',
              draftSource: '本地草稿',
              status: '草稿已生成。'
            });
          } catch (e) {
            set({ status: e.message });
          }
          return;
        }
        if (!s.provider || !s.model) {
          await models();
          if (
            ticket !== request ||
            store.getSnapshot().selectedId !== contact.id ||
            selected(store.getSnapshot())?.messages !== contact.messages
          )
            return;
          const ready = store.getSnapshot();
          if (ready.provider && ready.model) return generate(ai, refine);
          set({ status: 'DSH 尚未提供可用模型，请在设置中选择。' });
          return;
        }
        controller = new AbortController();
        set({ replyBusy: true, status: '正在生成回复…' });
        try {
          const variants = refine
              ? [{ label: refine, tone: s.tone }]
              : [
                  { label: '自然接话', tone: 'gentle' },
                  { label: '简短回复', tone: 'concise' },
                  { label: '直接清晰', tone: 'direct' }
                ],
            results = [];
          for (const variant of variants) {
            const state = {
              ...s,
              tone: variant.tone,
              intent: refine ? (s.intent + '；请改写以下草稿，要求' + refine + '：' + previous).slice(0, 500) : s.intent
            };
            const response = await hostPost('reply', payload(state, contact), { signal: controller.signal }),
              data = await response.json();
            if (ticket !== request || store.getSnapshot().selectedId !== contact.id) return;
            if (!response.ok || data.ok === false || typeof data.draft !== 'string')
              throw new Error(data.error || '未收到有效草稿');
            results.push({ label: variant.label, text: data.draft });
            keep({
              draft: results[0].text,
              draftVersions: [...results],
              draftSource: 'AI · ' + s.model,
              draftReason: '',
              draftEvidence: [],
              status: '已生成 ' + results.length + ' 个候选…'
            });
          }
          set({ status: '回复草稿已生成。' });
        } catch (error) {
          if (ticket === request)
            set({ status: error.name === 'AbortError' ? '已取消生成。' : '生成失败：' + error.message });
        } finally {
          if (ticket === request) {
            set({ replyBusy: false });
            controller = null;
          }
        }
      }
      function DraftEditor({ value, onChange }) {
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
      }
      const Replies = createRepliesPage(() => ({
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
        store,
        autoAnalysisScheduler
      }));

      const Settings = createSettingsPage(() => ({
        E,
        React,
        SelfPlanView,
        ShareScopeView,
        box,
        button,
        cancel,
        h,
        invalidateRequests,
        models,
        muted,
        persistence,
        select,
        selected,
        set,
        store
      }));
      function TabStrip({ label, items, selected, onSelect, className }) {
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
      }
      function SettingsMenu() {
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
      }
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
      const PULSE_MAX_MESSAGES = 40000;
      function HeadAvatar({ contact }) {
        const data = contact.targetAvatarData || contact.targetAvatarFile,
          src = typeof data === 'string' ? data : data ? localFileUrl(data) : '';
        return h(
          'span',
          { className: 'rn-identity-avatar', 'aria-hidden': true },
          src ? h('img', { src, alt: '' }) : Array.from(contact.target || '?')[0]
        );
      }
      // 页头的“关系脉搏”：最近 20 周的互动指数折线 + 最新平滑值。点击进入关系分析。
      function Pulse({ contact }) {
        const analysis =
          (contact.messages?.length || 0) <= PULSE_MAX_MESSAGES && (!E.isAnalysisReady || E.isAnalysisReady(contact))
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
      function StatusToast({ text, busy, onClose }) {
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
      }
      function NativePanelIcon({ size = 20 }) {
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
      }
      function NativePanel() {
        return h(
          'div',
          { className: 'rn-native-panel', style: { height: '100%', minHeight: 0, overflow: 'hidden' } },
          h(Page, {})
        );
      }
      function mountWorkspace(ctx, { entry, label, namespace }) {
        const PANEL_ID = 'relationship-notes';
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
                NativePanelIcon
              )
            );
          }, 'local-relationship-notes: native panel');
        });
      }
      // 来源筛选后的联系人按（联系人, 来源）缓存：每次渲染都新建消息数组会让所有分析缓存失效。
      const sourceViews = new WeakMap();
      function sourceView(contact, source) {
        const hit = sourceViews.get(contact)?.[source];
        if (hit) return hit;
        const messages = contact.messages.filter(m => channelOf(m) === source),
          view = {
            ...contact,
            messages,
            pairCount: messages.filter(m => m.sender === contact.self || m.sender === contact.target).length,
            timelineAnalysis: {}
          };
        sourceViews.set(contact, { ...sourceViews.get(contact), [source]: view });
        return view;
      }
      function Page() {
        const s = useState(),
          contact = selected(s),
          route = E.resolveNavigation(s.feature, s.tab),
          n = route.item,
          panelRef = React.useRef(null),
          focusMode = React.useRef('panel'),
          firstRender = React.useRef(true),
          firstMotion = React.useRef(true);
        // 页面切换时的一次短淡入：只回应用户的导航动作；减少动态效果时跳过。
        React.useEffect(() => {
          if (firstMotion.current) {
            firstMotion.current = false;
            return;
          }
          const node = panelRef.current;
          if (
            !node?.animate ||
            (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
          )
            return;
          node.animate(
            [
              { opacity: 0, transform: 'translateY(6px)' },
              { opacity: 1, transform: 'none' }
            ],
            { duration: 220, easing: 'cubic-bezier(.2,.7,.2,1)' }
          );
        }, [route.group.id, n.id, route.tab]);
        React.useEffect(() => {
          if (n.id === 'replies' || (n.id === 'behavior' && route.tab === 'insight')) models();
        }, [n.id, route.tab]);
        React.useEffect(() => {
          if (firstRender.current) {
            firstRender.current = false;
            return;
          }
          const mode = focusMode.current;
          focusMode.current = 'panel';
          if (mode === 'none') return;
          const tab =
            mode === 'context' && typeof document !== 'undefined'
              ? document.getElementById('rn-tab-rn-context-tabs-' + n.id + '__' + route.tab)
              : mode === 'group' && typeof document !== 'undefined'
                ? document.getElementById('rn-tab-rn-group-tabs-' + route.group.id)
                : null;
          if (tab && typeof tab.focus === 'function') tab.focus({ preventScroll: true });
          else if (mode === 'panel') panelRef.current?.focus?.({ preventScroll: true });
        }, [route.group.id, n.id, route.tab]);
        const sourceEnabled = n.id === 'behavior' && route.tab !== 'insight',
          sourceChoice = s.recordSource || 'all',
          sourceCounts = contact
            ? {
                qq: contact.messages.filter(m => channelOf(m) === 'qq').length,
                wechat: contact.messages.filter(m => channelOf(m) !== 'qq').length
              }
            : { qq: 0, wechat: 0 },
          shownContact =
            contact && sourceEnabled && sourceChoice !== 'all' ? sourceView(contact, sourceChoice) : contact;
        React.useEffect(() => {
          if (contact) offload.warm(contact);
          if (shownContact && shownContact !== contact) offload.warm(shownContact);
        });
        // 大联系人在后台分析完成前，需要整段分析的页面先显示等待，避免主线程卡住数秒。
        const analysisWaiting =
          contact &&
          (n.id === 'behavior' || (n.id === 'profile' && route.tab === 'stage')) &&
          !(!E.isAnalysisReady || E.isAnalysisReady(shownContact));
        let content;
        if (n.id === 'import') content = h(ImportView, { s, contact, tab: route.tab });
        if (n.id === 'profile') content = h(Profile, { s, contact: shownContact, tab: route.tab });
        if (n.id === 'behavior') content = h(Behavior, { s, contact: shownContact, tab: route.tab });
        if (n.id === 'goals') content = h(Goals, { s, contact, tab: route.tab });
        if (n.id === 'replies') content = h(Replies, { s, contact, tab: route.tab });
        if (n.id === 'settings') content = h(Settings, { s, tab: route.tab });
        if (analysisWaiting)
          content = box(
            '正在后台分析',
            h(
              'p',
              { role: 'status', className: 'rn-muted' },
              `正在后台分析 ${shownContact.messages.length} 条消息，完成后自动显示；其他页面可以照常使用。`
            )
          );
        const groupItems = E.NAVIGATION.map(group => [group.id, group.label, group.id]),
          contextItems = E.groupTabs(route.group).map(tab => [tab.key, tab.label]),
          selectedContextKey = n.id + '__' + route.tab;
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
          h(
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
                h('div', { className: 'rn-breadcrumb' }, '关系手记 / ' + route.group.label),
                h('strong', { className: 'rn-identity-name' }, contact ? contact.target : '关系手记'),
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
              s.contacts.length > 1
                ? select(
                    '切换联系人',
                    s.selectedId,
                    [['', '请选择联系人'], ...s.contacts.map(c => [c.id, c.target + (c.isSample ? '（示例）' : '')])],
                    chooseContact,
                    {}
                  )
                : null,
              h(SettingsMenu, {})
            )
          ),
          h(TabStrip, {
            label: '主导航',
            items: groupItems,
            selected: route.group.id,
            onSelect: (key, fromKeyboard) => {
              const group = E.NAVIGATION.find(item => item.id === key),
                first = group?.items.find(item => !item.hidden);
              if (first) {
                focusMode.current = fromKeyboard ? 'group' : 'none';
                nav(first.id, first.tabs[0][0]);
              }
            },
            className: 'rn-group-tabs'
          }),
          h('div', { className: 'rn-page-head' }, h('h1', null, n.label)),
          contextItems.length > 1 &&
            h(TabStrip, {
              label: route.group.label + '页面',
              items: contextItems,
              selected: selectedContextKey,
              onSelect: (key, fromKeyboard) => {
                const [feature, tab] = key.split('__');
                focusMode.current = fromKeyboard ? 'context' : 'none';
                nav(feature, tab);
              },
              className: 'rn-context-tabs'
            }),
          h(
            'div',
            {
              id: 'rn-panel',
              ref: panelRef,
              tabIndex: -1,
              style: { width: '100%', minWidth: 0, maxWidth: 'none' },
              role: 'tabpanel',
              'aria-label': n.label
            },
            !s.contacts.length && route.item.id === 'profile' && route.tab === 'basic' && h(StartGuide, {}),
            sourceEnabled &&
              contact &&
              h(
                'div',
                {
                  className: 'rn-actions rn-source-filter',
                  role: 'group',
                  'aria-label': '记录来源',
                  style: { marginBottom: 16 }
                },
                ...['all', 'wechat', 'qq'].map(key =>
                  button(
                    key === 'all'
                      ? `全部 ${contact.messages.length} 条`
                      : key === 'qq'
                        ? `QQ ${sourceCounts.qq} 条`
                        : `微信 ${sourceCounts.wechat} 条`,
                    () => set({ recordSource: key }),
                    {
                      key,
                      'aria-pressed': sourceChoice === key,
                      disabled: key !== 'all' && sourceChoice !== key && !sourceCounts[key],
                      title: key !== 'all' && !sourceCounts[key] ? '该来源暂无记录' : undefined
                    }
                  )
                )
              ),
            !(!s.contacts.length && route.item.id === 'profile' && route.tab === 'basic') && content
          ),
          h(AutoAnalysisStatusView, {
            contacts: s.contacts,
            timeline: {
              contactId: s.timelineAnalysisContact,
              progress: s.timelineAnalysisProgress,
              done: s.timelineAnalysisDone,
              total: s.timelineAnalysisTotal
            },
            onPause: id => autoAnalysisScheduler?.pause(id),
            onResume: id => autoAnalysisScheduler?.resume(id)
          }),
          s.evidenceContext &&
            h(EvidenceContextView, {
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
      }
      // 宿主适配：有 subdsh 容器（DSH 桌面版）时注册为子页面，保持原注册 id；
      // 公开版 DSH Web 没有 subdsh，若把它列为必需注入，整个 DSH 会卡在“Failed to load plugins”。
      // 因此 subdsh 改为嵌套注入（缺失时只让该子纤程等待，不阻塞宿主启动），并在缺失时退回到原生侧栏面板。
      const entry = {
        id: 'relationship-notes',
        label: t('nav'),
        order: 20,
        description: '联系人档案、行为记录与个性化回复',
        render: Page
      };
      mountWorkspace(ctx, { entry, Page, label: () => t('nav'), namespace: id });
    }
  };
}
