// 联系人档案整理：先从对方原话提取资料，再归纳成档案。切换联系人或消息变化时作废。
import { hostPost } from './host-api.js';

const MAX_BATCH_MESSAGES = 450,
  MAX_BATCH_CHARS = 24000,
  MAX_MESSAGE_CHARS = 2000;
const MEDIA_PLACEHOLDER = /^【(?:QQ小程序|图片|视频|语音|表情|系统|媒体|转发)/;

/** 已自动整理过的“联系人#消息数”；插件重新挂载后不重复请求。 */
const refreshed = new Set();

const uniqueFacts = facts => [...new Map(facts.map(f => [f.field + '|' + f.value, f])).values()];

/** 对方的文本消息，按条数与字数上限分批；id 是消息在联系人记录中的下标。 */
export function batchMessages(contact) {
  const batches = [];
  let batch = [];
  contact.messages.forEach((message, id) => {
    if (message.sender !== contact.target || !message.text?.trim() || MEDIA_PLACEHOLDER.test(message.text)) return;
    const row = { id, text: message.text.slice(0, MAX_MESSAGE_CHARS) };
    if (
      batch.length &&
      (batch.length >= MAX_BATCH_MESSAGES || JSON.stringify([...batch, row]).length > MAX_BATCH_CHARS)
    ) {
      batches.push(batch);
      batch = [];
    }
    batch.push(row);
  });
  if (batch.length) batches.push(batch);
  return batches;
}

/** 有足够原文支撑、值得归纳的资料所在的消息下标。 */
function quotableMessageIds(contact) {
  const quotable = f =>
    (f.quote?.trim().length >= 5 || /^(?:我)?(?:很)?(?:喜欢|爱好|爱吃|偏好|讨厌|不喜欢).{1,10}$/.test(f.quote || '')) &&
    !/某食品|某东西/.test(f.value);
  const indexOf = f =>
    contact.messages.findIndex(
      m =>
        m.sender === contact.target &&
        m.text === f.message?.text &&
        String(m.timestamp) === String(f.message?.timestamp)
    );
  return [...new Set((contact.facts || []).filter(quotable).map(indexOf))].filter(id => id >= 0);
}

export function createProfileController(app) {
  const { E, store, set } = app;
  let ticket = 0,
    controller = null;

  const cancel = () => {
    ticket++;
    controller?.abort();
    controller = null;
  };

  /** 把模型返回的资料对应回原消息；对应不上的丢弃。 */
  const resolveFacts = (contact, facts) => {
    const requested = new Map(
        contact.messages.map((message, id) => [id, { ...message, stableId: E.profileMessageId(message) }])
      ),
      live = app.contacts.find(contact.id)?.messages || [];
    return facts.map(f => E.resolveProfileResponseFact(f, requested, live, contact.target)).filter(Boolean);
  };

  const request = async (contact, body, signal, fallback) => {
    const response = await hostPost('profile-analysis', { target: contact.target, ...body }, { signal }),
      data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || fallback);
    return data.facts || [];
  };

  const summarize = async (contact, signal, valid) => {
    set({ status: '正在归纳联系人档案…' });
    const messages = quotableMessageIds(contact).map(id => ({
      id,
      text: contact.messages[id].text.slice(0, MAX_MESSAGE_CHARS)
    }));
    // 没有可引用的原文不算失败：清除提示，而不是一直显示“新增聊天待整理”。
    if (!messages.length) {
      app.contacts.update(contact.id, c => ({ ...c, profileNeedsRefresh: false }), {
        status: '没有可归纳的新资料，已清除「待整理」提示。'
      });
      return;
    }
    const facts = await request(contact, { messages, mode: 'summary' }, signal, '档案归纳失败');
    if (!valid()) return;
    const summary = resolveFacts(contact, facts.filter(E.supportedProfileSummary));
    app.contacts.update(contact.id, c => ({ ...E.mergeProfileAnalysis(c, summary), profileNeedsRefresh: false }), {
      status: '联系人档案已更新。'
    });
  };

  const analyze = async contact => {
    if (store.getSnapshot().profileBusy) return;
    cancel();
    const current = ticket,
      own = new AbortController();
    controller = own;
    const valid = () =>
      current === ticket &&
      store.getSnapshot().selectedId === contact.id &&
      app.contacts.selected()?.messages === contact.messages;
    let failure = '资料整理失败：';
    set({ profileBusy: true, status: '正在整理 QQ 与微信联系人资料…' });
    try {
      const batches = batchMessages(contact);
      if (!batches.length) throw new Error('没有可整理的对方文本消息。');
      let facts = [...(contact.facts || [])];
      for (const [index, messages] of batches.entries()) {
        set({ status: `正在整理联系人资料 ${index + 1} / ${batches.length}…` });
        const found = await request(contact, { messages }, own.signal, '资料分析失败');
        if (!valid()) return;
        facts = uniqueFacts([...facts, ...resolveFacts(contact, found)]);
        app.contacts.update(contact.id, c => ({ ...c, facts }));
      }
      app.contacts.update(contact.id, c => ({ ...c, facts, profileAnalyzedAt: Date.now() }), {
        status: `已整理 ${facts.length} 条联系人资料。`
      });
      failure = '档案整理失败：';
      await summarize({ ...contact, facts }, own.signal, valid);
    } catch (error) {
      if (valid() && error.name !== 'AbortError') set({ status: failure + error.message });
    } finally {
      if (current === ticket) {
        controller = null;
        set({ profileBusy: false });
      }
    }
  };

  /** 新增聊天后自动整理一次；同一份聊天只自动尝试一次。 */
  const refreshOnce = contact => {
    const key = contact.id + '#' + (contact.messages?.length || 0);
    if (refreshed.has(key)) return;
    refreshed.add(key);
    void analyze(contact);
  };

  const markSettled = contact =>
    app.contacts.update(contact.id, c => ({ ...c, profileNeedsRefresh: false }), {
      status: '已标记为整理；需要时可随时手动更新档案。'
    });

  return { analyze, refreshOnce, markSettled, cancel };
}
