// 工作区界面用的日期/时间格式化与显示辅助（纯函数，从 workspace.js 拆出）。
export const channelOf = m => (/QQ/i.test(((m && m.file) || '') + ' ' + ((m && m.source) || '')) ? 'qq' : 'wechat');
// 会话按消息逐条格式化时间；Intl.DateTimeFormat 构造很贵，复用模块级实例。
const CHAT_DAY_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});
const CHAT_TIME_FORMAT = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  hourCycle: 'h23'
});
export function formatChatDayKey(value) {
  let date = null;
  if (typeof value === 'number' || (typeof value === 'string' && /^\d{10,13}$/.test(value))) {
    const n = Number(value);
    date = new Date(n < 1e12 ? n * 1000 : n);
  } else if (typeof value === 'string' && value.trim()) {
    const raw = value.trim(),
      local = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/.exec(raw);
    if (local) return `${local[1]}-${local[2].padStart(2, '0')}-${local[3].padStart(2, '0')}`;
    date = new Date(raw);
  } else if (value instanceof Date) date = value;
  if (date && Number.isFinite(date.getTime())) return CHAT_DAY_FORMAT.format(date);
  return '日期未知';
}
export function formatChatTimestamp(value) {
  let date = null;
  if (typeof value === 'number' || (typeof value === 'string' && /^\d{10,13}$/.test(value))) {
    const n = Number(value);
    date = new Date(n < 1e12 ? n * 1000 : n);
  } else if (typeof value === 'string' && value.trim()) {
    const raw = value.trim(),
      local = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(raw);
    if (local)
      return `${Number(local[2])}/${Number(local[3])}${local[4] !== undefined ? ` ${local[4].padStart(2, '0')}:${local[5]}` : ''}`;
    date = new Date(raw);
  }
  if (date && Number.isFinite(date.getTime())) return CHAT_TIME_FORMAT.format(date);
  return value
    ? String(value)
        .replace('T', ' ')
        .replace(/\.\d+Z?$/, '')
        .slice(0, 19)
    : '';
}
export function cleanTimelineDisplayText(value) {
  const rejected =
    /(?:本地规则识别到|形成好感线索分|原文不足以判断|证据不足|无法(?:从聊天记录|由聊天记录|据此)?(?:判断|证明|推断)|不能(?:从聊天记录|据此)?(?:判断|证明|推断)|不等于真实好感|不代表真实好感|真实好感|心理动机|真实原因|其他原因)/u;
  return String(value || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[，,；;。！？!?])/u)
    .filter(part => !rejected.test(part))
    .join('')
    .replace(/[，,；;]+([。！？!?])/g, '$1')
    .replace(/^[，,；;]+|[，,；;]+$/g, '')
    .trim();
}
// 「无记录（缺口）」与「有记录但低分」必须能区分：缺口只按有无聊天记录判断，不看分数高低。
export function scoreBucketState(bucket) {
  if (bucket && typeof bucket.averageAffinity === 'number') return bucket.averageAffinity < 40 ? 'low' : 'scored';
  return bucket && bucket.recorded ? 'no-score' : 'gap';
}
