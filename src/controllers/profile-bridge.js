// DSH 主对话读取档案：用户授权期间，把当前联系人的快照同步给宿主，并取回主对话提议的新资料。
// 授权只对当前联系人有效：切换联系人、关闭授权或出错时立即撤销宿主端快照。
import { hostPost } from './host-api.js';

const POLL_MS = 5000,
  RESYNC_MS = 20000;

async function call(path, body) {
  const response = await hostPost('profile/' + path, body),
    data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || 'DSH 档案连接失败');
  return data;
}

export function createProfileBridge(app) {
  const { E, store, set } = app;

  const start = () => {
    const clientId = 'workspace-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    let stopped = false,
      busy = false,
      sharedId = '',
      synced = { at: 0, contact: null, scope: '' };

    const authorized = id => {
      const s = store.getSnapshot();
      return !stopped && s.selectedId === id && s.sharedContactId === id;
    };
    /** 出错或卸载时撤销：不等结果，keepalive 保证页面关闭也能送出。 */
    const revokeNow = () => {
      if (!sharedId) return;
      sharedId = '';
      hostPost('profile/sync', { clientId, enabled: false }, { keepalive: true }).catch(() => {});
    };
    const revoke = async () => {
      await call('sync', { clientId, enabled: false });
      sharedId = '';
      synced = { at: 0, contact: null, scope: '' };
    };

    const sync = async contact => {
      const shareScope = store.getSnapshot().shareScope || {},
        scope = JSON.stringify(shareScope);
      if (
        sharedId === contact.id &&
        synced.contact === contact &&
        synced.scope === scope &&
        Date.now() - synced.at <= RESYNC_MS
      )
        return;
      await call('sync', { clientId, enabled: true, snapshot: E.createProfileBridgeSnapshot(contact, shareScope) });
      sharedId = contact.id;
      synced = { at: Date.now(), contact, scope };
    };

    /** 主对话提议的资料先存为“待确认”，确认写入本机后才向宿主确认收到。 */
    const receive = async contactId => {
      const { values = [] } = await call('pending', { clientId, contactId });
      if (!values?.length || !authorized(contactId)) return;
      app.contacts.update(
        contactId,
        c => {
          const summary = c.profileSummary || [],
            known = new Set(summary.map(row => row.uid));
          return {
            ...c,
            profileSummary: [
              ...summary,
              ...values.filter(f => !known.has(f.uid)).map(f => ({ ...f, status: 'pending', confirmed: false }))
            ]
          };
        },
        { profileBridgeStatus: 'DSH 提议了新资料，请到联系人档案的“待确认”查看。' }
      );
      await app.persistence.flush();
      const saved = new Set((app.contacts.find(contactId)?.profileSummary || []).map(row => row.uid));
      if (authorized(contactId) && values.every(f => saved.has(f.uid)))
        await call('ack', { clientId, contactId, ids: values.map(f => f.uid) });
    };

    const pump = async () => {
      if (stopped || busy) return;
      busy = true;
      try {
        const contact = app.contacts.selected(),
          enabled = Boolean(contact && authorized(contact.id));
        if (sharedId && (!enabled || sharedId !== contact.id)) {
          await revoke();
          if (store.getSnapshot().sharedContactId) set({ sharedContactId: '' });
          return;
        }
        if (!enabled) return;
        await sync(contact);
        if (!authorized(contact.id)) return await revoke();
        await receive(contact.id);
      } catch (error) {
        if (!stopped) set({ sharedContactId: '', profileBridgeStatus: error.message });
        revokeNow();
      } finally {
        busy = false;
        if (stopped) revokeNow();
        else if (sharedId && !authorized(sharedId)) queueMicrotask(pump);
      }
    };

    const unsubscribe = store.subscribe(pump),
      timer = setInterval(pump, POLL_MS);
    return () => {
      stopped = true;
      unsubscribe();
      clearInterval(timer);
      revokeNow();
    };
  };

  return { start };
}
