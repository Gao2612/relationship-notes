// 手动补充的聊天：补录新消息、记录一次实际往来、撤销上次补录。写入后重新总结当天。
import { withoutSummariesOf } from '../chat/channels.js';
import { formatChatDayKey } from '../ui/format.js';

const chinaNow = () => new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai', hour12: false });

/** 多行且每行都是“我：… / 对方：…”时按行拆分，否则整段算作一条。 */
export function parseManualText(text, contact, defaultSender) {
  const speakers = new Map([
    ['我', contact.self],
    [contact.self, contact.self],
    ['对方', contact.target],
    [contact.target, contact.target]
  ]);
  const rows = text
    .split(/\r?\n/)
    .filter(line => line.trim())
    .map(line => {
      const match = /^([^：:]{1,30})[：:]\s*(.+)$/.exec(line),
        sender = match && speakers.get(match[1]);
      return sender ? { sender, text: match[2] } : null;
    });
  return rows.length > 1 && rows.every(Boolean) ? rows : [{ sender: defaultSender, text: text.trim() }];
}

export function createManualMessages(app) {
  const { E, store, set } = app;

  /** 加入消息后的联系人：重排、更新条数，并让当天的旧总结失效。 */
  const withMessages = (contact, rows, timestamp) => {
    const added = rows.map(row => ({ ...row, timestamp, source: 'manual' })),
      messages = E.sortChatMessages([...contact.messages, ...added]);
    return {
      ...contact,
      messages,
      pairCount: messages.filter(m => m.sender === contact.self || m.sender === contact.target).length,
      timelineAnalysis: withoutSummariesOf(contact.timelineAnalysis, added),
      timelineAnalysisUpdatedAt: null
    };
  };
  const summarizeDay = (contact, timestamp) =>
    void app.timeline.analyze(contact.id, { onlyDate: formatChatDayKey(timestamp) });

  /** 补录预览过的消息；time 为 datetime-local 的值，留空用当前时间。 */
  const add = (rows, time) => {
    const contact = app.contacts.selected();
    if (!contact) return;
    const timestamp = time ? time.replace('T', ' ') : chinaNow();
    app.contacts.update(contact.id, c => ({ ...withMessages(c, rows, timestamp), profileSummaryUpdatedAt: null }), {
      undoMessageContact: contact,
      status: '新消息已加入时间线。'
    });
    summarizeDay(contact, timestamp);
  };

  const undo = () => {
    const before = store.getSnapshot().undoMessageContact;
    if (!before) return;
    app.timeline.cancel();
    app.contacts.update(before.id, () => before, { undoMessageContact: null, status: '已撤销。' });
  };

  /** 记录“我实际发送的 + 对方回复”，并按新回复重新给出本地草稿。返回是否已保存。 */
  const recordExchange = () => {
    const s = store.getSnapshot(),
      contact = app.contacts.selected(s),
      sent = (s.exchangeSent || s.draft || '').trim(),
      received = (s.exchangeReply || '').trim();
    if (!contact || !sent || !received) {
      set({ status: '请填写实际发送内容和对方回复后再记录。' });
      return false;
    }
    const timestamp = chinaNow(),
      updated = withMessages(
        contact,
        [
          { sender: contact.self, text: sent },
          { sender: contact.target, text: received }
        ],
        timestamp
      );
    updated.facts = E.extractFacts(updated.messages.filter(message => message.sender === contact.target));
    const next = E.generateLocalDraft({ ...updated, scenario: s.scenario, tone: s.tone, intent: s.intent });
    app.contacts.update(contact.id, () => updated, {
      draft: next.draft,
      draftReason: next.reason,
      draftSource: '本地规则（根据新回复）',
      draftEvidence: next.evidence,
      exchangeSent: '',
      exchangeReply: '',
      status: `已把本轮实际往来加入 ${timestamp.slice(0, 10)} 的时间线；日历和每日统计已更新。`
    });
    summarizeDay(contact, timestamp);
    return true;
  };

  return { add, undo, recordExchange };
}
