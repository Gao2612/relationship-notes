// 「设置」页（表达档案、模型、共享范围、备份与清除）
// 从 workspace.js 拆出。deps() 在渲染时取 createPlugin / apply 中的共享工具与状态（见 workspace.js 中的调用处）。
import { downloadObjectUrl } from '../workspace-media.js';
import { formatChatDayKey } from '../workspace-format.js';
import { persistableState, PERSISTED_KEYS as persistedKeys } from '../workspace-persistence.js';

export function createSettingsPage(deps) {
  function SelfProfileEditor({ s }) {
    const {
      E,
      React,
      SelfPlanView,
      ShareScopeView,
      box,
      button,
      cancel,
      h,
      invalidateRequests,
      models,
      muted,
      persistence,
      select,
      selected,
      set,
      store
    } = deps();
    const initial = E.normalizeSelfProfile(s.selfProfile),
      [draft, setDraft] = React.useState(initial),
      [saved, setSaved] = React.useState(false);
    React.useEffect(() => {
      setDraft(E.normalizeSelfProfile(s.selfProfile));
    }, [s.selfProfile]);
    const lines = value => String(value).split(/\n/);
    const update = (key, value) => {
      setSaved(false);
      setDraft({ ...draft, [key]: value });
    };
    const voice = (key, value) => update('voice', { ...draft.voice, [key]: value });
    const area = (label, value, onChange, placeholder) =>
      h(
        'label',
        null,
        label,
        h('textarea', {
          value,
          onChange: e => onChange(e.target.value),
          rows: 3,
          maxLength: 4000,
          placeholder,
          'aria-label': label
        })
      );
    return h(
      'section',
      { className: 'rn-self-profile' },
      h('h3', null, '我的表达档案'),
      muted('填写你认可的表达习惯和真实样例。生成回复时会把这些内容交给你选择的模型；每行填写一项。'),
      h(
        'div',
        { className: 'rn-form' },
        area('常用语气', draft.voice.tone.join('\n'), value => voice('tone', lines(value)), '自然、轻松、直接'),
        select(
          '句子长度',
          draft.voice.sentenceLength,
          [
            ['short', '简短'],
            ['medium', '适中'],
            ['long', '详细']
          ],
          value => voice('sentenceLength', value)
        ),
        select(
          '表情使用',
          draft.voice.emoji,
          [
            ['none', '不用'],
            ['rare', '偶尔'],
            ['often', '经常']
          ],
          value => voice('emoji', value)
        ),
        area(
          '常用语气词与口癖',
          draft.voice.particles.join('\n'),
          value => voice('particles', lines(value)),
          '例如：嗯、好呀'
        ),
        area(
          '我的兴趣',
          draft.interests.join('\n'),
          value => update('interests', lines(value)),
          '只填你真实愿意聊的兴趣'
        ),
        area(
          '近期计划',
          draft.plans.map(p => p.text).join('\n'),
          value =>
            update(
              'plans',
              lines(value).map(text => ({ ...draft.plans.find(plan => plan.text === text), text }))
            ),
          '仍然有效且愿意分享的计划'
        ),
        area(
          '我的沟通边界',
          draft.boundaries.join('\n'),
          value => update('boundaries', lines(value)),
          '例如：不替我承诺具体时间'
        ),
        area(
          '本人认可的消息样例',
          draft.samples.map(p => p.text).join('\n'),
          value =>
            update(
              'samples',
              lines(value).map(text => ({ ...draft.samples.find(sample => sample.text === text), text }))
            ),
          '每行一条你自己的消息，最多八条'
        )
      ),
      h(
        'div',
        { className: 'rn-actions' },
        button(
          '保存我的档案',
          () => {
            set({ selfProfile: E.normalizeSelfProfile({ ...draft, updatedAt: new Date().toISOString() }) });
            setSaved(true);
          },
          { className: 'primary' }
        ),
        button('清空我的档案', () => {
          if (confirm('清空我的表达档案？聊天记录不会删除。')) {
            const next = E.normalizeSelfProfile();
            setDraft(next);
            set({ selfProfile: next });
            setSaved(false);
          }
        })
      ),
      h(SelfPlanView, {
        profile: draft,
        onChange: value => {
          setDraft(value);
          set({ selfProfile: value });
          setSaved(true);
        }
      }),
      saved && h('p', { role: 'status' }, '我的档案已保存，随项目备份一起导出。')
    );
  }
  return function Settings({ s }) {
    const {
      E,
      React,
      SelfPlanView,
      ShareScopeView,
      box,
      button,
      cancel,
      h,
      invalidateRequests,
      models,
      muted,
      persistence,
      select,
      selected,
      set,
      store
    } = deps();
    const provider = s.models.find(p => p.id === s.provider),
      modelOptions = (provider?.models || [])
        .map(m => {
          const id = typeof m === 'string' ? m : m?.id || m?.modelId || m?.name;
          return [id, typeof m === 'string' ? m : m.displayName || m.name || id];
        })
        .filter(v => v[0]);
    const restoreInput = React.useRef(null),
      [preview, setPreview] = React.useState(null),
      [backupBusy, setBackupBusy] = React.useState(false),
      [backupError, setBackupError] = React.useState(''),
      [includeBackupMedia, setIncludeBackupMedia] = React.useState(true);
    const settingsKeys = ['displayFontSize', 'displayDensity', 'photoFit'],
      backupState = current => ({
        ...current.persistenceExtensions,
        ...persistableState(current),
        ...Object.fromEntries(settingsKeys.map(key => [key, current[key]]))
      });
    const encodeBackup = async value => {
      if (value instanceof Blob) {
        const bytes = new Uint8Array(await value.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
        return {
          __rnFile: true,
          name: value.name || '',
          type: value.type,
          lastModified: value.lastModified || 0,
          data: btoa(binary)
        };
      }
      if (Array.isArray(value)) return Promise.all(value.map(encodeBackup));
      if (value && typeof value === 'object') {
        const out = {};
        for (const [key, item] of Object.entries(value)) {
          if (['__proto__', 'constructor', 'prototype'].includes(key)) continue;
          out[key] = await encodeBackup(item);
        }
        return out;
      }
      return value;
    };
    const decodeBackup = value => {
      if (value && value.__rnFile === true) {
        if (typeof value.data !== 'string' || typeof value.type !== 'string') throw new Error('备份附件格式不完整。');
        const binary = atob(value.data),
          bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
        return value.name
          ? new File([bytes], value.name, { type: value.type, lastModified: value.lastModified || 0 })
          : new Blob([bytes], { type: value.type });
      }
      if (Array.isArray(value)) return value.map(decodeBackup);
      if (value && typeof value === 'object') {
        const out = {};
        for (const [key, item] of Object.entries(value)) {
          if (['__proto__', 'constructor', 'prototype'].includes(key)) continue;
          out[key] = decodeBackup(item);
        }
        return out;
      }
      return value;
    };
    const validateBackup = record => {
      if (
        record?.format !== 'relationship-notes-backup' ||
        record.version !== 1 ||
        !record.state ||
        !Array.isArray(record.state.contacts) ||
        !Array.isArray(record.state.goals)
      )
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
        for (const message of contact.messages)
          if (!message || typeof message.sender !== 'string' || typeof message.text !== 'string')
            throw new Error('备份中的聊天记录格式不正确。');
      }
      return record;
    };
    const exportBackup = async () => {
      setBackupBusy(true);
      setBackupError('');
      try {
        const raw = backupState(store.getSnapshot()),
          withoutMedia = {
            ...raw,
            contacts: raw.contacts.map(c => ({
              ...c,
              selfAvatarData: null,
              targetAvatarData: null,
              selfAvatarFile: null,
              targetAvatarFile: null,
              sessionPhoto: null,
              mediaAssets: [],
              messages: c.messages.map(m => ({
                ...m,
                attachments: (m.attachments || []).map(a => ({ ...a, file: null }))
              }))
            }))
          },
          state = await encodeBackup(includeBackupMedia ? raw : withoutMedia),
          record = {
            format: 'relationship-notes-backup',
            version: 1,
            schemaVersion: E.WORKSPACE_SCHEMA_VERSION,
            createdAt: new Date().toISOString(),
            state
          };
        downloadObjectUrl(
          new Blob([JSON.stringify(record)], { type: 'application/json' }),
          '关系手记-完整备份-' + new Date().toLocaleDateString('sv-SE') + '.json'
        );
        set({ status: '完整项目备份已导出。' });
      } catch (error) {
        setBackupError('导出失败：' + error.message);
      } finally {
        setBackupBusy(false);
      }
    };
    const readBackup = async file => {
      if (!file) return;
      setBackupBusy(true);
      setBackupError('');
      setPreview(null);
      try {
        if (file.size > 300 * 1024 * 1024) throw new Error('备份文件超过 300 MiB。');
        const record = validateBackup(E.migrateBackupRecord(JSON.parse(await file.text())));
        setPreview({ ...record, fileName: file.name });
      } catch (error) {
        setBackupError('读取失败：' + error.message);
      } finally {
        setBackupBusy(false);
      }
    };
    const restoreBackup = async () => {
      if (!preview) return;
      setBackupBusy(true);
      setBackupError('');
      set({ sharedContactId: '' });
      try {
        const decoded = decodeBackup(preview.state),
          before = backupState(store.getSnapshot()),
          defaults = E.createWorkspaceStore().getSnapshot(),
          next = {
            ...Object.fromEntries(persistedKeys.map(key => [key, defaults[key]])),
            ...Object.fromEntries(
              [...persistedKeys, ...settingsKeys]
                .filter(key => Object.hasOwn(decoded, key))
                .map(key => [key, decoded[key]])
            )
          };
        next.persistenceExtensions = E.persistenceExtensions(decoded, persistedKeys);
        next.selfProfile = E.migrateWorkspaceState(decoded, E.WORKSPACE_SCHEMA_VERSION).selfProfile;
        next.contacts = next.contacts.map(contact =>
          E.ensureContactMessageIds({ ...contact, messages: E.sortChatMessages(contact.messages) })
        );
        next.selectedId = next.contacts.some(c => c.id === next.selectedId)
          ? next.selectedId
          : next.contacts[0]?.id || '';
        // 恢复前先确认本机空间足够（此前这里引用了未定义的函数，恢复备份总是失败）。
        await persistence.assertStorageSpace({ state: next });
        cancel();
        set({
          ...next,
          persistenceReadOnly: false,
          evidenceContext: null,
          sharedContactId: '',
          undoRestore: before,
          undoImportContacts: null,
          undoMessageContact: null,
          replyContextMessages: null,
          persistenceReady: true,
          status: '项目备份已恢复。',
          replyBusy: false,
          modelBusy: false,
          importBusy: false
        });
        setPreview(null);
      } catch (error) {
        setBackupError('恢复失败：' + error.message);
      } finally {
        setBackupBusy(false);
      }
    };
    const clearLocalData = async () => {
      if (!confirm('确定清除已保存的聊天记录、头像、媒体副本和草稿？原始导出文件不会被删除。')) return;
      const before = store.getSnapshot();
      set({ sharedContactId: '' });
      try {
        await persistence.clear();
        cancel();
        invalidateRequests();
        store.set(
          E.createWorkspaceStore({
            feature: 'settings',
            tab: 'general',
            undoData: before,
            persistenceReady: true,
            persistenceReadOnly: false,
            persistenceExtensions: {},
            sharedContactId: '',
            persistenceStatus: '',
            status: ''
          }).getSnapshot()
        );
      } catch (error) {
        set({ persistenceStatus: '', status: '清除失败：' + (error.message || '请重试。') });
      }
    };
    const dates =
      preview?.state.contacts
        .flatMap(c => c.messages.map(m => formatChatDayKey(m.timestamp)))
        .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort() || [];
    return box(
      '通用设置',
      h(SelfProfileEditor, { s }),
      h('h3', null, 'DSH 主对话读取档案'),
      h(ShareScopeView, {
        contact: selected(s),
        scope: s.shareScope || {},
        onApply: scope =>
          set({
            shareScope: scope,
            sharedContactId: '',
            profileBridgeStatus: '读取范围已保存；请按新范围重新开启授权。'
          })
      }),
      h(
        'label',
        null,
        h('input', {
          type: 'checkbox',
          checked: Boolean(s.sharedContactId && s.sharedContactId === s.selectedId),
          disabled: !s.selectedId,
          onChange: e =>
            set({
              sharedContactId: e.target.checked ? s.selectedId : '',
              profileBridgeStatus: e.target.checked ? '正在连接当前联系人…' : '已关闭 DSH 读取。'
            })
        }),
        '允许 DSH 读取当前联系人'
      ),
      muted(
        '开启期间 DSH 工具可读取当前联系人的已确认资料和最近最多 500 条消息，会随模型调用发送给所选模型服务。切换联系人或关闭后停止共享；模型新增资料需你确认。'
      ),
      s.profileBridgeStatus && h('p', { role: 'status' }, s.profileBridgeStatus),
      h(
        'details',
        { className: 'rn-session-details' },
        h('summary', null, '回复设置与模型授权'),
        s.modelBusy
          ? muted('正在读取 DSH 模型…')
          : muted(
              s.provider && s.model
                ? `当前模型：${provider?.name || s.provider} / ${modelOptions.find(option => option[0] === s.model)?.[1] || s.model}`
                : '尚未选定可用模型。'
            ),
        s.modelError && h('p', { className: 'rn-error', role: 'alert' }, s.modelError),
        h(
          'details',
          { className: 'rn-session-details' },
          h('summary', null, '选择其他模型'),
          h(
            'div',
            { className: 'rn-form' },
            select(
              '服务商',
              s.provider,
              [['', '请选择服务商'], ...s.models.map(p => [p.id, p.name || p.id])],
              value => set({ provider: value, model: '', modelOverride: true }),
              { disabled: s.replyBusy || s.modelBusy }
            ),
            modelOptions.length
              ? select(
                  '模型',
                  s.model,
                  [['', '请选择模型'], ...modelOptions],
                  value => set({ model: value, modelOverride: true }),
                  { disabled: !s.provider || s.replyBusy || s.modelBusy }
                )
              : h(
                  'label',
                  null,
                  '模型 ID',
                  h('input', {
                    value: s.model,
                    onChange: e => set({ model: e.target.value, modelOverride: true }),
                    placeholder: '输入该服务商已配置的模型 ID',
                    disabled: !s.provider || s.replyBusy || s.modelBusy
                  }),
                  muted('当前服务商没有返回模型清单；可输入模型 ID，或点击下方重新读取。')
                ),
            button('重新读取 DSH 模型', models, { disabled: s.modelBusy || s.replyBusy })
          )
        ),
        s.replyBusy &&
          button('取消生成', () => {
            cancel();
            set({ replyBusy: false, status: '已取消生成，保留现有草稿。' });
          })
      ),
      h('h3', null, '显示设置'),
      h(
        'div',
        { className: 'rn-form' },
        select(
          '聊天字号',
          String(s.displayFontSize || 13),
          [
            ['13', '标准'],
            ['15', '较大'],
            ['17', '大字']
          ],
          value => set({ displayFontSize: Number(value) })
        ),
        select(
          '聊天密度',
          s.displayDensity || 'comfortable',
          [
            ['comfortable', '舒适'],
            ['compact', '紧凑']
          ],
          displayDensity => set({ displayDensity })
        ),
        select(
          '展示图片',
          s.photoFit || 'cover',
          [
            ['cover', '填满区域'],
            ['contain', '完整显示']
          ],
          photoFit => set({ photoFit })
        )
      ),
      h('h3', null, '备份与恢复'),
      h(
        'label',
        null,
        h('input', {
          type: 'checkbox',
          checked: includeBackupMedia,
          onChange: e => setIncludeBackupMedia(e.target.checked)
        }),
        '备份包含头像、图片、语音和视频副本'
      ),
      muted(
        includeBackupMedia
          ? '完整备份包含聊天及媒体副本，请妥善保管。'
          : '仅导出聊天、档案和设置；保留附件信息，不包含媒体文件副本。'
      ),
      h(
        'div',
        { className: 'rn-actions' },
        button(backupBusy ? '处理中…' : '导出完整项目', exportBackup, { disabled: backupBusy }),
        button('选择备份文件', () => restoreInput.current?.click(), { disabled: backupBusy }),
        h('input', {
          ref: restoreInput,
          type: 'file',
          accept: '.json,application/json',
          style: { display: 'none' },
          'aria-label': '选择项目备份',
          onChange: e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            readBackup(file);
          }
        }),
        s.undoRestore &&
          button('撤销本次恢复', () => {
            set({
              ...s.undoRestore,
              evidenceContext: null,
              sharedContactId: '',
              undoRestore: null,
              status: '已恢复到导入备份前的数据。'
            });
          })
      ),
      preview &&
        h(
          'section',
          { className: 'rn-message' },
          h('h3', null, '备份预览'),
          h('p', null, preview.fileName),
          h(
            'p',
            null,
            `${preview.state.contacts.length} 位联系人 · ${preview.state.contacts.reduce((sum, c) => sum + c.messages.length, 0).toLocaleString()} 条聊天记录 · ${preview.state.goals.length} 条行动计划`
          ),
          h('p', null, '联系人：' + preview.state.contacts.map(c => c.target).join('、')),
          dates.length > 0 && h('p', null, dates[0] + ' 至 ' + dates.at(-1)),
          h(
            'div',
            { className: 'rn-actions' },
            button('恢复此备份', restoreBackup, { className: 'primary', disabled: backupBusy }),
            button('取消', () => setPreview(null))
          )
        ),
      backupError && h('p', { className: 'rn-error', role: 'alert' }, backupError),
      h('h3', null, '导入记录'),
      ...(s.importHistory || [])
        .slice()
        .reverse()
        .map((entry, i) =>
          h(
            'p',
            { key: i },
            new Date(entry.at).toLocaleString() + ' · ' + entry.name + ' · 新增 ' + entry.added + ' 条'
          )
        ),
      s.undoImportContacts &&
        button('撤销最近一次导入', () =>
          set({ contacts: s.undoImportContacts, undoImportContacts: null, status: '已撤销最近一次导入。' })
        ),
      h('h3', null, '当前数据'),
      h(
        'p',
        null,
        `${s.contacts.length} 位联系人 · ${s.contacts.reduce((n, c) => n + c.messages.length, 0).toLocaleString()} 条聊天记录 · ${s.goals.length} 条行动计划`
      ),
      h(
        'div',
        { className: 'rn-actions' },
        button('清除已保存数据', clearLocalData),
        s.undoData &&
          button(
            '撤销清除',
            () => {
              const before = s.undoData;
              set({
                ...before,
                evidenceContext: null,
                sharedContactId: '',
                undoData: null,
                status: '已恢复清除前的数据。',
                persistenceReady: true,
                persistenceStatus: '',
                replyBusy: false,
                modelBusy: false,
                importBusy: false
              });
            },
            { className: 'primary' }
          )
      )
    );
  };
}
