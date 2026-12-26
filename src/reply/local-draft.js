// 本地草稿：不调用模型，只用有限的话题、场景和语气规则拼出可编辑的模板。
import { boundary, question, sharing } from '../analysis/interaction-signals.js';
import { evidenceItem } from '../analysis/conversation.js';
import { pairMessages, validPair } from '../analysis/pair-messages.js';
import { isProfileFactCurrent } from '../profile/profile-lifecycle.js';

const boundedLimit = value =>
  Number.isFinite(Number(value)) ? Math.min(500, Math.max(1, Math.floor(Number(value)))) : 160;
const clip = (text, n) => Array.from(text).slice(0, n).join('');
export function buildReplyContext({
  messages = [],
  self,
  target,
  facts = [],
  profileSummary,
  scenario = 'continue',
  tone = 'gentle',
  intent = '',
  limit = 160
} = {}) {
  if (!validPair(self, target)) throw new Error('请选择两个不同的发言人');
  const list = pairMessages(messages, self, target);
  return {
    self: clip(self, 100),
    target: clip(target, 100),
    messages: list.slice(-40).map(m => ({
      sender: m.sender,
      text: clip(m.text, 2000),
      timestamp: typeof m.timestamp === 'string' ? clip(m.timestamp, 100) : '',
      line: m.line,
      endLine: m.endLine,
      file: typeof m.file === 'string' ? clip(m.file, 200) : '',
      messageIndex: m.messageIndex
    })),
    facts: (Array.isArray(profileSummary)
      ? profileSummary.filter(
          f =>
            isProfileFactCurrent(f) &&
            (f.provenance !== 'model' || f.confirmed === true) &&
            f.field !== 'inference' &&
            f.kind !== 'inference'
        )
      : Array.isArray(facts)
        ? facts
        : []
    )
      .slice(0, 20)
      .map(f => clip(typeof f === 'string' ? f : typeof f?.value === 'string' ? f.value : '', 300))
      .filter(Boolean),
    scenario: ['continue', 'question', 'invite', 'boundary', 'reconnect', 'care', 'clarify', 'apologize'].includes(
      scenario
    )
      ? scenario
      : 'continue',
    tone: ['gentle', 'casual', 'concise', 'warm', 'direct'].includes(tone) ? tone : 'gentle',
    intent: clip(typeof intent === 'string' ? intent : '', 500),
    limit: boundedLimit(limit),
    boundary: list.some(m => m.sender === target && boundary(m.text))
  };
}
export function generateLocalDraft(input = {}) {
  const context = buildReplyContext(input),
    list = pairMessages(input.messages, input.self, input.target),
    incoming = list.filter(m => m.sender === input.target),
    last = incoming.at(-1),
    stop = incoming.find(m => boundary(m.text));
  let draft,
    reason,
    evidence = [];
  if (stop) {
    draft = '收到，我尊重你的意愿，不再打扰。';
    reason = '原文出现明确边界，优先确认并停止主动联系。';
    evidence = [evidenceItem(stop, 'boundary', list.indexOf(stop))];
  } else if (last) {
    evidence = [
      evidenceItem(
        last,
        question(last.text) ? 'question' : sharing(last.text) ? 'sharing' : 'context',
        list.indexOf(last)
      )
    ];
    const hobby = /(摄影|爬山|跑步|游泳|电影|音乐|画画|阅读|旅行|做饭|游戏|骑行)/.exec(last.text);
    const work = /(报告|项目|论文|考试|加班|工作|作业|方案|设计稿)/.exec(last.text);
    if (question(last.text)) {
      draft = hobby ? `你问到${hobby[0]}，我想先认真回答你的问题。` : '看到你的问题了，我想先认真想想再回答你。';
      reason = '对方最后一条包含问题；本地无法知道你的真实答案，发送前请补上自己的回答。';
    } else if (work) {
      draft = `你提到${work[0]}，先忙手头的事，方便时再聊。`;
      reason = '承接对方明确提及的任务，不假设进度或压力。';
    } else if (hobby) {
      draft = `你提到${hobby[0]}，最近有什么想分享的吗？`;
      reason = '承接对方最后一条中的兴趣词，不编造共同经历。';
    } else {
      draft = '看到你说的了，如果你愿意，我想再听你说说。';
      reason = '没有足够明确的主题，使用不施压的承接。';
    }
  } else {
    const topic = context.facts.find(f => /(摄影|爬山|跑步|游泳|电影|音乐|阅读)/.test(f));
    const word = topic && /(摄影|爬山|跑步|游泳|电影|音乐|阅读)/.exec(topic)?.[0];
    draft = word ? `想和你聊聊${word}，方便时再聊。` : '最近怎么样？方便的时候再聊。';
    reason = word ? '使用你提供的事实作为话题，未推断对方近况。' : '没有对方发言作为依据，使用中性的开场。';
  }
  if (!stop) {
    const topic =
      /(摄影|爬山|跑步|游泳|电影|音乐|画画|阅读|旅行|做饭|游戏|骑行|报告|项目|论文|考试|工作|作业|方案|设计稿)/.exec(
        context.intent
      )?.[0];
    const incomingTopic =
      /(摄影|爬山|跑步|游泳|电影|音乐|画画|阅读|旅行|做饭|游戏|骑行|报告|项目|论文|考试|工作|作业|方案|设计稿)/.exec(
        last?.text || ''
      )?.[0];
    const chosen = topic || incomingTopic;
    // User intent supplies a topic from a closed vocabulary, never assertions or instructions.
    if (topic && !question(last?.text || '')) {
      draft = `我想和你聊聊${topic}，你方便时再说。`;
      reason += ' 已采用你填写的意图中的话题词；其他自由文本未直接写入回复。';
    }
    if (context.scenario === 'question') {
      draft = chosen ? `关于${chosen}，你最近有什么想分享的吗？` : '最近有什么你想聊的话题吗？';
      reason += ' 当前场景为轻量提问，不预设对方答案。';
    }
    if (context.scenario === 'invite') {
      draft = chosen ? `如果你愿意，找个方便的时间聊聊${chosen}怎么样？` : '如果你愿意，找个方便的时间聊聊怎么样？';
      reason += ' 邀请保留对方选择，不假设已约定时间或地点。';
    }
    if (context.scenario === 'boundary') {
      draft = '我想先暂停聊天，之后有需要我会再联系你。';
      reason = '按你选择的场景表达己方边界，不推断对方态度。';
    }
    if (context.tone === 'direct' && context.scenario !== 'boundary')
      draft =
        question(last?.text || '') && context.scenario === 'continue'
          ? chosen
            ? `关于${chosen}的问题，我需要想清楚再回答。`
            : '这个问题，我需要想清楚再回答。'
          : chosen
            ? `我想聊聊${chosen}。你愿意吗？`
            : '我想继续聊聊。你愿意吗？';
    if (context.tone === 'concise')
      draft =
        context.scenario === 'boundary'
          ? '我想先暂停聊天。'
          : question(last?.text || '') && context.scenario === 'continue'
            ? chosen
              ? `关于${chosen}，我想想再回答。`
              : '我想想再回答。'
            : chosen
              ? `${chosen}，方便聊聊吗？`
              : '方便聊聊吗？';
    reason += ' 本地只支持有限话题、场景和语气规则，不会推断你的真实答案；发送前请核对。';
  }
  return { draft: clip(draft, context.limit), reason, evidence, mode: 'local', boundary: Boolean(stop) };
}
