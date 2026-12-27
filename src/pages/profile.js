// 「联系人档案」页：基本资料、兴趣偏好与关系阶段。
import { formatChatTimestamp } from '../ui/format.js';

const FIELDS = {
  basic: [
    ['city', '城市'],
    ['job', '工作情况'],
    ['daily', '生活习惯'],
    ['recent', '最近近况'],
    ['plans', '近期计划'],
    ['agreement', '重要约定'],
    ['style', '沟通风格（行为模式）'],
    ['boundary', '明确边界'],
    ['followup', '待跟进事项'],
    ['inference', '可能解释（推测）']
  ],
  interests: [
    ['interests', '兴趣爱好'],
    ['preferences', '个人偏好']
  ]
};
/** [键, 按钮文字, 包含的资料状态, 没有资料时的说明] */
const VIEWS = [
  ['active', '当前资料', ['active'], '暂无当前资料。'],
  ['pending', '待确认', ['pending'], '暂无待确认资料。'],
  ['history', '历史资料', ['archived', 'superseded'], '暂无历史资料。']
];
const STATUS_LABELS = { active: '当前', archived: '已归档', superseded: '历史情况', pending: '待确认' };

export function createProfilePage(app) {
  const { React, h, E, views } = app,
    { box, button, muted, empty, source } = app.ui;

  return function ProfilePage({ contact, tab, s }) {
    React.useEffect(() => {
      if (!contact || !contact.profileNeedsRefresh || s.profileBusy) return;
      app.profile.refreshOnce(contact);
    }, [contact?.id, contact?.profileNeedsRefresh, s.profileBusy]);
    const [editing, setEditing] = React.useState(null),
      [editValue, setEditValue] = React.useState(''),
      [editMode, setEditMode] = React.useState('edit'),
      [effectiveAt, setEffectiveAt] = React.useState(''),
      [chosenView, setView] = React.useState(null),
      [undo, setUndo] = React.useState(null);
    React.useEffect(() => {
      setEditing(null);
      setView(null);
      setUndo(null);
    }, [contact?.id, tab]);
    if (!contact) return empty();
    if (tab === 'stage')
      return h(views.RelationStageView, {
        contact,
        onAction: action =>
          app.contacts.update(contact.id, c => E.changeRelationProfile(c, action), {
            status: '关系画像与阶段已保存。'
          }),
        onEvidence: ref => app.contacts.showEvidence(contact.id, ref)
      });
    const fields = FIELDS[tab] || FIELDS.basic,
      all = E.profileRows(contact),
      // 数量与列表用同一批资料：只算本标签的分类，否则会出现“待确认 1”却什么都看不到。
      listed = all.filter(
        f => fields.some(([field]) => field === f.field) && (f.manual || E.supportedProfileSummary(f))
      ),
      byView = Object.fromEntries(
        VIEWS.map(([key, , statuses]) => [key, listed.filter(f => statuses.includes(f.status))])
      ),
      // 还没有当前资料但有待确认的资料时，直接打开待确认。
      view = chosenView || (!byView.active.length && byView.pending.length ? 'pending' : 'active'),
      facts = byView[view];
    const act = action => app.contacts.update(contact.id, c => E.changeProfile(c, action));
    const open = (fact, mode) => {
      setEditing(fact.uid);
      setEditMode(mode);
      setEditValue(mode === 'update' ? '' : fact.value);
      setEffectiveAt(
        new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai', hour12: false }).slice(0, 16).replace(' ', 'T')
      );
    };
    const save = () => {
      if (!editValue.trim()) return;
      act({
        type: editMode,
        uid: editing,
        value: editValue,
        effectiveAt: effectiveAt ? effectiveAt.replace('T', ' ') : undefined
      });
      setEditing(null);
    };
    const editor = h(
      'div',
      { className: 'rn-profile-editor' },
      h(
        'label',
        null,
        editMode === 'update' ? '现在的情况' : '资料内容',
        h('textarea', {
          value: editValue,
          onChange: e => setEditValue(e.target.value),
          maxLength: 600,
          rows: 3,
          'aria-label': '资料内容',
          placeholder: '填写准确的资料内容'
        })
      ),
      editMode === 'update' &&
        h(
          'label',
          null,
          '生效时间',
          h('input', { type: 'datetime-local', value: effectiveAt, onChange: e => setEffectiveAt(e.target.value) })
        ),
      h(
        'div',
        { className: 'rn-actions' },
        button('保存', save, { className: 'primary', disabled: !editValue.trim() }),
        button('取消', () => setEditing(null))
      )
    );
    return box(
      tab === 'interests' ? '兴趣与偏好' : '基本资料',
      contact.profileNeedsRefresh &&
        h(
          'div',
          { className: 'rn-profile-undo' },
          '新增聊天待整理',
          button('分析新增资料', () => app.profile.analyze(contact), { disabled: s.profileBusy }),
          button('标记为已整理', () => app.profile.markSettled(contact), { disabled: s.profileBusy })
        ),
      h(
        'div',
        { className: 'rn-profile-filters' },
        ...VIEWS.map(([key, label]) =>
          button(
            key === 'active' ? label : `${label} ${byView[key].length}`,
            () => {
              setView(key);
              setEditing(null);
            },
            { key, 'aria-pressed': view === key }
          )
        )
      ),
      undo &&
        h(
          'div',
          { className: 'rn-profile-undo' },
          h('span', null, '资料已删除'),
          button('撤销', () => {
            act({ type: 'undoDelete', uid: undo });
            setUndo(null);
          })
        ),
      ...fields.map(([field, label]) => {
        const rows = facts.filter(f => f.field === field);
        if (!rows.length) return null;
        return h(
          'section',
          { className: 'rn-fact', key: field },
          h('h3', null, label),
          ...rows.map(f =>
            h(
              'article',
              { key: f.uid, className: 'rn-profile-card' },
              h(
                'div',
                { className: 'rn-profile-card-head' },
                h(
                  'small',
                  null,
                  STATUS_LABELS[f.status],
                  f.confirmed ? ' · 已确认' : '',
                  f.field === 'inference' ? ' · 推测，不代表真实想法' : '',
                  f.provenance === 'model' ? ' · 模型提议' : '',
                  Number.isFinite(f.confidence) ? ' · 可信度 ' + Math.round(f.confidence * 100) + '%' : ''
                ),
                f.status !== 'pending' &&
                  h(
                    'details',
                    { className: 'rn-profile-menu' },
                    h('summary', { 'aria-label': '资料操作', title: '资料操作' }, '⋯'),
                    h(
                      'div',
                      { className: 'rn-profile-menu-items' },
                      ...(f.status === 'active'
                        ? [
                            button('编辑纠错', () => open(f, 'edit')),
                            button('更新近况', () => open(f, 'update')),
                            button('归档', () => act({ type: 'archive', uid: f.uid }))
                          ]
                        : [
                            button('恢复并替换后续版本', () => act({ type: 'restore', uid: f.uid })),
                            button('恢复并保留现有资料', () => act({ type: 'restore', uid: f.uid, keepBoth: true }))
                          ]),
                      button('删除', () => {
                        act({ type: 'delete', uid: f.uid });
                        setUndo(f.uid);
                      })
                    )
                  )
              ),
              f.status === 'pending' &&
                all.some(old => old.field === f.field && old.status === 'active') &&
                h(
                  'div',
                  { className: 'rn-profile-comparison' },
                  h('small', null, '当前资料'),
                  ...all
                    .filter(old => old.field === f.field && old.status === 'active')
                    .map(old => h('p', { key: old.uid }, old.value)),
                  h('small', null, '新提取的资料')
                ),
              editing === f.uid ? editor : h('p', null, f.value),
              f.status === 'pending' &&
                editing !== f.uid &&
                h(
                  'div',
                  { className: 'rn-actions rn-pending-actions' },
                  all.some(old => old.field === f.field && old.status === 'active') &&
                    button('采用并替换当前资料', () => act({ type: 'accept', uid: f.uid, replaceCurrent: true })),
                  button('采用', () => act({ type: 'accept', uid: f.uid }), { className: 'primary' }),
                  button('编辑后采用', () => open(f, 'edit')),
                  button('删除', () => {
                    act({ type: 'delete', uid: f.uid });
                    setUndo(f.uid);
                  })
                ),
              f.effectiveAt &&
                h(
                  'small',
                  { className: 'rn-profile-date' },
                  '生效：' +
                    formatChatTimestamp(f.effectiveAt) +
                    (f.effectiveUntil ? ' — ' + formatChatTimestamp(f.effectiveUntil) : '')
                ),
              f.quote &&
                h(
                  'details',
                  { className: 'rn-profile-evidence' },
                  h('summary', null, '查看依据'),
                  h('blockquote', null, f.quote),
                  button('定位资料原文', () =>
                    app.contacts.showEvidence(contact.id, {
                      sourceMessageIds: f.sourceMessageIds,
                      message: f.message,
                      quote: f.quote
                    })
                  ),
                  f.message && source(f.message)
                ),
              f.revisions?.length > 0 &&
                h(
                  'details',
                  null,
                  h('summary', null, '修改记录'),
                  ...f.revisions.map((revision, i) =>
                    h('p', { key: i }, formatChatTimestamp(revision.at) + ' · ' + revision.value)
                  )
                )
            )
          )
        );
      }),
      !facts.length &&
        h(
          'div',
          { className: 'rn-blank' },
          muted(VIEWS.find(([key]) => key === view)[3]),
          view === 'active' &&
            byView.pending.length > 0 &&
            button(`查看 ${byView.pending.length} 条待确认资料`, () => setView('pending'), { className: 'primary' })
        ),
      h(views.ProfileLifecycleView, {
        contact,
        onAction: act,
        onEvidence: ref => app.contacts.showEvidence(contact.id, ref)
      })
    );
  };
}
