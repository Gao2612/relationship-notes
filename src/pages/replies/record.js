// 把实际发生的聊天补进时间线：记录一次往来，或补录若干条消息。
import { parseManualText } from '../../controllers/manual-messages.js';

export function createRecord(app) {
  const { React, h, set, messages } = app,
    { button, select } = app.ui;

  const field = (label, value, onChange, placeholder) =>
    h('label', null, label, h('textarea', { value, onChange: e => onChange(e.target.value), placeholder }));

  const Exchange = ({ s, onSaved }) =>
    h(
      'div',
      { className: 'rn-session-exchange' },
      field('我实际发送了', s.exchangeSent || s.draft, exchangeSent => set({ exchangeSent }), '填入实际发出的内容。'),
      field('对方回复了', s.exchangeReply, exchangeReply => set({ exchangeReply }), '填入对方的实际回复。'),
      button(
        '记录并更新时间线',
        () => {
          if (messages.recordExchange()) onSaved();
        },
        {
          className: 'primary',
          disabled: !((s.exchangeSent || s.draft || '').trim() && s.exchangeReply.trim())
        }
      )
    );

  /** 先预览识别出的发送者，再确认保存。 */
  function ManualEntry({ s, contact }) {
    const [preview, setPreview] = React.useState(null),
      [side, setSide] = React.useState('target'),
      [text, setText] = React.useState(''),
      [time, setTime] = React.useState('');
    const submit = () => {
      if (!text.trim()) return;
      if (!preview) {
        setPreview(parseManualText(text, contact, side === 'self' ? contact.self : contact.target));
        return;
      }
      messages.add(preview, time);
      setText('');
      setPreview(null);
    };
    return h(
      'details',
      { className: 'rn-session-details' },
      h('summary', null, '补充新消息'),
      select(
        '发送者',
        side,
        [
          ['target', contact.target],
          ['self', '我']
        ],
        setSide
      ),
      h('textarea', {
        value: text,
        onChange: e => {
          setText(e.target.value);
          setPreview(null);
        },
        placeholder: '输入实际聊天内容；多条可使用“我：… / 对方：…”分行',
        'aria-label': '补充新消息'
      }),
      h('input', {
        type: 'datetime-local',
        value: time,
        onChange: e => setTime(e.target.value),
        'aria-label': '消息时间'
      }),
      s.undoMessageContact && button('撤销上次录入', messages.undo),
      preview &&
        h(
          'div',
          { className: 'rn-message' },
          ...preview.map((row, i) => h('p', { key: i }, row.sender + '：' + row.text)),
          button('返回修改', () => setPreview(null))
        ),
      button(preview ? '确认保存' : '预览消息', submit, { disabled: !text.trim() })
    );
  }

  return { Exchange, ManualEntry };
}
