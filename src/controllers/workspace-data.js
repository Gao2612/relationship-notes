// 整份工作区数据的操作：导出 / 恢复备份、清除本机数据，以及对应的撤销。
import { buildBackup, parseBackup, restoreBackup } from '../state/backup.js';
import { PERSISTED_KEYS } from '../state/persistence.js';
import { createWorkspaceStore } from '../state/store.js';
import { downloadObjectUrl } from '../ui/media.js';

const MAX_BACKUP_BYTES = 300 * 1024 * 1024;

/** 换掉整份数据时，旧数据的授权、撤销引用与进行中标记一律失效。 */
const REPLACED = { evidenceContext: null, sharedContactId: '' };
const IDLE = { replyBusy: false, modelBusy: false, importBusy: false };

/** 清除后保留的字段：本人档案与显示设置在设置页各有自己的入口；模型选择来自宿主，不是聊天数据。 */
const KEPT_ON_CLEAR = [
  'selfProfile',
  'displayFontSize',
  'displayDensity',
  'photoFit',
  'models',
  'modelCatalogRevision',
  'modelDefault',
  'modelOverride',
  'modelError',
  'provider',
  'model'
];

export function createWorkspaceData(app) {
  const { store, set, persistence } = app;

  const exportBackup = async ({ includeMedia }) => {
    const record = await buildBackup(store.getSnapshot(), { includeMedia });
    downloadObjectUrl(
      new Blob([JSON.stringify(record)], { type: 'application/json' }),
      '关系手记-完整备份-' + new Date().toLocaleDateString('sv-SE') + '.json'
    );
    set({ status: '完整项目备份已导出。' });
  };

  const readBackup = async file => {
    if (file.size > MAX_BACKUP_BYTES) throw new Error('备份文件超过 300 MiB。');
    return { ...parseBackup(await file.text()), fileName: file.name };
  };

  const restore = async record => {
    set({ sharedContactId: '' });
    const next = restoreBackup(record),
      current = store.getSnapshot(),
      before = {
        persistenceExtensions: current.persistenceExtensions,
        ...Object.fromEntries(PERSISTED_KEYS.map(key => [key, current[key]]))
      };
    // 恢复前先确认本机空间足够，避免写到一半失败。
    await persistence.assertStorageSpace({ state: next });
    app.reply.cancel();
    set({
      ...next,
      ...REPLACED,
      ...IDLE,
      persistenceReadOnly: false,
      persistenceReady: true,
      undoRestore: before,
      undoImportContacts: null,
      undoMessageContact: null,
      replyContextMessages: null,
      status: '项目备份已恢复。'
    });
  };

  const undoRestore = () =>
    set({
      ...store.getSnapshot().undoRestore,
      ...REPLACED,
      undoRestore: null,
      status: '已恢复到导入备份前的数据。'
    });

  const clear = async () => {
    const before = store.getSnapshot();
    set({ sharedContactId: '' });
    try {
      await persistence.clear();
      app.reply.cancel();
      app.timeline.cancel();
      app.importer.invalidate();
      const defaults = createWorkspaceStore({ feature: 'settings', tab: 'general' }).getSnapshot(),
        cleared = Object.fromEntries(
          Object.keys({ ...before, ...defaults })
            .filter(key => !KEPT_ON_CLEAR.includes(key))
            .map(key => [key, defaults[key]])
        );
      set({
        ...cleared,
        persistenceReady: true,
        persistenceReadOnly: false,
        persistenceExtensions: {},
        persistenceStatus: '',
        undoData: before
      });
    } catch (error) {
      set({ persistenceStatus: '', status: '清除失败：' + (error.message || '请重试。') });
    }
  };

  const undoClear = () =>
    set({
      ...store.getSnapshot().undoData,
      ...REPLACED,
      ...IDLE,
      undoData: null,
      status: '已恢复清除前的数据。',
      persistenceReady: true,
      persistenceStatus: ''
    });

  const undoImport = () =>
    set({
      contacts: store.getSnapshot().undoImportContacts,
      undoImportContacts: null,
      status: '已撤销最近一次导入。'
    });

  return { exportBackup, readBackup, restore, undoRestore, clear, undoClear, undoImport };
}
