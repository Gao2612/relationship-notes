import { scoringMessage } from './interaction-context.js';

export const validPair = (self, target) =>
  typeof self === 'string' &&
  typeof target === 'string' &&
  self.trim() &&
  target.trim() &&
  self.trim() !== target.trim();
/** 双方之间可计分的文本消息；两个身份缺失或相同时为空。 */
export const pairMessages = (messages, self, target) =>
  validPair(self, target) && Array.isArray(messages)
    ? messages.filter(
        m => m && typeof m.text === 'string' && scoringMessage(m) && (m.sender === self || m.sender === target)
      )
    : [];
