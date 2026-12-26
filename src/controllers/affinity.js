// 关系分析 v3：按周把聊天交给 DSH 模型做有引用的上下文评定，从最早的待分析周开始，前一周 AI 摘要作为背景。
// 每周结果都绑定消息指纹；聊天在分析期间变化时丢弃该周结果，避免把旧分析挂到新内容上。
import { hostPost } from './host-api.js';

/** 这些状态说明整个接口不可用，不必逐周重复请求。 */
const FATAL_STATUS = [405, 499, 503];
/** 连续两周失败多半是模型不可用（凭据、额度或网络）。 */
const MAX_CONSECUTIVE_FAILURES = 2;

export function createAffinityController(app) {
  const { E, store, set } = app;
  let controller = null;

  /** buildTurns 对全部消息重建回合（2 万条约 1 秒）；消息、身份与纠正不变时复用。 */
  const createTurnsCache = () => {
    let key = [],
      turns = null;
    return contact => {
      const next = [contact.messages, contact.self, contact.target, contact.interactionCorrections];
      if (!turns || next.some((value, index) => value !== key[index])) {
        key = next;
        turns = E.buildTurns(contact);
      }
      return turns;
    };
  };

  const previousSummary = (contact, week) =>
    Object.entries(contact.affinityV3?.weeks || {})
      .filter(([key, entry]) => key < week && entry?.result?.summary)
      .sort((a, b) => b[0].localeCompare(a[0]))[0]?.[1].result.summary;

  const run = async contactId => {
    if (store.getSnapshot().affinityBusy) return;
    const first = app.contacts.find(contactId);
    if (!first) return;
    controller?.abort();
    const own = new AbortController();
    controller = own;
    const pending = E.analyzeRelationship(first).pending,
      turnsFor = createTurnsCache(),
      failed = [];
    let done = 0,
      stored = 0,
      consecutive = 0,
      errorText = '';
    set({ affinityBusy: contactId, affinityProgress: '准备中…', affinityError: '' });
    try {
      for (const week of pending) {
        if (own.signal.aborted) break;
        const contact = app.contacts.find(contactId);
        if (!contact) break;
        const turns = turnsFor(contact),
          fingerprint = E.weekFingerprint(contact, week, turns),
          { provider, model } = store.getSnapshot(),
          request = {
            ...E.buildAffinityRequest(contact, week, { previousSummary: previousSummary(contact, week), turns }),
            ...(provider && model ? { provider, model } : {})
          };
        set({ affinityProgress: `正在分析 ${week} 这一周（${done + 1} / ${pending.length}）…` });
        const response = await hostPost('affinity-analysis', request, { signal: own.signal }),
          data = await response.json().catch(() => ({}));
        done++;
        if (!response.ok || !data.ok) {
          if (FATAL_STATUS.includes(response.status)) throw new Error(data.error || '模型分析暂不可用。');
          const reason = data.error || 'HTTP ' + response.status;
          failed.push(week + '：' + reason);
          if (++consecutive >= MAX_CONSECUTIVE_FAILURES) {
            failed.length = 0;
            throw new Error(
              `连续 2 周分析失败，已停止：${String(reason).replace(/[。.]+$/, '')}。请检查 DSH 的模型配置后重试，已完成的周会保留。`
            );
          }
          continue;
        }
        consecutive = 0;
        const latest = app.contacts.find(contactId);
        if (!latest) break;
        if (E.weekFingerprint(latest, week, turnsFor(latest)) !== fingerprint) continue;
        app.contacts.update(contactId, c =>
          E.storeAiWeek(c, week, {
            result: data.analysis,
            provider: data.provider,
            model: data.model,
            fingerprint,
            request
          })
        );
        stored++;
      }
      if (!own.signal.aborted) set({ status: stored ? `关系分析已更新 ${stored} 周。` : '没有新的周需要分析。' });
    } catch (error) {
      if (error?.name !== 'AbortError' && !own.signal.aborted) errorText = error.message || '模型分析暂不可用。';
    } finally {
      // 取消后可能已开始新的一次分析：旧的一次不得清掉它的进行中状态。
      if (controller === own || !controller) {
        controller = null;
        if (failed.length) errorText = `${failed.length} 周未完成（可再次点击重试）：${failed.slice(0, 3).join('；')}`;
        set({ affinityBusy: '', affinityProgress: '', ...(errorText ? { affinityError: errorText } : {}) });
      }
      await app.persistence.flush();
    }
  };

  const cancel = () => {
    controller?.abort();
    controller = null;
    set({ affinityBusy: '', affinityProgress: '', status: '已取消关系分析；已完成的周会保留。' });
  };

  return {
    run,
    cancel,
    dispose: () => {
      controller?.abort();
      controller = null;
    }
  };
}
