// 「行动计划」页：由用户手动记录的约定与下一步。
export function createGoalsPage(app) {
  const { React, h, store, set, nav } = app,
    { box, button, muted, select, empty } = app.ui;

  return function GoalsPage({ s, contact, tab }) {
    const [title, setTitle] = React.useState(''),
      [dueDate, setDueDate] = React.useState(''),
      [linkedDate, setLinkedDate] = React.useState('');
    React.useEffect(() => {
      if (s.goalPrefill?.contactId === contact?.id) {
        setTitle(s.goalPrefill.title || '');
        setLinkedDate(s.goalPrefill.date || '');
      }
    }, [s.goalPrefill, contact?.id]);
    if (!contact) return empty();
    const goals = s.goals.filter(g => g.contactId === contact.id),
      shown = tab === 'progress' ? goals.filter(g => g.done) : goals;
    const titleInput = React.useRef(null);
    const update = (goal, change) =>
        set({ goals: store.getSnapshot().goals.map(g => (g.id === goal.id ? { ...g, ...change } : g)) }),
      openDate = date => {
        set({ behaviorDate: date });
        nav('behavior', 'daily');
      };
    return box(
      tab === 'progress' ? '已完成的行动' : '我的行动计划',
      tab === 'current' &&
        h(
          'form',
          {
            className: 'rn-form rn-goal-form',
            onSubmit: e => {
              e.preventDefault();
              if (!title.trim()) return;
              set({
                goals: [
                  ...store.getSnapshot().goals,
                  {
                    id: 'goal-' + Date.now(),
                    contactId: contact.id,
                    title: title.trim(),
                    done: false,
                    status: 'planned',
                    dueDate,
                    linkedDate
                  }
                ]
              });
              setTitle('');
              setDueDate('');
              setLinkedDate('');
            }
          },
          h('input', {
            ref: titleInput,
            value: title,
            onChange: e => setTitle(e.target.value),
            placeholder: '填写约定或具体行动',
            'aria-label': '新行动计划',
            maxLength: 160
          }),
          h(
            'label',
            null,
            '截止日期',
            h('input', { type: 'date', value: dueDate, onChange: e => setDueDate(e.target.value) })
          ),
          h(
            'label',
            null,
            '关联聊天日期',
            h('input', { type: 'date', value: linkedDate, onChange: e => setLinkedDate(e.target.value) })
          ),
          h('button', { type: 'submit', disabled: !title.trim(), className: 'primary' }, '添加目标')
        ),
      h('p', { className: 'rn-muted' }, `已完成 ${goals.filter(g => g.done).length} / ${goals.length}`),
      ...shown.map(goal =>
        h(
          'div',
          { className: 'rn-goal', key: goal.id, style: { display: 'grid', gap: 8 } },
          h('strong', null, goal.title),
          select(
            '状态',
            goal.done ? 'done' : goal.status || 'planned',
            [
              ['planned', '待进行'],
              ['active', '进行中'],
              ['done', '已完成']
            ],
            status =>
              update(goal, {
                status,
                done: status === 'done',
                completedAt: status === 'done' ? new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) : ''
              })
          ),
          h(
            'label',
            null,
            '截止日期',
            h('input', {
              type: 'date',
              value: goal.dueDate || '',
              onChange: e => update(goal, { dueDate: e.target.value })
            })
          ),
          goal.linkedDate && button('查看 ' + goal.linkedDate + ' 聊天概览', () => openDate(goal.linkedDate)),
          goal.completedAt && muted('完成于 ' + goal.completedAt),
          button('删除', () => set({ goals: store.getSnapshot().goals.filter(g => g.id !== goal.id) }), {
            'aria-label': '删除目标：' + goal.title
          })
        )
      ),
      !shown.length &&
        (tab === 'progress'
          ? muted('还没有已完成的行动。先到「当前目标」把状态改为「已完成」，这里就会按完成时间列出来。')
          : h(
              'div',
              { className: 'rn-empty' },
              h('h3', null, '还没有行动计划'),
              muted(
                '行动计划由你手动记录：一条具体的约定或下一步，例如下次见面的时间、需要回复的话题。目前不会自动从聊天记录生成目标。'
              ),
              h(
                'div',
                { className: 'rn-actions', style: { justifyContent: 'center' } },
                button('手动添加目标', () => titleInput.current?.focus(), { className: 'primary' }),
                button('查看最近对话', () => nav('behavior', 'daily')),
                button('查看记录列表', () => nav('behavior', 'evidence'))
              )
            ))
    );
  };
}
