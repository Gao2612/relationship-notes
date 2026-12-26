// 右栏：会话展示图片、可能解释、话题建议、今日概况与补录入口。
import { createRecord } from './record.js';

const NO_DAYS = { days: [] };

export function createTools(app, { saveImage, imageInput }) {
  const { React, h, E, nav, views, autoAnalysis } = app,
    { button } = app.ui;
  const { Exchange, ManualEntry } = createRecord(app);

  const Photo = ({ s, contact }) => {
    const input = React.useRef(null),
      photo = contact.sessionPhoto || '',
      pick = () => input.current?.click();
    return h(
      'div',
      {
        className: 'rn-session-photo',
        role: 'button',
        tabIndex: 0,
        'aria-label': photo ? '点击更换会话展示图片' : '选择会话展示图片',
        onClick: pick,
        onKeyDown: e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            pick();
          }
        }
      },
      photo
        ? h('img', { src: photo, alt: '会话展示图片', style: { objectFit: s.photoFit || 'cover' } })
        : h(
            'div',
            { className: 'rn-session-photo-empty' },
            h('span', { 'aria-hidden': true }, '▧'),
            h('span', null, '选择一张图片作为会话展示'),
            button('选择图片', e => {
              e.stopPropagation();
              pick();
            })
          ),
      imageInput({
        ref: input,
        'aria-label': '选择会话展示图片',
        onClick: e => e.stopPropagation(),
        onFile: file =>
          saveImage(contact.id, 'sessionPhoto', file, {
            failed: '图片读取失败，请重新选择。',
            saved: '展示图片已更新。'
          })
      })
    );
  };

  const DayStat = ({ contact }) => {
    // 大联系人在后台分析完成前先不统计，避免阻塞聊天栏。
    const { days } = E.isAnalysisReady(contact)
        ? E.analyzeDailyTimeline(contact.messages, contact.self, contact.target, contact.interactionCorrections || [])
        : NO_DAYS,
      last = days.at(-1),
      score = days.findLast(day => day.affinityScore !== null)?.affinityScore;
    return h(
      'div',
      { className: 'rn-session-stat' },
      h('strong', null, `${last?.messages.length ?? 0} 条消息`),
      h(
        'small',
        null,
        [
          last ? `${last.date.slice(5)} · 活跃 ${last.activityScore}` : '暂无带日期的记录',
          `关系指数 ${score ?? '—'}`
        ].join(' · ')
      )
    );
  };

  return function Tools({ s, contact, avatarInputs }) {
    const [recordOpen, setRecordOpen] = React.useState(false);
    const suggestions = React.useMemo(
      () => E.suggestNextSteps({ ...contact, selfProfile: s.selfProfile }),
      [contact.messages, contact.profileSummary, contact.topicFeedback, s.selfProfile]
    );
    const onEvidence = ref => app.contacts.showEvidence(contact.id, ref),
      openSettings = () => nav('settings', 'general'),
      recomputing = s.timelineAnalysisContact === contact.id;
    return h(
      'aside',
      { className: 'rn-session-right', style: { gridArea: 'right', display: 'grid', minWidth: 0 } },
      h(Photo, { s, contact }),
      h(
        'section',
        { className: 'rn-session-pane rn-session-tools' },
        h('h3', null, '沟通工具'),
        h(views.InterpretationView, {
          contact,
          s,
          onPause: autoAnalysis.pause,
          onResume: autoAnalysis.resume,
          onOpenSettings: openSettings,
          onEvidence
        }),
        h(views.TopicSuggestionsView, {
          result: suggestions,
          onFeedback: (item, status) =>
            app.contacts.update(contact.id, current => E.recordTopicFeedback(current, item, status)),
          onEvidence
        }),
        h(DayStat, { contact }),
        h(
          'div',
          { className: 'rn-session-tool-buttons' },
          button(recordOpen ? '收起回复记录' : '记录本轮回复', () => setRecordOpen(!recordOpen)),
          button(recomputing ? '正在重算…' : '重算评分', () => app.timeline.analyze(contact.id, { force: true }), {
            disabled: recomputing
          }),
          button('模型设置', openSettings)
        ),
        avatarInputs,
        recordOpen && h(Exchange, { s, onSaved: () => setRecordOpen(false) })
      ),
      h(ManualEntry, { s, contact }),
      s.status && h('p', { className: 'rn-session-status', role: 'status' }, s.status)
    );
  };
}
