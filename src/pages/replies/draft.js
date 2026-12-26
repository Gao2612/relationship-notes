// 草稿区与输入区：展示、改写、复制草稿，以及填写意图后生成。插件不会替用户发送任何内容。
import { createDraftEditor } from './draft-editor.js';

const SCENARIOS = [
  ['continue', '继续当前话题'],
  ['question', '轻量提问'],
  ['invite', '发出邀请'],
  ['boundary', '表达自己的边界']
];
const TONES = [
  ['gentle', '真诚'],
  ['casual', '轻松'],
  ['concise', '简短'],
  ['direct', '直接清晰']
];
const REWRITES = [
  ['短一点', '短一点'],
  ['换个说法', '换个说法'],
  ['像我的表达', '贴近我在历史聊天中的表达习惯']
];
const labelOf = (options, value) => (options.find(([key]) => key === value) || options[0])[1];

/** 没有配置模型时，供用户粘贴到 DSH 主对话的提示词。 */
export function replyPrompt(contact, { scenario, tone, intent }) {
  const meaning = String(intent || '').trim();
  return (
    `请以「${contact.self}」的身份回复「${contact.target}」。` +
    `场景：${labelOf(SCENARIOS, scenario)}；语气：${labelOf(TONES, tone)}。` +
    (meaning ? `我想表达的意思是：${meaning}。` : '回复要具体、简短，不给对方下结论。') +
    '只依据聊天原文，不推测对方的真实想法；需要什么就直接说清，不靠试探或冷处理；鼓励对方按自己的意愿回应。'
  );
}

export function createDraft(app) {
  const { h, set, nav, store, views, reply } = app,
    { button, muted, select, source } = app.ui;
  const DraftEditor = createDraftEditor(app);

  const copy = async (text, copied, failed) => {
    try {
      await navigator.clipboard.writeText(text);
      set({ status: copied });
    } catch {
      set({ status: failed });
    }
  };

  const setupGuide = (s, contact) =>
    h(
      'div',
      { className: 'rn-empty' },
      h('strong', null, '尚未配置模型，暂时不能生成 AI 草稿'),
      muted('未配置模型时不会调用模型，也不会推断对方的真实想法；可以先用「生成本地草稿」按本地规则拼出模板。'),
      h(
        'div',
        { className: 'rn-actions', style: { justifyContent: 'center' } },
        button('去设置选择模型', () => nav('settings', 'general'), { className: 'primary' }),
        button('复制提示词', () =>
          copy(replyPrompt(contact, s), '提示词已复制，可粘贴到 DSH 主对话使用。', '无法复制，请手动选中文字复制。')
        ),
        h(
          'details',
          null,
          h('summary', null, '查看如何配置'),
          h(
            'p',
            null,
            '设置 → 回复设置与模型授权 → 选择服务商与模型，保存后回到会话点「生成回复」。也可以把提示词粘贴到 DSH 主对话手动生成。'
          )
        )
      )
    );

  const Draft = ({ s, contact }) => {
    const versions = s.draftVersions || [],
      modelMissing = !s.provider || !s.model;
    return h(
      'div',
      { className: 'rn-session-draft' },
      h('strong', null, 'AI 草稿 · 未发送'),
      s.replyContextMessages && button('恢复最新对话', () => set({ replyContextMessages: null, status: '' })),
      versions.length > 0 &&
        h(
          'div',
          { className: 'rn-actions' },
          ...versions.map((version, i) =>
            button(version.label, () => set({ draft: version.text }), {
              key: i,
              'aria-pressed': s.draft === version.text
            })
          )
        ),
      !s.draft && modelMissing && setupGuide(s, contact),
      s.draft
        ? h(DraftEditor, { value: s.draft, onChange: e => set({ draft: e.target.value }) })
        : h(
            'p',
            { className: 'rn-session-draft-empty' },
            modelMissing
              ? '未配置模型：可先用「生成本地草稿」，或按上面的步骤配置模型。'
              : '生成的回复草稿会显示在这里。'
          ),
      h(views.ReplyFeedbackView, {
        contactId: contact.id,
        draft: s.draft,
        selfProfile: s.selfProfile,
        onChange: selfProfile => set({ selfProfile })
      }),
      s.draftSource && muted('来源：' + s.draftSource),
      s.draft && s.draftReason && h('p', { className: 'rn-session-draft-preview' }, s.draftReason),
      ...s.draftEvidence.map((item, i) =>
        h('div', { className: 'rn-message', key: i }, h('blockquote', null, item.quote), source(item.message))
      ),
      s.draft &&
        h(
          'div',
          { className: 'rn-actions' },
          ...REWRITES.map(([label, request]) =>
            button(label, () => reply.generate(true, request), { key: label, disabled: s.replyBusy })
          ),
          s.previousDraft && button('上一版', () => set({ draft: s.previousDraft, previousDraft: s.draft })),
          button(
            '复制草稿',
            () => copy(store.getSnapshot().draft, '草稿已复制，尚未发送。', '无法复制，请选中文字手动复制。'),
            { className: 'primary' }
          )
        )
    );
  };

  const Compose = ({ s }) => {
    const generateByShortcut = e => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.nativeEvent?.isComposing) return;
      e.preventDefault();
      const { replyBusy, provider, model, modelBusy } = store.getSnapshot();
      if (!replyBusy) reply.generate(Boolean(provider && model && !modelBusy));
    };
    return h(
      'section',
      { className: 'rn-session-pane rn-session-compose' },
      h('textarea', {
        value: s.intent,
        onChange: e => set({ intent: e.target.value }),
        maxLength: 500,
        placeholder: '写下你想表达的意思，可选补充真实意图与边界。（Ctrl/⌘ + Enter 生成）',
        rows: 2,
        'aria-label': '回复意图',
        onKeyDown: generateByShortcut
      }),
      h(
        'div',
        { className: 'rn-session-compose-tools' },
        select('场景', s.scenario, SCENARIOS, scenario => set({ scenario })),
        select('语气', s.tone, TONES, tone => set({ tone })),
        button('生成本地草稿', () => reply.generate(false), { disabled: s.replyBusy }),
        button(s.replyBusy ? '生成中…' : '生成回复', () => reply.generate(true), {
          className: 'primary',
          disabled: !s.provider || !s.model || s.replyBusy || s.modelBusy
        })
      )
    );
  };

  return { Draft, Compose };
}
