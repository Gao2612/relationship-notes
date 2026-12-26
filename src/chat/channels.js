import { shanghaiDateKey } from '../shared/dates.js';

/** 消息来源：文件名或来源中含 QQ 的记为 qq，其余为 wechat。全部按来源筛选、分渠道总结的地方都用它。 */
export const messageChannel = message =>
  /QQ/i.test((message?.file || '') + ' ' + (message?.source || '')) ? 'qq' : 'wechat';

/** 每天的 AI 总结按“日期#来源”保存。早期版本只用日期作键，读取与失效时都要兼容。 */
export const summaryKey = (date, channel) => date + '#' + channel;

/** 新增或改动了 messages 之后，去掉受影响的“日期 + 来源”总结；另一来源当天的总结仍然有效。 */
export function withoutSummariesOf(timelineAnalysis, messages) {
  const stale = new Set();
  for (const message of messages) {
    const date = shanghaiDateKey(message.timestamp);
    if (date) stale.add(date).add(summaryKey(date, messageChannel(message)));
  }
  return Object.fromEntries(Object.entries(timelineAnalysis || {}).filter(([key]) => !stale.has(key)));
}
