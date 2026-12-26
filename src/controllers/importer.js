// 聊天导入：读取文件 → 解析成待确认的消息 → 确认身份后并入联系人，并启动档案整理与每日总结。
import { formatChatDayKey } from '../ui/format.js';
import { draftsWithCurrent, emptyDraft } from './contacts.js';

const MB = 1024 * 1024,
  MAX_EXPORT_BYTES = 25 * MB,
  MAX_HISTORY = 20;
const IMPORT_ERRORS = {
  qqBackup: '已识别 QQ 加密备份；完整备份解析尚未接通，本次没有导入消息。',
  parse0: '没有找到可识别的聊天记录。',
  parse1: '文件中含有无法识别的二进制内容，请选择聊天导出文件。',
  parse2: '有消息的发送者为空或格式不正确。',
  parse3: '有消息的正文为空。',
  parse4: 'JSON 中的消息时间格式不正确。',
  parse5: '聊天记录超过 10000 条，请分段导出后导入。',
  parse6: 'JSON 文件内容不完整或格式不正确。',
  parse7: 'JSON 结构无法识别，需要包含 messages 数组。',
  parse8: 'JSON 结构无法识别，需要包含 messages 数组。',
  parse9: 'JSON 中有消息缺少发送者或正文，或含有无法识别的字段。',
  parse10: '无法识别此文件格式，请选择 JSON、HTML、PDF 或 TXT。',
  parse11: '没有找到可识别的聊天记录。',
  encoding: '文件不是有效的 UTF-8 编码。',
  size: '文件超过大小限制。'
};

const describeError = error => {
  if (error.code === 'line') return `第 ${error.details.line} 行无法识别发言人，请确认是聊天导出文件。`;
  return IMPORT_ERRORS[error.code] || '导入失败：' + (error.message || '请检查文件内容');
};

export function createImporter(app, { parsePdf }) {
  const { E, store, set, nav } = app;
  let epoch = 0;

  const readMessages = async file => {
    const extension = file.name.split('.').pop().toLowerCase();
    if (extension === 'bak') throw new E.ImportError('qqBackup');
    if (extension === 'pdf') return parsePdf(file);
    const isExport = extension === 'html' || extension === 'json',
      limit = isExport ? MAX_EXPORT_BYTES : E.MAX_BYTES;
    if (file.size > limit) throw new Error(`文件超过 ${Math.round(limit / MB)} MiB。`);
    const bytes = await file.arrayBuffer();
    if (!isExport) return E.decodeFile(bytes, file.name, file.size);
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new E.ImportError('encoding');
    }
    if (extension === 'html') return E.parseWechatHtml(text);
    return text.trimStart().startsWith('[') ? E.parseWechatJson(text) : E.decodeFile(bytes, file.name, file.size);
  };

  /** 只有两位发言人且能可靠识别“我”时才预选身份；其余情况由用户手动确认。 */
  const guessIdentity = messages => {
    const senders = [...new Set(messages.map(m => m.sender).filter(Boolean))];
    if (senders.length !== 2) return {};
    const known = new Set(
      store
        .getSnapshot()
        .contacts.filter(c => !c.isSample)
        .map(c => c.self)
    );
    const self =
      senders.find(v => /^(?:我|me|myself|自己|本人)$/i.test(String(v).trim())) || senders.find(v => known.has(v));
    return self ? { self, target: senders.find(v => v !== self) } : {};
  };

  const importFile = async (file, { isSample = false } = {}) => {
    if (!file) return;
    const current = ++epoch;
    set({ importBusy: true, importError: '', pending: null, self: '', target: '', importName: file.name });
    try {
      const messages = await readMessages(file);
      if (current !== epoch) return;
      set({
        pending: {
          messages: messages.map((m, i) => ({ ...m, file: file.name, messageIndex: i + 1 })),
          isSample,
          mediaCount: messages.reduce((count, message) => count + (message.attachments?.length || 0), 0)
        },
        importBusy: false,
        ...guessIdentity(messages)
      });
      nav('import', 'identity');
    } catch (error) {
      if (current === epoch)
        set({
          importBusy: false,
          importError: describeError(error)
        });
    }
  };

  const importText = text => {
    if (!text.trim()) return;
    const name = text.trimStart().startsWith('{') ? '粘贴聊天.json' : '粘贴聊天.txt';
    return importFile(new File([text], name, { type: 'text/plain' }));
  };

  const loadSample = () =>
    importFile(new File([E.sampleChat], '示例对话.txt', { type: 'text/plain' }), { isSample: true });

  const commit = () => {
    const s = store.getSnapshot();
    if (!E.identityReady(s.pending, s.self, s.target)) return;
    app.reply.cancel();
    const { messages, isSample } = s.pending,
      pair = messages.filter(m => m.sender === s.self || m.sender === s.target);
    const { contacts, contact, added } = E.mergeContactImport(s.contacts, {
      id: 'contact-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      self: s.self,
      target: s.target,
      selfAvatarFile: null,
      targetAvatarFile: null,
      messages,
      pairCount: pair.length,
      mediaAssets: [],
      facts: E.extractFacts(pair.filter(m => m.sender === s.target)),
      isSample
    });
    set({
      undoImportContacts: s.contacts,
      importHistory: [
        ...(s.importHistory || []),
        { name: s.importName || '聊天记录', at: Date.now(), added: added || 0 }
      ].slice(-MAX_HISTORY),
      lastImportResult: {
        added: added || 0,
        dates: [...new Set(messages.map(m => formatChatDayKey(m.timestamp)))].filter(d => d !== '日期未知').sort(),
        name: s.importName
      },
      contacts,
      selectedId: contact.id,
      drafts: draftsWithCurrent(s),
      pending: null,
      ...emptyDraft()
    });
    nav('import', 'result');
    void app.profile.analyze(contact);
    void app.timeline.analyze(contact.id);
  };

  return { importFile, importText, loadSample, commit, invalidate: () => void epoch++ };
}
