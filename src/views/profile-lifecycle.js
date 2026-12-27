export function createProfileLifecycleView(React, E) {
  const h = React.createElement,
    expiryDate = value => {
      const time = E.profileExpiryTime(value);
      return Number.isFinite(time)
        ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date(time))
        : '';
    };
  function Controls({ fact, onAction }) {
    const [date, setDate] = React.useState(expiryDate(fact.expiresAt)),
      [error, setError] = React.useState('');
    React.useEffect(() => setDate(expiryDate(fact.expiresAt)), [fact.uid, fact.expiresAt]);
    const status = E.profileFactStatus(fact),
      act = action => {
        try {
          onAction({ ...action, uid: fact.uid });
          setError('');
        } catch (err) {
          setError(err.message);
        }
      };
    if (status === 'pending') return h('p', null, '先确认资料，再管理有效期。');
    return h(
      'div',
      { className: 'rn-actions' },
      ['active', 'expired'].includes(status) &&
        h(
          'label',
          null,
          '有效截止日期',
          h('input', { type: 'date', value: date, onChange: event => setDate(event.target.value) })
        ),
      ['active', 'expired'].includes(status) &&
        h(
          'button',
          { type: 'button', onClick: () => act({ type: 'setExpiry', expiresAt: date || null }) },
          date ? '保存截止日期' : '清除截止日期'
        ),
      ['active', 'expired'].includes(status) &&
        ['followup', 'recent', 'agreement', 'plans'].includes(fact.field) &&
        h('button', { type: 'button', onClick: () => act({ type: 'complete' }) }, '标记已完成'),
      ['active', 'expired'].includes(status) &&
        ['followup', 'recent', 'agreement', 'plans'].includes(fact.field) &&
        h('button', { type: 'button', onClick: () => act({ type: 'cancel' }) }, '取消此事项'),
      status === 'active' && h('button', { type: 'button', onClick: () => act({ type: 'expire' }) }, '标记已过期'),
      ['expired', 'completed', 'cancelled'].includes(status) &&
        h('button', { type: 'button', onClick: () => act({ type: 'reopen' }) }, '重新打开'),
      error && h('p', { role: 'alert' }, error)
    );
  }
  return function ProfileLifecycleView({ contact, onAction, onEvidence }) {
    const labels = { active: '有效', pending: '待确认', expired: '已过期', completed: '已完成', cancelled: '已取消' },
      rows = E.profileRows(contact).filter(f => !['deleted', 'superseded', 'archived'].includes(f.status));
    return h(
      'details',
      { className: 'rn-lifecycle' },
      h('summary', null, '资料有效期与事项管理 · ' + rows.length + ' 条'),
      h('p', null, '过期、完成或取消的内容不会作为当前事实使用。重新打开是你的明确确认操作。'),
      ...rows.map(f =>
        h(
          'article',
          { className: 'rn-message', key: f.uid },
          h('strong', null, labels[E.profileFactStatus(f)] || f.status),
          h('p', null, f.value),
          f.expiresAt && h('small', null, '截止：' + expiryDate(f.expiresAt)),
          h(Controls, { fact: f, onAction }),
          f.quote &&
            h(
              'button',
              {
                type: 'button',
                onClick: () => onEvidence({ sourceMessageIds: f.sourceMessageIds, message: f.message, quote: f.quote })
              },
              '查看来源上下文'
            )
        )
      )
    );
  };
}
