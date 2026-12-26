// 模型调用的公共部分：默认模型、流式文本收集、JSON 结果解析。
import { HttpError, registerRoute } from './http.js';

const FAILED = ['error', 'aborted'];
const TRUNCATED = ['length', 'max-tokens', 'max_tokens'];

export const textMessage = (role, text) => ({ role, content: [{ type: 'text', text }] });

/** 注册需要模型的路由；routes 的每一项是 (scoped, options) => handler。 */
export function applyModelRoutes(ctx, routes, services = []) {
  ctx.inject(['connection', 'llm', 'agentDefaultModel', ...services], scoped => {
    const options = { defaultSelection: () => scoped.agentDefaultModel.currentSelection() };
    for (const [path, create] of Object.entries(routes)) registerRoute(scoped, path, create(scoped, options));
  });
}

/** DSH 当前默认模型；未设置或读取失败时返回 null。 */
export function defaultModel(defaultSelection) {
  let preferred;
  try {
    preferred = defaultSelection?.();
  } catch {}
  const usable = value => typeof value === 'string' && value;
  return usable(preferred?.provider) && usable(preferred?.model)
    ? { provider: preferred.provider, model: preferred.model }
    : null;
}
export function requireDefaultModel(defaultSelection, message = '没有可用的 DSH 默认模型。') {
  const selected = defaultModel(defaultSelection);
  if (!selected) throw new HttpError(message, 503);
  return selected;
}

/** 按块收集正文：最终文本块覆盖同序号的增量；推理内容不进入结果。 */
export function createTextCollector(limit, tooLong = '模型输出过长。') {
  const blocks = new Map();
  let output = '';
  return chunk => {
    const index = chunk.index ?? 0;
    let text;
    if (chunk.type === 'text-delta') text = chunk.text ?? '';
    else if (chunk.type === 'block-end' && chunk.block?.type === 'text') text = chunk.block.text;
    else return output;
    if (typeof text !== 'string') throw new HttpError('模型输出无效。', 502);
    blocks.set(index, chunk.type === 'text-delta' ? (blocks.get(index) || '') + text : text);
    output = [...blocks]
      .sort(([a], [b]) => a - b)
      .map(([, value]) => value)
      .join('');
    if (output.length > limit) throw new HttpError(tooLong, 502);
    return output;
  };
}

/**
 * 调用模型并收集完整正文。
 * @param {object} options
 * @param {{provider:string,model:string}} options.selected
 * @param {{maxTokens:number,temperature:number}} options.settings
 * @param {object} options.request 传给 stream 的消息（以及可选的 system）
 * @param {number} options.limit 正文字符上限
 * @param {string} [options.tooLong] 超出上限时的提示
 * @param {string|((reason:string)=>string)} options.failed 模型报告失败时的提示
 * @param {boolean} [options.rejectTruncated] 输出被截断时也视为失败（结果是严格 JSON 时使用）
 * @param {Function} [options.tune] 交给宿主调整调用参数的回调
 */
export async function streamText(
  llm,
  { selected, settings, request, signal, limit, tooLong, failed, rejectTruncated = false, tune }
) {
  const config = { provider: selected.provider, model: selected.model, ...settings };
  const prepared = await (tune ? llm.prepareCall(config, signal, tune) : llm.prepareCall(config, signal));
  const collect = createTextCollector(limit, tooLong),
    rejected = rejectTruncated ? [...FAILED, ...TRUNCATED] : FAILED;
  let output = '',
    finished = false;
  for await (const chunk of prepared.stream({ ...prepared.config, ...request, signal })) {
    signal.throwIfAborted();
    output = collect(chunk);
    if (chunk.type !== 'finish') continue;
    const reason = typeof chunk.reason === 'string' ? chunk.reason : chunk.reason?.kind;
    if (rejected.includes(reason)) throw new HttpError(typeof failed === 'function' ? failed(reason) : failed, 502);
    finished = true;
  }
  return { output: output.trim(), finished };
}

/** 解析模型返回的 JSON，允许外层有 Markdown 代码围栏；salvage 时再尝试截取对象并去掉多余逗号。 */
export function parseModelJson(text, message, { salvage = false } = {}) {
  const raw = String(text || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(raw);
  } catch {}
  if (salvage) {
    const plain = raw.replace(/```(?:json)?/gi, ''),
      start = plain.indexOf('{'),
      end = plain.lastIndexOf('}');
    try {
      return JSON.parse(
        (start >= 0 && end > start ? plain.slice(start, end + 1) : plain).replace(/,\s*([}\]])/g, '$1')
      );
    } catch {}
  }
  throw new HttpError(message, 502);
}
