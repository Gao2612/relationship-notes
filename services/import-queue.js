import { randomUUID } from 'node:crypto';
import { HttpError, isPlainObject, jsonHandler, readJson, registerRoute } from './shared/http.js';

// Host-only import bridge: chat content the user sends to DSH arrives through a
// native tool, is validated and queued verbatim, then an authenticated
// connection route hands the raw material to the relationship workspace.
const LIMITS = {
  field: 100,
  timestamp: 200,
  text: 50000,
  messages: 500,
  queue: 20,
  request: 4000
};

function invalid() {
  throw new HttpError('导入内容不完整或格式不正确。');
}

// Strict records keep the native tool contract identical to the reply routes:
// unknown fields are rejected instead of silently forwarded.
function shape(value, allowed, required) {
  if (!isPlainObject(value)) invalid();
  const keys = Object.keys(value);
  if (keys.some(key => !allowed.includes(key)) || required.some(key => !(key in value))) invalid();
  return value;
}

function text(value, max, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) invalid();
  return value;
}

function identity(value) {
  const name = text(value, LIMITS.field, true).trim();
  return name;
}

function validate(input) {
  shape(input, ['self', 'target', 'messages'], ['self', 'target', 'messages']);
  const self = identity(input.self);
  const target = identity(input.target);
  if (self === target) throw new HttpError('请选择两个不同的发言人。');
  if (!Array.isArray(input.messages) || input.messages.length > LIMITS.messages) invalid();
  const messages = [];
  let size = 0;
  for (const message of input.messages) {
    shape(message, ['sender', 'text', 'timestamp'], ['sender', 'text']);
    const sender = identity(message.sender);
    if (sender !== self && sender !== target) throw new HttpError('聊天记录只能包含所选两人的发言。');
    text(message.text, LIMITS.text, true);
    if ('timestamp' in message) text(message.timestamp, LIMITS.timestamp);
    size += new TextEncoder().encode(message.text).byteLength;
    if (size > 2 * 1024 * 1024) throw new HttpError('聊天记录超过 2 MiB，请分段导入。');
    messages.push({ ...message, sender });
  }
  if (!messages.some(message => message.sender === self) || !messages.some(message => message.sender === target))
    throw new HttpError('记录中需要有双方的发言，请核对身份。');
  return { self, target, messages };
}

// FNV-1a: stable fingerprint of one conversation, cheap and dependency free.
function fingerprint(value) {
  const source = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function enqueue(state, value) {
  // Do not silently evict unconsumed chats when the browser is unavailable.
  // Keeping this queue volatile avoids a second host-side copy of private chat.
  if (state.queue.length >= LIMITS.queue)
    throw new HttpError('待导入队列已满，请打开关系手记完成现有导入后再重试。未导入的内容不会覆盖已有记录。', 409);
  const snapshot = JSON.parse(
    JSON.stringify({
      self: value.self,
      target: value.target,
      messages: value.messages
    })
  );
  // Content fingerprint keeps the version stable for the same material; the
  // per-instance sequence keeps repeated imports of that material unique.
  state.sequence += 1;
  const version = `${state.instanceId}-${fingerprint(snapshot)}-${state.sequence}`;
  state.queue.push({ ...snapshot, version });
  return snapshot.messages.length;
}

export function createImportTool(state) {
  return {
    name: 'relationship_notes_import',
    description:
      '当用户明确要求把其提供的聊天记录导入关系手记时，调用本工具导入。按原文拆分双方消息并确认双方身份；不能编造或修改内容，身份不明确时先向用户询问。工具只接收双方原文，不发送给联系人。队列只存宿主内存，DSH重启会清空未消费内容；请打开关系手记完成导入。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['self', 'target', 'messages'],
      properties: {
        self: { type: 'string', description: '用户自己的发言人名称，必须出现在 messages 的 sender 中。' },
        target: { type: 'string', description: '联系人的发言人名称，必须出现在 messages 的 sender 中。' },
        messages: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['sender', 'text'],
            properties: {
              sender: { type: 'string', description: '发言人名称，只能是 self 或 target。' },
              text: { type: 'string', description: '消息原文，保持用户提供的原样。' },
              timestamp: { type: 'string', description: '可选的时间标记。' }
            }
          }
        }
      }
    },
    output: {
      schema: {
        type: 'object',
        properties: { count: { type: 'number' } },
        required: ['count'],
        additionalProperties: false
      },
      render: (_input, output) => [
        {
          type: 'text',
          text: `已将 ${output.count} 条聊天记录发送到关系手记的临时导入队列。请打开关系手记完成本机保存；DSH 重启会清空尚未导入的内容。`
        }
      ]
    },
    async execute(input) {
      return { count: enqueue(state, validate(input)) };
    }
  };
}

const BODY = { limit: LIMITS.request, tooLongStatus: 413 };

export function createReadHandler(state) {
  return jsonHandler({ fallback: '暂时无法读取待导入队列，请稍后重试。', fallbackStatus: 500 }, async request => {
    const body = await readJson(request, { ...BODY, allowEmpty: true, invalid: '读取接口只接受空 JSON 对象。' });
    if (!isPlainObject(body) || Object.keys(body).length) throw new HttpError('读取接口不接受参数。');
    return { values: state.queue.map(entry => ({ ...entry })) };
  });
}

export function createAckHandler(state) {
  return jsonHandler({ fallback: '暂时无法确认导入记录，请稍后重试。', fallbackStatus: 500 }, async request => {
    const { versions } = shape(
      await readJson(request, { ...BODY, invalid: '确认接口需要版本号列表。' }),
      ['versions'],
      ['versions']
    );
    if (
      !Array.isArray(versions) ||
      versions.length < 1 ||
      versions.length > LIMITS.queue ||
      versions.some(version => typeof version !== 'string' || !version || version.length > 200) ||
      new Set(versions).size !== versions.length
    )
      invalid();
    const acknowledged = new Set(versions);
    state.queue = state.queue.filter(entry => !acknowledged.has(entry.version));
    return { remaining: state.queue.length };
  });
}

export function createImportState() {
  return { queue: [], sequence: 0, instanceId: randomUUID() };
}

export function apply(ctx) {
  return ctx.inject(['connection', 'tools'], scoped => {
    const state = createImportState();
    registerRoute(scoped, 'import/read', createReadHandler(state));
    registerRoute(scoped, 'import/ack', createAckHandler(state));
    scoped.tools.register(createImportTool(state));
  });
}
