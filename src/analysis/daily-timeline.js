import { shanghaiDateKey } from '../shared/dates.js';
import { messageChannel } from '../chat/channels.js';
import { pairMessages } from './pair-messages.js';
// Observable local heuristics only. No relationship, attraction or response-time inference.
import { isInteractionExcluded, interactionCorrectionIndex } from './interaction-corrections.js';
import {
  question,
  sharing,
  acknowledgment,
  positive,
  negative,
  engagementSignals,
  engagementDays
} from './interaction-signals.js';
import { buildTurns, buildDailySignals, scorePeriod, DIMENSIONS } from './affinity/index.js';
const topics = [
  ['工作', /(工作|上班|加班|项目|报告|论文|考试|作业|方案|设计稿)/],
  ['日常', /(今天|最近|吃饭|睡觉|下班|天气|回家)/],
  ['周末计划', /(周末|休息日|下周|明天|约吗|有空|见面|一起去)/],
  ['兴趣活动', /(摄影|爬山|跑步|游泳|电影|音乐|画画|阅读|旅行|做饭|游戏|骑行|看展)/]
];
// 每日时间线被时间线页、AI 分析天数、关系阶段等多处用同一份消息调用；按消息数组记住最近一次结果。
// 返回值是共享的，调用方只读（与 Worker 分流缓存的约定相同）。
const dailyTimelineCache = new WeakMap();
/** Daily activity and explicitly worded target-side affinity cues. Counts are evidence, not mind-reading. */
export function analyzeDailyTimeline(messages, self, target, corrections = []) {
  if (!Array.isArray(messages)) return computeDailyTimeline(messages, self, target, corrections);
  const list = Array.isArray(corrections) && corrections.length ? corrections : null,
    hit = dailyTimelineCache.get(messages);
  if (hit && hit.self === self && hit.target === target && hit.corrections === list) return hit.value;
  const value = computeDailyTimeline(messages, self, target, corrections);
  dailyTimelineCache.set(messages, { self, target, corrections: list, value });
  return value;
}
function computeDailyTimeline(messages, self, target, corrections = []) {
  const list = pairMessages(messages, self, target),
    groups = new Map(),
    rawCorrections = Array.isArray(corrections) ? corrections : [];
  corrections = interactionCorrectionIndex(rawCorrections, list);
  for (const message of list) {
    const date = shanghaiDateKey(message.timestamp);
    if (!date) continue;
    let day = groups.get(date);
    if (!day) {
      day = {
        date,
        messages: [],
        selfMessages: 0,
        targetMessages: 0,
        turns: 0,
        selfTurns: 0,
        targetTurns: 0,
        questions: 0,
        shares: 0,
        acknowledgments: 0,
        targetQuestions: 0,
        targetShares: 0,
        positiveCues: 0,
        negativeCues: 0,
        affinityEvidence: []
      };
      groups.set(date, day);
    }
    day.messages.push(message);
    if (message.sender === self) day.selfMessages++;
    else day.targetMessages++;
    if (day.lastSender !== message.sender) {
      day.turns++;
      if (message.sender === self) day.selfTurns++;
      else day.targetTurns++;
      day.lastSender = message.sender;
    }
    if (
      question(message.text) &&
      (message.sender !== target || !isInteractionExcluded(message, 'question', corrections))
    )
      day.questions++;
    if (sharing(message.text) && (message.sender !== target || !isInteractionExcluded(message, 'sharing', corrections)))
      day.shares++;
    if (acknowledgment(message.text)) day.acknowledgments++;
    if (message.sender === target) {
      const asks = question(message.text) && !isInteractionExcluded(message, 'question', corrections),
        shares = sharing(message.text) && !isInteractionExcluded(message, 'sharing', corrections),
        pos = positive(message.text) && !isInteractionExcluded(message, 'positive', corrections),
        neg = negative(message.text) && !isInteractionExcluded(message, 'boundary', corrections);
      if (asks) day.targetQuestions++;
      if (shares) day.targetShares++;
      if (pos) day.positiveCues++;
      if (neg) day.negativeCues++;
      if (day.affinityEvidence.length < 6) {
        if (pos || neg)
          day.affinityEvidence.push({ kind: pos ? 'positive' : 'negative', quote: message.text, message });
        else if (asks) day.affinityEvidence.push({ kind: 'question', quote: message.text, message });
        else if (shares) day.affinityEvidence.push({ kind: 'sharing', quote: message.text, message });
      }
    }
  }
  const days = [...groups.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (!days.length) return { days: [], averageMessages: 0 };
  const engagements = engagementDays(
    engagementSignals(list, self, (message, kind) => isInteractionExcluded(message, kind, corrections))
  );
  for (const day of days) {
    const engagement = engagements.get(day.date);
    day.selfTurns = engagement.selfTurns;
    day.targetTurns = engagement.targetTurns;
    day.turns = day.selfTurns + day.targetTurns;
  }
  const v3Contact = { messages: list, self, target, interactionCorrections: rawCorrections },
    v3Days = new Map(buildDailySignals(v3Contact, buildTurns(v3Contact)).map(period => [period.key, period]));
  const averageMessages = days.reduce((sum, day) => sum + day.messages.length, 0) / days.length,
    maxMessages = Math.max(...days.map(day => day.messages.length)),
    maxTurns = Math.max(...days.map(day => day.turns));
  let previousAffinity = null;
  for (const day of days) {
    day.activityScore = Math.round((70 * day.messages.length) / maxMessages + (30 * day.turns) / maxTurns);
    day.activityDelta = Math.round(day.messages.length - averageMessages);
    const engagement = engagements.get(day.date);
    Object.assign(day, {
      positivePoints: engagement.positivePoints,
      emotionalSharingTurns: engagement.emotionalSharingTurns,
      positiveTurns: engagement.positiveTurns,
      questionTurns: engagement.questionTurns,
      sharingTurns: engagement.sharingTurns,
      boundaryTurns: engagement.boundaryTurns,
      responsiveTurns: engagement.responsiveTurns,
      scenes: engagement.scenes,
      answeredTurns: engagement.answeredTurns,
      continuedTurns: engagement.continuedTurns,
      selfTurns: engagement.selfTurns,
      strongConflict: engagement.strongConflict,
      selfStarts: engagement.selfStarts,
      targetStarts: engagement.targetStarts,
      medianReplyMinutes: engagement.medianMinutes,
      slowReplies: engagement.slowReplies,
      perfunctoryReplies: engagement.perfunctoryReplies,
      lowContentReplies: engagement.lowContentReplies,
      targetTurns: engagement.targetTurns,
      conflictReplies: engagement.conflictReplies,
      appeasementReplies: engagement.appeasementReplies,
      replySamples: engagement.replySamples,
      initiator:
        engagement.selfStarts === engagement.targetStarts
          ? 'balanced'
          : engagement.targetStarts > engagement.selfStarts
            ? 'target'
            : 'self'
    });
    const signalCount =
      day.positiveCues +
      day.negativeCues +
      day.targetQuestions +
      day.targetShares +
      day.perfunctoryReplies +
      day.slowReplies +
      day.targetStarts +
      day.selfStarts;
    // 关系分析 v3（规则层）：与周、月、年使用同一套维度、收缩与摩擦/边界规则；对方当天没有回合时不评分（null）。
    const signalsOfDay = v3Days.get(day.date) || null,
      v3 = signalsOfDay ? scorePeriod(signalsOfDay) : null;
    day.v3Signals = signalsOfDay;
    day.v3 = v3;
    day.affinityScore = v3?.index ?? null;
    day.affinityLow = v3?.low ?? null;
    day.affinityHigh = v3?.high ?? null;
    day.affinityReliability = v3?.reliability || 'none';
    day.affinityDims = v3
      ? Object.fromEntries(
          DIMENSIONS.map(d => [
            d.key,
            { estimate: v3.dims[d.key].estimate, rule: v3.dims[d.key].rule, n: v3.dims[d.key].n }
          ])
        )
      : null;
    day.affinityFriction = v3 ? v3.friction.estimate : null;
    day.affinityBoundary = Boolean(v3?.boundary.rule);
    day.affinitySignalCount = signalCount;
    day.affinityChange =
      day.affinityScore === null || previousAffinity === null ? null : day.affinityScore - previousAffinity;
    if (day.affinityScore !== null) previousAffinity = day.affinityScore;
    const topicHits = topics
        .filter(([, rule]) => day.messages.some(message => rule.test(message.text)))
        .map(([label]) => label)
        .slice(0, 2),
      volume =
        day.activityDelta > 0
          ? `高于活跃日均 ${day.activityDelta} 条`
          : day.activityDelta < 0
            ? `低于活跃日均 ${Math.abs(day.activityDelta)} 条`
            : '接近日均消息量';
    const signals = [];
    if (day.questions) signals.push(`${day.questions} 条提问`);
    if (day.shares) signals.push(`${day.shares} 条第一人称分享`);
    if (day.acknowledgments) signals.push(`${day.acknowledgments} 条简短确认`);
    if (topicHits.length) signals.push(`话题涉及${topicHits.join('、')}`);
    day.reason = `共 ${day.messages.length} 条消息（你 ${day.selfMessages} / 对方 ${day.targetMessages}），${volume}${signals.length ? '；话题线索：' + signals.join('，') : ''}。`;
    day.affinityNote = dayNote(day);
  }
  return { days, averageMessages: Math.round(averageMessages * 10) / 10 };
}
const pct = value => Math.round(value * 100) / 100;
/** 当天 v3 指数的事实说明：维度估计、证据量、摩擦与边界，以及可观察计数。不推断心理。 */
function dayNote(day) {
  const v3 = day.v3;
  if (!v3) return '';
  if (!v3.scored)
    return `对方当天没有可评分回合，互动过程无从观察，不评分（不是 0 分）；我方 ${day.selfTurns} 个回合。`;
  const bids = day.v3Signals.bids,
    dims = DIMENSIONS.map(d => `${d.label} ${pct(v3.dims[d.key].estimate)}`).join('、');
  const facts = [
    `我方提问/分享 ${bids.toward + bids.away + bids.against + bids.unanswered} 次，对方接住 ${bids.toward} 次、未接住 ${bids.away} 次、带摩擦或拒绝 ${bids.against} 次`,
    `对方分享 ${day.v3Signals.target.disclosure} 回合（感受 ${day.v3Signals.target.emotional}）`,
    `主动开启 对方 ${day.targetStarts} 次 / 你 ${day.selfStarts} 次`
  ];
  if (day.perfunctoryReplies || day.lowContentReplies)
    facts.push(`敷衍或低信息量回合 ${day.perfunctoryReplies + day.lowContentReplies} 轮`);
  if (day.conflictReplies) facts.push(`摩擦 ${day.conflictReplies} 处`);
  if (day.appeasementReplies) facts.push(`解释或缓和 ${day.appeasementReplies} 条`);
  const reliability = { high: '可信度高', medium: '可信度中', low: '样本少，可信度低' }[v3.reliability];
  return `关系指数 ${v3.index}（80% 区间 ${v3.low}–${v3.high}，${reliability}，对方 ${day.targetTurns} 个回合）。维度：${dims}；摩擦 ${pct(v3.friction.estimate)}${v3.boundary.rule ? '；出现明确边界，当天指数封顶 30' : ''}。${facts.join('；')}。`;
}
/** 按 QQ / 微信分别统计有记录的日期数之和（AI 聊天分析按来源逐日生成总结）。 */
export function timelineDayCount(messages, self, target, corrections = []) {
  const list = Array.isArray(messages) ? messages : [];
  const qq = list.filter(m => messageChannel(m) === 'qq').length;
  // 只有一种来源时（最常见），该来源的日期就是整份聊天的日期，直接复用整份时间线。
  if (qq === 0 || qq === list.length) return analyzeDailyTimeline(list, self, target, corrections).days.length;
  return (
    analyzeDailyTimeline(
      list.filter(m => messageChannel(m) === 'qq'),
      self,
      target,
      corrections
    ).days.length +
    analyzeDailyTimeline(
      list.filter(m => messageChannel(m) !== 'qq'),
      self,
      target,
      corrections
    ).days.length
  );
}
