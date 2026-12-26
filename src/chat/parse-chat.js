// 通用聊天文本解析：TXT / JSON / QQ TXT → 消息数组。只做格式识别，不访问浏览器或宿主。
export class ImportError extends Error {
  constructor(code, details = {}) {
    super(code);
    this.code = code;
    this.details = details;
  }
}
export const MAX_BYTES = 2 * 1024 * 1024;
export const MAX_MESSAGES = 10000;
export const sampleChat =
  '[2026-10-21 09:00] 我: 你好，最近怎么样？\n[2026-10-21 09:01] 小禾: 我住在杭州。我是一名设计师。我喜欢摄影。我偏好清淡口味。我计划下周去爬山。\n[2026-10-21 09:02] 我: 我住在北京，我喜欢游泳。\n[2026-10-21 09:03] 小禾\n我不喜欢跑步。她住在上海。你喜欢摄影吗？\n[2026-10-21 09:04] 小禾: 今天的云很好看。';
export function parseChat(text, extension) {
  if (!text.trim()) throw new ImportError('parse0');
  if (text.includes('\u0000')) throw new ImportError('parse1');
  text = text.replace(/^\uFEFF/, '');
  const messages = [];
  const add = (sender, body, timestamp, line, endLine, source) => {
    if (typeof sender !== 'string' || !sender.trim() || sender.length > 100 || /[\r\n\u0000-\u001f]/.test(sender))
      throw new ImportError('parse2');
    if (typeof body !== 'string' || !body.trim()) throw new ImportError('parse3');
    if (timestamp !== undefined && typeof timestamp !== 'string') throw new ImportError('parse4');
    messages.push({ sender: sender.trim(), text: body, timestamp: timestamp || '', line, endLine, source });
    if (messages.length > MAX_MESSAGES) throw new ImportError('parse5');
  };
  if (extension === 'json') {
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new ImportError('parse6');
    }
    if (!data || Array.isArray(data) || Object.keys(data).length !== 1 || !Array.isArray(data.messages))
      throw new ImportError('parse7');
    // Locate each top-level message object without confusing braces inside quoted strings.
    const start = /"messages"\s*:\s*\[/.exec(text);
    let depth = 0,
      quoted = false,
      escaped = false,
      begin = 0;
    const ranges = [];
    for (let i = start.index + start[0].length; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (c === '\\') escaped = true;
        else if (c === '"') quoted = false;
        continue;
      }
      if (c === '"') {
        quoted = true;
        continue;
      }
      if (c === '{') {
        if (depth === 0) begin = i;
        depth++;
      } else if (c === '}') {
        depth--;
        if (depth === 0) ranges.push([begin, i]);
      } else if (c === ']' && depth === 0) {
        if (!/^\s*}\s*$/.test(text.slice(i + 1))) throw new ImportError('parse8');
        break;
      }
    }
    data.messages.forEach((m, i) => {
      if (
        !m ||
        Array.isArray(m) ||
        typeof m !== 'object' ||
        Object.keys(m).some(k => !['sender', 'text', 'timestamp'].includes(k))
      )
        throw new ImportError('parse9');
      const r = ranges[i] || [0, 0];
      add(
        m.sender,
        m.text,
        m.timestamp,
        text.slice(0, r[0]).split('\n').length,
        text.slice(0, r[1]).split('\n').length,
        'JSON messages[' + i + ']'
      );
    });
  } else if (extension === 'txt') {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    let current = null;
    const stamp = '(?:\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}(?:[ T]\\d{1,2}:\\d{2}(?::\\d{2})?)?|\\d{1,2}:\\d{2}(?::\\d{2})?)';
    const timed = new RegExp('^(?:\\[(' + stamp + ')\\]|(' + stamp + '))\\s+(.+)$');
    const finish = () => {
      if (current) {
        add(current.sender, current.body.join('\n'), current.timestamp, current.line, current.endLine, 'TXT');
        current = null;
      }
    };
    lines.forEach((line, i) => {
      let rest = line,
        timestamp = '';
      const tm = timed.exec(rest);
      if (tm) {
        timestamp = tm[1] || tm[2];
        rest = tm[3];
      }
      const head = /^([^:：\r\n]{1,100})[:：](.*)$/.exec(rest);
      if (head || (tm && rest.trim())) {
        finish();
        current = {
          sender: head ? head[1] : rest.trim(),
          body: head && head[2].trim() ? [head[2].replace(/^\s/, '')] : [],
          timestamp,
          line: i + 1,
          endLine: i + 1
        };
      } else if (current) {
        current.body.push(line);
        current.endLine = i + 1;
      } else if (line.trim()) throw new ImportError('line', { line: i + 1 });
    });
    finish();
  } else throw new ImportError('parse10');
  if (!messages.length) throw new ImportError('parse11');
  return messages;
}
export function parseQqText(text) {
  const lines = text
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .split('\n'),
    messages = [];
  let current = null;
  const finish = () => {
    if (!current) return;
    current.text = current.body.join('\n').trim();
    delete current.body;
    if (current.text) messages.push(current);
    current = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const match = /^(\d{4}[-/]\d{1,2}[-/]\d{1,2})\s+(\d{1,2}:\d{2}(?::\d{2})?)\s+(.+?)\s*$/.exec(lines[i]);
    if (match) {
      finish();
      const sender = match[3].replace(/\s*[（(](?:\d{5,}|[^()（）\s]+@[^()（）\s]+)[）)]$/, '').trim();
      if (!sender || sender.length > 100) throw new ImportError('parse2');
      current = {
        sender,
        timestamp: match[1].replaceAll('/', '-') + ' ' + match[2],
        body: [],
        line: i + 1,
        endLine: i + 1,
        source: 'QQ TXT'
      };
    } else if (current) {
      current.body.push(lines[i]);
      current.endLine = i + 1;
    }
  }
  finish();
  if (!messages.length) throw new ImportError('parse0');
  if (messages.length > MAX_MESSAGES) throw new ImportError('parse5');
  return messages;
}
export function decodeFile(bytes, name, size = bytes.byteLength) {
  if (/\.bak$/i.test(name)) throw new ImportError('qqBackup');
  if (!/\.(txt|json)$/i.test(name)) throw new ImportError('parse10');
  if (size > MAX_BYTES || bytes.byteLength > MAX_BYTES) throw new ImportError('size');
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ImportError('encoding');
  }
  if (
    /\.txt$/i.test(name) &&
    /^\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?\s+[^\r\n]+[（(](?:\d{5,}|[^()（）\s]+@[^()（）\s]+)[）)]\s*$/m.test(
      text
    )
  )
    return parseQqText(text);
  return parseChat(text, name.split('.').pop().toLowerCase());
}
