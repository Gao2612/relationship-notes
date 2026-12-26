// 回复草稿：本地模板或模型生成。切换联系人、消息变化时由 contacts.watchSelection 取消。
import { hostPost } from './host-api.js';

const VARIANTS = [
  { label: '自然接话', tone: 'gentle' },
  { label: '简短回复', tone: 'concise' },
  { label: '直接清晰', tone: 'direct' }
];

export function createReplyController(app) {
  const { E, store, set } = app;
  let ticket = 0,
    controller = null;

  const cancel = () => {
    ticket++;
    controller?.abort();
    controller = null;
  };

  const replyPayload = (s, contact) =>
    E.buildReplyPayload(s, {
      ...contact,
      messages: s.replyContextMessages || contact.messages,
      facts: [...(contact.facts || [])]
    });

  const generateLocal = (s, contact) => {
    try {
      const versions = VARIANTS.map(({ label, tone }) => ({
        label,
        text: E.generateLocalDraft({ ...contact, scenario: s.scenario, tone, intent: s.intent }).draft
      }));
      set({
        draft: versions[0].text,
        draftVersions: versions,
        draftReason: '',
        draftSource: '本地草稿',
        previousDraft: s.draft,
        status: '草稿已生成。'
      });
    } catch (error) {
      set({ status: error.message });
    }
  };

  /** ai 为 false 时只用本地规则；refine 是对现有草稿的改写要求。 */
  const generate = async (ai, refine = '') => {
    const s = store.getSnapshot(),
      contact = app.contacts.selected(s);
    if (!contact) return;
    cancel();
    if (!ai) return generateLocal(s, contact);
    const current = ticket;
    if (!s.provider || !s.model) {
      await app.models.load();
      if (current !== ticket || app.contacts.selected()?.messages !== contact.messages) return;
      const ready = store.getSnapshot();
      if (ready.provider && ready.model) return generate(ai, refine);
      set({ status: 'DSH 尚未提供可用模型，请在设置中选择。' });
      return;
    }
    controller = new AbortController();
    const { signal } = controller;
    set({ replyBusy: true, status: '正在生成回复…' });
    try {
      const results = [];
      for (const variant of refine ? [{ label: refine, tone: s.tone }] : VARIANTS) {
        const state = {
          ...s,
          tone: variant.tone,
          intent: refine ? (s.intent + '；请改写以下草稿，要求' + refine + '：' + s.draft).slice(0, 500) : s.intent
        };
        const response = await hostPost('reply', replyPayload(state, contact), { signal }),
          data = await response.json();
        if (current !== ticket || store.getSnapshot().selectedId !== contact.id) return;
        if (!response.ok || data.ok === false || typeof data.draft !== 'string')
          throw new Error(data.error || '未收到有效草稿');
        results.push({ label: variant.label, text: data.draft });
        set({
          draft: results[0].text,
          draftVersions: [...results],
          draftSource: 'AI · ' + s.model,
          draftReason: '',
          draftEvidence: [],
          previousDraft: s.draft,
          status: '已生成 ' + results.length + ' 个候选…'
        });
      }
      set({ status: '回复草稿已生成。' });
    } catch (error) {
      if (current === ticket)
        set({ status: error.name === 'AbortError' ? '已取消生成。' : '生成失败：' + error.message });
    } finally {
      if (current === ticket) {
        set({ replyBusy: false });
        controller = null;
      }
    }
  };

  const stop = () => {
    cancel();
    set({ replyBusy: false, status: '已取消生成，保留现有草稿。' });
  };

  return { cancel, generate, stop };
}
