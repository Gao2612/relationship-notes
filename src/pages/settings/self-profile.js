// 「我的表达档案」：用户认可的语气、兴趣、边界与样例，生成回复时使用。
const lines = value => String(value).split(/\n/);
/** 逐行编辑带附加信息的条目：文字没变的行保留原条目（时间、备注等）。 */
const editItems = (value, items) => lines(value).map(text => ({ ...items.find(item => item.text === text), text }));

export function createSelfProfileEditor(app) {
  const { React, h, E, set, views } = app,
    { button, muted, select } = app.ui;

  const area = (label, value, onChange, placeholder) =>
    h(
      'label',
      null,
      label,
      h('textarea', {
        value,
        onChange: e => onChange(e.target.value),
        rows: 2,
        maxLength: 4000,
        placeholder,
        'aria-label': label
      })
    );

  return function SelfProfileEditor({ profile }) {
    const [draft, setDraft] = React.useState(() => E.normalizeSelfProfile(profile)),
      [saved, setSaved] = React.useState(false);
    React.useEffect(() => {
      setDraft(E.normalizeSelfProfile(profile));
    }, [profile]);
    const update = (key, value) => {
      setSaved(false);
      setDraft({ ...draft, [key]: value });
    };
    const voice = (key, value) => update('voice', { ...draft.voice, [key]: value });
    const save = value => {
      set({ selfProfile: value });
      setSaved(true);
    };
    const clear = () => {
      if (!confirm('清空我的表达档案？聊天记录不会删除。')) return;
      const next = E.normalizeSelfProfile();
      setDraft(next);
      set({ selfProfile: next });
      setSaved(false);
    };
    return h(
      'section',
      { className: 'rn-box rn-self-profile' },
      h('h2', null, '我的表达档案'),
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
          value => update('plans', editItems(value, draft.plans)),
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
          value => update('samples', editItems(value, draft.samples)),
          '每行一条你自己的消息，最多八条'
        )
      ),
      h(
        'div',
        { className: 'rn-actions' },
        button('保存我的档案', () => save(E.normalizeSelfProfile({ ...draft, updatedAt: new Date().toISOString() })), {
          className: 'primary'
        }),
        button('清空我的档案', clear)
      ),
      h(views.SelfPlanView, {
        profile: draft,
        onChange: value => {
          setDraft(value);
          save(value);
        }
      }),
      saved && h('p', { role: 'status' }, '我的档案已保存，随项目备份一起导出。')
    );
  };
}
