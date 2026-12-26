// 用户对自动识别的更正：按消息定位、按种类排除。规则层的每一处统计都要经过这里。
// Evidence keys survive message sorting and incremental import; no body is logged.
export function interactionEvidenceKey(message) {
  if (typeof message.messageId === 'string' && message.messageId) return 'interaction-id:' + message.messageId;
  return legacyInteractionEvidenceKey(message);
}
export function legacyInteractionEvidenceKey(message) {
  const text = JSON.stringify([message.sender, String(message.timestamp ?? ''), message.text]);
  let hash = 2166136261;
  for (const c of text) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return 'interaction-' + (hash >>> 0).toString(36);
}
export function interactionCorrectionIndex(corrections = [], messages = []) {
  const index = new Map();
  // 没有任何更正时（最常见）不必为每条消息计算旧版哈希键。
  if (!corrections?.length) return index;
  const legacy = new Map();
  for (const message of messages) {
    const key = legacyInteractionEvidenceKey(message),
      list = legacy.get(key);
    if (list) list.push(message);
    else legacy.set(key, [message]);
  }
  for (const correction of corrections) {
    const sources = correction.sources?.length ? correction.sources : [{ key: correction.key }];
    for (const source of sources) {
      const candidates = legacy.get(source.key);
      const key = candidates?.length === 1 ? interactionEvidenceKey(candidates[0]) : source.key;
      index.set(key + '|' + correction.kind, { ...correction, expectedText: source.text });
    }
  }
  return index;
}
export function isInteractionExcluded(message, kind, corrections = []) {
  const index = corrections instanceof Map ? corrections : interactionCorrectionIndex(corrections, [message]);
  if (!index.size) return false;
  const correction = index.get(interactionEvidenceKey(message) + '|' + kind);
  return (
    correction?.excluded === true && (correction.expectedText === undefined || correction.expectedText === message.text)
  );
}
