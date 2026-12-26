// DSH 对话导入队列：主对话的工具把聊天放进宿主队列，这里取回、存入本机，确认写入后才向宿主确认收到。
import { hostPost } from './host-api.js';
import { draftsWithCurrent, emptyDraft } from './contacts.js';

const POLL_MS = 3000;

export function createImportQueue(app) {
  const { E, store, set, persistence } = app;

  const start = () => {
    const seen = new Set(),
      pendingAck = new Set();
    let stopped = false,
      busy = false,
      controller = null;

    const receive = values => {
      const imported = new Set(
        store
          .getSnapshot()
          .contacts.map(c => c.importVersion)
          .filter(Boolean)
      );
      // 上次已保存但没来得及确认的：不再重复导入，只补发确认。
      for (const { version } of values)
        if (imported.has(version)) {
          seen.add(version);
          pendingAck.add(version);
        }
      const contacts = E.consumeImports(values, seen, E.extractFacts);
      if (!contacts.length) return;
      for (const contact of contacts) pendingAck.add(contact.importVersion);
      app.reply.cancel();
      const s = store.getSnapshot();
      set({
        contacts: [...s.contacts, ...contacts],
        selectedId: contacts.at(-1).id,
        drafts: draftsWithCurrent(s),
        ...emptyDraft(),
        status: '已从 DSH 对话导入 ' + contacts.length + ' 份聊天记录。'
      });
    };

    const acknowledge = async signal => {
      await persistence.flush();
      if (stopped) return;
      const versions = [...pendingAck],
        response = await hostPost('import/ack', { versions }, { signal });
      if (response.ok) for (const version of versions) pendingAck.delete(version);
      else if (!stopped) {
        const result = await response.json().catch(() => null);
        set({ status: '聊天已导入，但宿主队列确认失败；将自动重试：' + (result?.error || '稍后重试。') });
      }
    };

    const poll = async () => {
      if (stopped || busy) return;
      busy = true;
      controller = new AbortController();
      const { signal } = controller;
      try {
        const response = await hostPost('import/read', {}, { signal });
        if (!response.ok) return;
        const data = await response.json();
        if (!data.ok) return;
        await persistence.readyPromise;
        if (stopped) return;
        receive(data.values || []);
        if (pendingAck.size) await acknowledge(signal);
      } catch (error) {
        if (!stopped && error.name !== 'AbortError') set({ status: '聊天导入尚未确认保存，将自动重试。' });
      } finally {
        busy = false;
        controller = null;
      }
    };

    void poll();
    const timer = setInterval(poll, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
      controller?.abort();
    };
  };

  return { start };
}
