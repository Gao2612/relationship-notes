// 整段聊天的发言统计与逐条记录（记录列表页的数据来源）。只统计可观察的措辞。
import { acknowledgment, boundary, engagementSignals, question, sharing } from './interaction-signals.js';
import { pairMessages } from './pair-messages.js';

export const evidenceItem = (message, type, index) => ({
  id: `${type}-${index}`,
  type,
  label: {
    question: '直接提问',
    sharing: '第一人称分享',
    boundary: '明确边界',
    context: '回复依据',
    acknowledgment: '简短确认'
  }[type],
  quote: message.text,
  message
});

export function analyzeConversation(messages, self, target) {
  const list = pairMessages(messages, self, target),
    evidence = [];
  let selfCount = 0,
    targetCount = 0,
    selfTurns = 0,
    targetTurns = 0,
    prior = null;
  list.forEach((m, i) => {
    if (m.sender === self) selfCount++;
    else targetCount++;
    if (m.sender !== prior) {
      if (m.sender === self) selfTurns++;
      else targetTurns++;
      prior = m.sender;
    }
    for (const [type, detect] of [
      ['question', question],
      ['sharing', sharing],
      ['boundary', boundary],
      ['acknowledgment', acknowledgment]
    ])
      if (detect(m.text)) evidence.push(evidenceItem(m, type, i));
  });
  const turns = selfTurns + targetTurns,
    balanceScore = selfCount && targetCount ? Math.round(100 * (1 - Math.abs(selfTurns - targetTurns) / turns)) : null;
  // Keep legacy turn balance for compatibility; message balance captures unequal bursts.
  const messageBalanceScore =
    selfCount && targetCount ? Math.round(100 * (1 - Math.abs(selfCount - targetCount) / list.length)) : null;
  const questionCount = evidence.filter(e => e.type === 'question').length,
    sharingCount = evidence.filter(e => e.type === 'sharing').length,
    boundaryCount = evidence.filter(e => e.type === 'boundary').length,
    acknowledgmentCount = evidence.filter(e => e.type === 'acknowledgment').length;
  const engagement = engagementSignals(list, self);
  const scoringTurns = engagement.selfTurns + engagement.targetTurns;
  return {
    scoringTurns,
    total: list.length,
    selfCount,
    targetCount,
    turns,
    selfTurns,
    targetTurns,
    balanceScore,
    messageBalanceScore,
    questionCount,
    sharingCount,
    boundaryCount,
    acknowledgmentCount,
    evidence,
    summary: `所选记录共 ${list.length} 条、${scoringTurns} 个发言回合；识别到 ${questionCount} 条提问、${sharingCount} 条第一人称分享、${boundaryCount} 条明确边界、${acknowledgmentCount} 条简短确认。`
  };
}
