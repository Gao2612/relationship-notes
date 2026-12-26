// 「通用设置」页：表达档案、DSH 读取授权、模型、显示、备份与数据。
import { modelOptions } from '../../controllers/models.js';
import { createBackupSection } from './backup.js';
import { createSelfProfileEditor } from './self-profile.js';

export function createSettingsPage(app) {
  const { React, h, set, views } = app,
    { box, button, muted, select } = app.ui;
  const SelfProfileEditor = createSelfProfileEditor(app),
    { BackupSection, DataSection } = createBackupSection(app);

  const SharingSection = ({ s }) =>
    h(
      React.Fragment,
      null,
      h('h3', null, 'DSH 主对话读取档案'),
      h(views.ShareScopeView, {
        contact: app.contacts.selected(s),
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
      s.profileBridgeStatus && h('p', { role: 'status' }, s.profileBridgeStatus)
    );

  const ModelSection = ({ s }) => {
    const provider = s.models.find(p => p.id === s.provider),
      options = modelOptions(provider),
      busy = Boolean(s.replyBusy || s.modelBusy),
      current =
        s.provider && s.model
          ? `当前模型：${provider?.name || s.provider} / ${options.find(([id]) => id === s.model)?.[1] || s.model}`
          : '尚未选定可用模型。';
    const chooseModel = model => set({ model, modelOverride: true });
    return h(
      'details',
      { className: 'rn-session-details' },
      h('summary', null, '回复设置与模型授权'),
      muted(s.modelBusy ? '正在读取 DSH 模型…' : current),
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
            { disabled: busy }
          ),
          options.length
            ? select('模型', s.model, [['', '请选择模型'], ...options], chooseModel, { disabled: !s.provider || busy })
            : h(
                'label',
                null,
                '模型 ID',
                h('input', {
                  value: s.model,
                  onChange: e => chooseModel(e.target.value),
                  placeholder: '输入该服务商已配置的模型 ID',
                  disabled: !s.provider || busy
                }),
                muted('当前服务商没有返回模型清单；可输入模型 ID，或点击下方重新读取。')
              ),
          button('重新读取 DSH 模型', () => app.models.load(), { disabled: busy })
        )
      ),
      s.replyBusy && button('取消生成', app.reply.stop)
    );
  };

  const DisplaySection = ({ s }) =>
    h(
      React.Fragment,
      null,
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
      )
    );

  return function SettingsPage({ s }) {
    return box(
      '通用设置',
      h(SelfProfileEditor, { profile: s.selfProfile }),
      h(SharingSection, { s }),
      h(ModelSection, { s }),
      h(DisplaySection, { s }),
      h(BackupSection, { s }),
      h(DataSection, { s })
    );
  };
}
