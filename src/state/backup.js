// 完整项目备份：编码 / 解码媒体文件、校验、与工作区状态互转。只处理数据，不碰界面与数据库。
import { ensureContactMessageIds } from '../chat/message-identity.js';
import { sortChatMessages } from '../chat/contacts.js';
import { persistableState, PERSISTED_KEYS } from './persistence.js';
import {
  migrateBackupRecord,
  migrateWorkspaceState,
  persistenceExtensions,
  withoutPersistenceMedia,
  WORKSPACE_SCHEMA_VERSION
} from './persistence-schema.js';
import { createWorkspaceStore } from './store.js';

const FORMAT = 'relationship-notes-backup';
const UNSAFE_KEYS = ['__proto__', 'constructor', 'prototype'];
const CHUNK = 16384;

const mapObject = (value, map) =>
  Object.entries(value)
    .filter(([key]) => !UNSAFE_KEYS.includes(key))
    .map(([key, item]) => [key, map(item)]);

/** Blob / File 编码成 base64 对象，其余原样递归复制。 */
export async function encodeBackup(value) {
  if (value instanceof Blob) {
    const bytes = new Uint8Array(await value.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    return {
      __rnFile: true,
      name: value.name || '',
      type: value.type,
      lastModified: value.lastModified || 0,
      data: btoa(binary)
    };
  }
  if (Array.isArray(value)) return Promise.all(value.map(encodeBackup));
  if (!value || typeof value !== 'object') return value;
  const entries = mapObject(value, encodeBackup);
  return Object.fromEntries(await Promise.all(entries.map(async ([key, item]) => [key, await item])));
}

export function decodeBackup(value) {
  if (Array.isArray(value)) return value.map(decodeBackup);
  if (!value || typeof value !== 'object') return value;
  if (value.__rnFile !== true) return Object.fromEntries(mapObject(value, decodeBackup));
  if (typeof value.data !== 'string' || typeof value.type !== 'string') throw new Error('备份附件格式不完整。');
  const bytes = Uint8Array.from(atob(value.data), c => c.charCodeAt(0));
  return value.name
    ? new File([bytes], value.name, { type: value.type, lastModified: value.lastModified || 0 })
    : new Blob([bytes], { type: value.type });
}

function validate(record) {
  if (!Array.isArray(record.state.contacts) || !Array.isArray(record.state.goals))
    throw new Error('请选择关系手记导出的完整项目备份。');
  const ids = new Set();
  for (const contact of record.state.contacts) {
    if (
      !contact ||
      typeof contact.id !== 'string' ||
      !contact.id ||
      ids.has(contact.id) ||
      typeof contact.self !== 'string' ||
      typeof contact.target !== 'string' ||
      !Array.isArray(contact.messages)
    )
      throw new Error('备份中的联系人信息不完整或重复。');
    ids.add(contact.id);
    if (!contact.messages.every(m => m && typeof m.sender === 'string' && typeof m.text === 'string'))
      throw new Error('备份中的聊天记录格式不正确。');
  }
  return record;
}

/** 解析备份文件内容；格式或内容不对时抛出可直接显示的错误。媒体仍是编码状态。 */
export const parseBackup = text => validate(migrateBackupRecord(JSON.parse(text)));

export async function buildBackup(state, { includeMedia = true } = {}) {
  const snapshot = { state: persistableState(state) };
  return {
    format: FORMAT,
    version: 1,
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    state: await encodeBackup((includeMedia ? snapshot : withoutPersistenceMedia(snapshot)).state)
  };
}

/** 备份 → 可写入工作区的状态。备份里没有的字段恢复为默认值，未知字段原样保留。 */
export function restoreBackup(record) {
  const decoded = decodeBackup(record.state),
    defaults = createWorkspaceStore().getSnapshot();
  const next = Object.fromEntries(
    PERSISTED_KEYS.map(key => [key, Object.hasOwn(decoded, key) ? decoded[key] : defaults[key]])
  );
  next.persistenceExtensions = persistenceExtensions(decoded, PERSISTED_KEYS);
  next.selfProfile = migrateWorkspaceState(decoded, WORKSPACE_SCHEMA_VERSION).selfProfile;
  next.contacts = next.contacts.map(contact =>
    ensureContactMessageIds({ ...contact, messages: sortChatMessages(contact.messages) })
  );
  if (!next.contacts.some(c => c.id === next.selectedId)) next.selectedId = next.contacts[0]?.id || '';
  return next;
}
