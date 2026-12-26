// 「聊天导入」页：选择文件 → 确认双方身份 → 导入结果。
import { SUMMARY_VERSION } from '../controllers/timeline.js';

export function createImportPage(app) {
  const { h, E, set, nav, importer } = app,
    { box, button, muted, select, empty, progressBar } = app.ui;

  function TimelineCard({ s, contact }) {
    // 有记录日期数由 E.timelineDayCount 计算并缓存；大联系人在后台算完前先显示统计中。
    if (!E.isAnalysisReady(contact))
      return box('AI 聊天分析', muted('正在后台统计有记录的日期（' + contact.messages.length + ' 条消息）…'));
    const total = E.timelineDayCount(
        contact.messages,
        contact.self,
        contact.target,
        contact.interactionCorrections || []
      ),
      count = Object.values(contact.timelineAnalysis || {}).filter(day => day?.version === SUMMARY_VERSION).length,
      busy = s.timelineAnalysisContact === contact.id;
    return box(
      'AI 聊天分析',
      muted(
        busy
          ? s.timelineAnalysisProgress || '正在分析…'
          : count
            ? `已分析 ${count} / ${total} 个有记录日期。`
            : '分析全部有记录日期。'
      ),
      busy &&
        progressBar(
          s.timelineAnalysisDone,
          s.timelineAnalysisTotal,
          '日期分析进度',
          s.timelineAnalysisTotal ? ` · ${Number(s.timelineAnalysisDone) || 0}/${s.timelineAnalysisTotal} 个日期` : ''
        ),
      button(
        busy ? '正在分析…' : count >= total ? '重新生成全部日期总结' : count ? '继续分析日期' : '开始 AI 分析',
        () => app.timeline.analyze(contact.id, { force: count >= total }),
        { className: 'primary', disabled: busy }
      )
    );
  }

  return function ImportPage({ s, contact, tab }) {
    const senders = s.pending ? [...new Set(s.pending.messages.map(m => m.sender))] : [];
    if (!s.persistenceReady) return box('正在加载联系人…');
    if (tab === 'result')
      return contact
        ? h(
            'div',
            null,
            box(
              '导入完成',
              h('h3', null, contact.target + (contact.isSample ? ' · 虚构示例' : '')),
              h('p', null, `新增 ${s.lastImportResult?.added || 0} 条 · 共 ${contact.messages.length} 条消息`),
              s.lastImportResult?.dates?.length > 0 &&
                h('p', null, `本次记录日期：${s.lastImportResult.dates[0]} 至 ${s.lastImportResult.dates.at(-1)}`),
              h(
                'div',
                { className: 'rn-actions' },
                button('查看联系人档案', () => nav('profile', 'basic'), { className: 'primary' }),
                button('查看行为记录', () => nav('behavior', 'metrics')),
                button('继续导入', () => nav('import', 'file'))
              )
            ),
            h(TimelineCard, { s, contact })
          )
        : empty();
    if (tab === 'identity')
      return s.pending
        ? box(
            '确认聊天双方',
            h('p', null, `${s.importName} · ${s.pending.messages.length} 条记录 · ${senders.length} 位发言人`),
            h(
              'p',
              { className: 'rn-muted' },
              `媒体附件：${s.pending.mediaCount || 0} 项，仅保留占位，不导入媒体文件。`
            ),
            h(
              'div',
              { className: 'rn-form rn-identity' },
              select('哪位是你？', s.self, [['', '请选择'], ...senders.map(v => [v, v])], self =>
                set(self && self === s.target ? { self, target: s.self } : { self })
              ),
              button('⇄ 交换', () => set({ self: s.target, target: s.self }), {
                disabled: !s.self && !s.target,
                'aria-label': '交换双方身份',
                title: '交换双方身份'
              }),
              select('哪位是联系人？', s.target, [['', '请选择'], ...senders.map(v => [v, v])], target =>
                set(target && target === s.self ? { target, self: s.target } : { target })
              )
            ),
            senders.length > 2 && muted('检测到多位发言人：只有你选定的两位之间的消息会进入分析。'),
            h(
              'div',
              { className: 'rn-actions' },
              button('确认并导入', importer.commit, {
                className: 'primary',
                disabled: !E.identityReady(s.pending, s.self, s.target)
              }),
              button('重新选择文件', () => nav('import', 'file'))
            )
          )
        : box(
            '尚未选择文件',
            muted('先上传聊天文件，再确认双方身份。'),
            button('选择聊天文件', () => nav('import', 'file'))
          );
    const onDrag = (e, on) => {
      e.preventDefault();
      e.currentTarget.classList.toggle('rn-drag', on);
    };
    return box(
      '导入聊天记录',
      h(
        'div',
        {
          className: 'rn-upload',
          onDragOver: e => onDrag(e, true),
          onDragEnter: e => onDrag(e, true),
          onDragLeave: e => onDrag(e, false),
          onDrop: e => {
            onDrag(e, false);
            if (s.importBusy) return;
            const file = e.dataTransfer?.files?.[0];
            if (file) importer.importFile(file);
          }
        },
        h('span', { style: { fontSize: 28 }, 'aria-hidden': true }, '↥'),
        h('strong', null, '拖入或选择单个聊天文件'),
        muted('支持微信 JSON、HTML、PDF，以及 QQ / 微信 TXT。文件只在本机读取。'),
        h('input', {
          type: 'file',
          accept: '.json,.html,.pdf,.txt,.bak',
          'aria-label': '选择聊天文件',
          onChange: e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            importer.importFile(file);
          }
        }),
        button(
          s.importBusy ? '正在读取…' : '选择聊天文件',
          e => {
            const input = e.currentTarget.parentElement.querySelector('input[type=file]');
            input?.click();
          },
          { className: 'primary', disabled: s.importBusy }
        )
      ),
      h(
        'details',
        { className: 'rn-paste-import' },
        h('summary', null, '粘贴聊天记录'),
        h('textarea', {
          'aria-label': '粘贴 TXT 或 JSON 聊天记录',
          style: { width: '100%', minHeight: 120 },
          placeholder: '粘贴 TXT 或 JSON 聊天记录'
        }),
        button(
          '读取粘贴内容',
          e => {
            importer.importText(e.currentTarget.parentElement.querySelector('textarea').value);
          },
          { disabled: s.importBusy }
        )
      ),
      h(
        'p',
        { role: 'status', className: 'rn-status' + (s.importError ? ' rn-error' : '') },
        s.importError || (s.importBusy ? '正在读取…' : '')
      )
    );
  };
}
