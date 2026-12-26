/** 没有联系人时的三步引导。 */
export function createStartGuide(app) {
  const { h, nav } = app,
    { button, muted } = app.ui;
  return function StartGuide() {
    const steps = [
      [
        '导入聊天',
        '从微信 / QQ 导出文件选择，或粘贴 TXT / JSON 文本。',
        () => nav('import', 'file'),
        '导入聊天',
        'primary'
      ],
      [
        '确认身份',
        '指定哪位是你、哪位是联系人；只有双方消息进入分析。',
        () => nav('import', 'identity'),
        '确认身份',
        ''
      ],
      [
        '查看评分与时间线',
        '完成后查看互动评分、每日历程与可行动线索。',
        () => nav('behavior', 'metrics'),
        '查看评分与时间线',
        ''
      ]
    ];
    return h(
      'section',
      { className: 'rn-empty', 'aria-label': '三步开始' },
      h('h2', null, '三步开始'),
      muted('还没有聊天记录。按下面三步完成首次配置，所有数据只保存在本机。'),
      h(
        'ol',
        {
          className: 'rn-onboarding-steps',
          style: { display: 'grid', gap: 12, margin: '16px 0', paddingLeft: 20, textAlign: 'left' }
        },
        ...steps.map(([title, body, action, label, className]) =>
          h('li', { key: title }, h('strong', null, title), muted(body), button(label, action, { className }))
        )
      ),
      h(
        'div',
        { className: 'rn-actions', style: { justifyContent: 'center' } },
        button('载入内置示例聊天（虚构）', () => app.importer.loadSample())
      ),
      muted('示例联系人会带「虚构示例」标记，不参与自动分析；随时可以在设置里删除。')
    );
  };
}
