// 联系人的身份确认、消息排序与增量导入合并。
import { shanghaiTimestamp } from '../shared/dates.js';
import { ensureMessageIds, ensureContactMessageIds } from './message-identity.js';
import { withoutSummariesOf } from './channels.js';
import { extractFacts } from './facts.js';

export function identityReady(pending, self, target) {
  return (
    !!pending &&
    !!self &&
    !!target &&
    self !== target &&
    pending.messages.some(m => m.sender === self) &&
    pending.messages.some(m => m.sender === target)
  );
}
export function sortChatMessages(messages) {
  const time = message => shanghaiTimestamp(message.timestamp) ?? Infinity;
  return ensureMessageIds(messages)
    .map((message, index) => ({ message, index, time: time(message) }))
    .sort((a, b) => (a.time === b.time ? a.index - b.index : a.time - b.time))
    .map(row => row.message);
}
export function mergeContactImport(contacts, incoming) {
  const existing = contacts.find(
    item => !item.isSample && !incoming.isSample && item.self === incoming.self && item.target === incoming.target
  );
  if (!existing) {
    const contact = ensureContactMessageIds(incoming);
    return { contacts: [...contacts, contact], contact, added: contact.messages.length };
  }
  const key = m => JSON.stringify([m.file || m.source || '', m.sender, m.timestamp || '', m.text || '', m.id ?? null]);
  const counts = new Map();
  for (const m of existing.messages) counts.set(key(m), (counts.get(key(m)) || 0) + 1);
  const seen = new Map(),
    extra = incoming.messages.filter(m => {
      const k = key(m),
        n = (seen.get(k) || 0) + 1;
      seen.set(k, n);
      return n > (counts.get(k) || 0);
    });
  const messages = sortChatMessages([...ensureMessageIds(existing.messages), ...extra]);
  const contact = {
    ...existing,
    messages,
    pairCount: messages.filter(m => m.sender === existing.self || m.sender === existing.target).length,
    facts: extractFacts(messages.filter(m => m.sender === existing.target)),
    mediaAssets: [...(existing.mediaAssets || []), ...(incoming.mediaAssets || [])],
    selfAvatarFile: existing.selfAvatarFile || incoming.selfAvatarFile,
    targetAvatarFile: existing.targetAvatarFile || incoming.targetAvatarFile
  };
  if (extra.length) {
    if (existing.timelineAnalysis) contact.timelineAnalysis = withoutSummariesOf(existing.timelineAnalysis, extra);
    delete contact.timelineAnalysisUpdatedAt;
    contact.profileNeedsRefresh = true;
  }

  return { contacts: contacts.map(item => (item.id === existing.id ? contact : item)), contact, added: extra.length };
}
