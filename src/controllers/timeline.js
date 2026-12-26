// AI 聊天分析：按来源（QQ / 微信）逐日生成总结。按批发送，失败的批次逐日重试，已完成的日期即时保存。
import { messageChannel, summaryKey } from '../chat/channels.js';
import { cleanTimelineDisplayText } from '../ui/format.js';
import { MEDIA_LABELS, mediaKind } from '../ui/media.js';
import { hostPost } from './host-api.js';

/** 总结结构的版本；低于它的旧总结视为未分析。 */
export const SUMMARY_VERSION = 4;
const MAX_BATCH_DAYS = 4,
  MAX_BATCH_CHARS = 24000,
  MAX_DAY_CHARS = 58000,
  MAX_MESSAGE_CHARS = 300;

/** 启动时已自动补过总结的“联系人#消息数”；插件重新挂载后不重复请求。 */
const sweptContacts = new Set();

const aborted = () => Object.assign(new Error('聊天或评分修正已变化，请重新分析。'), { name: 'AbortError' });
const jsonSize = (contact, days) => JSON.stringify({ self: contact.self, target: contact.target, days }).length;

function transcriptLine(message) {
  const body = String(message.text || '').trim();
  return {
    sender: message.sender,
    text: body
      ? body.slice(0, MAX_MESSAGE_CHARS) + (body.length > MAX_MESSAGE_CHARS ? '…' : '')
      : `【${MEDIA_LABELS[mediaKind(message)] || '媒体消息'}】`
  };
}

/** 发给宿主的单日数据；channel 与 key 只在本地用于对应结果。 */
const requestDay = (day, channel) => ({
  date: day.date,
  channel,
  key: summaryKey(day.date, channel),
  messageCount: day.messages.length,
  selfMessages: day.selfMessages,
  targetMessages: day.targetMessages,
  turns: day.turns,
  activityScore: day.activityScore,
  affinityScore: day.affinityScore,
  affinityChange: day.affinityChange,
  transcript: day.messages.map(transcriptLine)
});

/** 相邻日期合并成批：每批不超过天数与字数上限。单日就超限的无法发送，放进 oversized。 */
export function batchDays(contact, days) {
  const batches = [],
    oversized = [];
  let batch = [];
  for (const day of days) {
    if (jsonSize(contact, [day]) > MAX_DAY_CHARS) {
      oversized.push(day);
      continue;
    }
    const candidate = [...batch, day];
    if (batch.length && (candidate.length > MAX_BATCH_DAYS || jsonSize(contact, candidate) > MAX_BATCH_CHARS)) {
      batches.push(batch);
      batch = [];
    }
    batch.push(day);
  }
  if (batch.length) batches.push(batch);
  return { batches, oversized };
}

export function createTimelineController(app) {
  const { E, store, set } = app;
  let ticket = 0,
    controller = null;

  const IDLE = { timelineAnalysisContact: '', timelineAnalysisProgress: '' };

  const cancel = () => {
    if (!controller) return;
    controller.abort();
    controller = null;
    ticket++;
    set(IDLE);
  };

  /** 需要总结的日期。大联系人的每日分析交给 Worker（E.computeAsync），不在点击时卡住界面。 */
  const daysToAnalyze = async (contact, { force, onlyDate }) => {
    const channels = ['qq', 'wechat'],
      corrections = contact.interactionCorrections || [],
      known = contact.timelineAnalysis || {};
    const timelines = await Promise.all(
      channels.map(channel => {
        const args = [
          contact.messages.filter(message => messageChannel(message) === channel),
          contact.self,
          contact.target,
          corrections
        ];
        return E.computeAsync ? E.computeAsync('analyzeDailyTimeline', ...args) : E.analyzeDailyTimeline(...args);
      })
    );
    return channels.flatMap((channel, index) =>
      timelines[index].days
        .filter(day => !onlyDate || day.date === onlyDate)
        .filter(day => force || known[summaryKey(day.date, channel)]?.version !== SUMMARY_VERSION)
        .map(day => requestDay(day, channel))
    );
  };

  /** 请求一批并保存；返回保存数量与宿主没有给出结果的日期。 */
  const analyzeBatch = async (contact, batch, { signal, assertCurrent }) => {
    assertCurrent();
    const wire = batch.map(({ channel: _channel, key: _key, ...day }) => day),
      response = await hostPost(
        'timeline-analysis',
        { self: contact.self, target: contact.target, days: wire },
        { signal }
      ),
      data = await response.json();
    assertCurrent();
    if (!response.ok || data.ok === false || !Array.isArray(data.days))
      throw new Error(data.error || '未收到有效的日期分析');
    if (Array.isArray(data.missing) && data.missing.length)
      throw new Error(
        '模型没有返回这些日期的可解析结果：' +
          (data.missingDetails?.length
            ? data.missingDetails.map(item => item.date + '（' + (item.reason || '未知') + '）').join('；')
            : data.missing.join('、'))
      );
    const summaries = Object.fromEntries(
      data.days.map((day, index) => {
        const request =
          batch.find(item => item.date === day.date && item.channel === day.channel) || batch[index] || {};
        return [
          request.key || day.date,
          {
            summary: cleanTimelineDisplayText(day.summary),
            activityReason: cleanTimelineDisplayText(day.activityReason),
            affinityContext: cleanTimelineDisplayText(day.affinityContext),
            channel: request.channel || null,
            version: SUMMARY_VERSION
          }
        ];
      })
    );
    app.contacts.update(contact.id, current => ({
      ...current,
      timelineAnalysis: { ...(current.timelineAnalysis || {}), ...summaries },
      timelineAnalysisModel: data.model || 'DSH 默认模型',
      timelineAnalysisUpdatedAt: Date.now()
    }));
    return {
      saved: Object.keys(summaries).length,
      missing: batch.filter(day => !Object.hasOwn(summaries, day.key))
    };
  };

  /** force 重新生成已有总结；onlyDate 只处理某一天。 */
  const analyze = async (contactId, { force = false, onlyDate = '' } = {}) => {
    const contact = app.contacts.find(contactId);
    if (!contact) return;
    controller?.abort();
    const own = new AbortController(),
      current = ++ticket;
    controller = own;
    const days = await daysToAnalyze(contact, { force, onlyDate });
    if (current !== ticket) return;
    if (!days.length) {
      controller = null;
      set({ ...IDLE, status: '没有可分析的聊天日期。' });
      return;
    }

    const total = days.length,
      failed = [];
    let completed = 0;
    const progress = text =>
      set({ timelineAnalysisProgress: text, timelineAnalysisDone: completed, timelineAnalysisTotal: total });
    const assertCurrent = () => {
      const live = app.contacts.find(contactId);
      if (
        !own.signal.aborted &&
        current === ticket &&
        live &&
        ['messages', 'self', 'target', 'interactionCorrections'].every(key => live[key] === contact[key])
      )
        return;
      own.abort();
      throw aborted();
    };
    const run = { signal: own.signal, assertCurrent };
    const retryDay = async (day, label, emptyReason, failReason) => {
      assertCurrent();
      try {
        const { saved } = await analyzeBatch(contact, [day], run);
        completed += saved;
        if (!saved) failed.push(day.key + `（${emptyReason}）`);
      } catch (error) {
        if (error.name === 'AbortError') throw error;
        failed.push(label + `（${error.message || failReason}）`);
      }
    };

    set({
      timelineAnalysisContact: contactId,
      timelineAnalysisProgress: `准备分析 ${total} 个日期`,
      timelineAnalysisDone: 0,
      timelineAnalysisTotal: total,
      status: '正在使用 DSH 默认模型分析聊天时间线…'
    });
    try {
      const { batches, oversized } = batchDays(contact, days);
      for (const day of oversized) failed.push(day.key + '（聊天内容过长，无法放入单次分析请求）');
      for (const batch of batches) {
        assertCurrent();
        progress(`正在分析 ${completed} / ${total} 个日期`);
        let result = null;
        try {
          result = await analyzeBatch(contact, batch, run);
        } catch (error) {
          if (error.name === 'AbortError') throw error;
        }
        if (result) {
          completed += result.saved;
          for (const day of result.missing) await retryDay(day, day.key, '重试后仍无该日期结果', '重试失败');
        } else
          for (const day of batch) {
            progress(`正在逐日重试 ${completed} / ${total} 个日期`);
            await retryDay(day, day.date, '接口没有返回该日期的结果', '分析失败');
          }
        progress(`已分析 ${completed} / ${total} 个日期`);
      }
      if (current === ticket)
        set({
          ...IDLE,
          status: failed.length
            ? `已分析 ${completed} / ${total} 个日期，${failed.length} 个日期未能分析（${failed.slice(0, 2).join('；')}），可再次点击继续分析重试。`
            : `已完成 ${total} 个日期的 AI 分析。`
        });
    } catch (error) {
      if (current === ticket)
        set({
          ...IDLE,
          status:
            error.name === 'AbortError'
              ? '已停止 AI 日期分析。'
              : 'AI 日期分析中断：' + (error.message || '请求失败') + '；已完成的日期已保存，点击可继续。'
        });
    } finally {
      if (current === ticket) controller = null;
    }
  };

  /** 启动后为已有联系人补齐缺少的每日总结（等本机数据与模型就绪）。 */
  const start = () => {
    let stopped = false;
    const waitFor = async (ready, steps) => {
      for (let left = steps; !stopped; left--) {
        if (ready(store.getSnapshot())) return true;
        if (left <= 0) return false;
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      return false;
    };
    const sweep = async () => {
      if (!(await waitFor(s => s.persistenceReady || s.persistenceReadOnly, 60))) return;
      await waitFor(s => Boolean(s.provider && s.model), 40);
      const s = store.getSnapshot();
      if (!s.persistenceReady || s.persistenceReadOnly) return;
      for (const contact of s.contacts) {
        if (stopped) return;
        if (contact.isSample || !contact.messages?.length) continue;
        const key = contact.id + '#' + contact.messages.length;
        if (sweptContacts.has(key)) continue;
        sweptContacts.add(key);
        await analyze(contact.id);
      }
    };
    void sweep();
    return () => {
      stopped = true;
      ticket++;
      controller?.abort();
      controller = null;
    };
  };

  return { analyze, cancel, start };
}
