// 设置页中的数据部分：备份与恢复、导入记录、清除与撤销。
import { formatChatDayKey } from '../../ui/format.js';

const messageCount = contacts => contacts.reduce((sum, contact) => sum + contact.messages.length, 0);
const totals = ({ contacts, goals }) =>
  `${contacts.length} 位联系人 · ${messageCount(contacts).toLocaleString()} 条聊天记录 · ${goals.length} 条行动计划`;

/** 备份里最早与最晚的聊天日期。 */
function dateRange(contacts) {
  let first = '',
    last = '';
  for (const contact of contacts)
    for (const { timestamp } of contact.messages) {
      const day = formatChatDayKey(timestamp);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      if (!first || day < first) first = day;
      if (day > last) last = day;
    }
  return first && first + ' 至 ' + last;
}

export function createBackupSection(app) {
  const { React, h, data } = app,
    { box, button, muted } = app.ui;

  const Preview = ({ record, busy, onRestore, onCancel }) => {
    const { contacts } = record.state,
      range = React.useMemo(() => dateRange(contacts), [contacts]);
    return h(
      'section',
      { className: 'rn-message' },
      h('h3', null, '备份预览'),
      h('p', null, record.fileName),
      h('p', null, totals(record.state)),
      h('p', null, '联系人：' + contacts.map(c => c.target).join('、')),
      range && h('p', null, range),
      h(
        'div',
        { className: 'rn-actions' },
        button('恢复此备份', onRestore, { className: 'primary', disabled: busy }),
        button('取消', onCancel)
      )
    );
  };

  function BackupSection({ s }) {
    const input = React.useRef(null),
      [preview, setPreview] = React.useState(null),
      [busy, setBusy] = React.useState(false),
      [error, setError] = React.useState(''),
      [includeMedia, setIncludeMedia] = React.useState(true);
    /** 执行一项备份操作：期间禁用按钮，失败时在原位显示原因。 */
    const run = async (label, work) => {
      setBusy(true);
      setError('');
      try {
        await work();
      } catch (reason) {
        setError(label + '失败：' + reason.message);
      } finally {
        setBusy(false);
      }
    };
    const read = file => {
      if (!file) return;
      setPreview(null);
      return run('读取', async () => setPreview(await data.readBackup(file)));
    };
    const restore = () =>
      run('恢复', async () => {
        await data.restore(preview);
        setPreview(null);
      });
    return box(
      '备份与恢复',
      h(
        'label',
        { className: 'rn-check' },
        h('input', { type: 'checkbox', checked: includeMedia, onChange: e => setIncludeMedia(e.target.checked) }),
        '备份包含头像、图片、语音和视频副本'
      ),
      muted(
        includeMedia
          ? '完整备份包含聊天及媒体副本，请妥善保管。'
          : '仅导出聊天、档案和设置；保留附件信息，不包含媒体文件副本。'
      ),
      h(
        'div',
        { className: 'rn-actions' },
        button(busy ? '处理中…' : '导出完整项目', () => run('导出', () => data.exportBackup({ includeMedia })), {
          disabled: busy
        }),
        button('选择备份文件', () => input.current?.click(), { disabled: busy }),
        h('input', {
          ref: input,
          type: 'file',
          accept: '.json,application/json',
          style: { display: 'none' },
          'aria-label': '选择项目备份',
          onChange: e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            return read(file);
          }
        }),
        s.undoRestore && button('撤销本次恢复', data.undoRestore)
      ),
      preview && h(Preview, { record: preview, busy, onRestore: restore, onCancel: () => setPreview(null) }),
      error && h('p', { className: 'rn-error', role: 'alert' }, error)
    );
  }

  const clear = () => {
    if (confirm('确定清除已保存的聊天记录、头像、媒体副本和草稿？原始导出文件不会被删除。')) return data.clear();
  };

  function DataSection({ s }) {
    const history = s.importHistory || [];
    return box(
      '数据',
      h('h3', null, '导入记录'),
      !history.length && muted('还没有导入记录。'),
      ...history
        .toReversed()
        .map((entry, i) =>
          h(
            'p',
            { key: i },
            new Date(entry.at).toLocaleString() + ' · ' + entry.name + ' · 新增 ' + entry.added + ' 条'
          )
        ),
      s.undoImportContacts && button('撤销最近一次导入', data.undoImport),
      h('h3', null, '当前数据'),
      h('p', null, totals(s)),
      h(
        'div',
        { className: 'rn-actions' },
        button('清除已保存数据', clear),
        s.undoData && button('撤销清除', data.undoClear, { className: 'primary' })
      )
    );
  }

  return { BackupSection, DataSection };
}
