// 「记录与评分」：关系分析、每日历程、互动评分、打分依据、周/月复盘、记录列表与评分规则。
import { createDailyPage } from './daily.js';
import { createEvidencePage } from './evidence.js';
import { createMetricsPage } from './metrics.js';

export function createBehaviorPage(app) {
  const { React, h, E, views, store, set, nav } = app,
    { empty } = app.ui;
  const { useDailyState, DailyPage } = createDailyPage(app),
    { useEvidenceState, EvidencePage } = createEvidencePage(app),
    MetricsPage = createMetricsPage(app);

  return function BehaviorPage({ s, contact, tab }) {
    const timeline = React.useMemo(
      () =>
        contact
          ? E.analyzeDailyTimeline(contact.messages, contact.self, contact.target, contact.interactionCorrections || [])
          : null,
      [contact?.messages, contact?.self, contact?.target, contact?.interactionCorrections]
    );
    const conversation = React.useMemo(
      () => (contact ? E.analyzeConversation(contact.messages, contact.self, contact.target) : null),
      [contact?.messages, contact?.self, contact?.target]
    );
    const dailyState = useDailyState({ contact, timeline, behaviorDate: s.behaviorDate }),
      evidenceState = useEvidenceState();
    if (!contact) return empty();

    const onEvidence = ref => app.contacts.showEvidence(contact.id, ref),
      onOpenInsight = () => nav('behavior', 'insight');
    switch (tab) {
      case 'insight':
        return h(views.RelationshipInsightView, {
          contact,
          busy: s.affinityBusy === contact.id,
          progress: s.affinityProgress,
          error: s.affinityError,
          modelReady: Boolean(s.provider && s.model),
          onRun: () => app.affinity.run(contact.id),
          onCancel: app.affinity.cancel,
          onEvidence,
          onConfigure: () => nav('settings', 'general')
        });
      case 'review':
        return h(views.PeriodReviewView, {
          contact,
          preferences: s.reviewPreferences?.[contact.id] || {},
          onPreferencesChange: value =>
            set({ reviewPreferences: { ...(store.getSnapshot().reviewPreferences || {}), [contact.id]: value } }),
          onEvidence
        });
      case 'daily':
        return h(DailyPage, { s, contact, timeline, state: dailyState });
      case 'basis':
        return h(views.ScoringBasisView, {
          contact,
          date: s.behaviorDate || timeline.days.at(-1)?.date || '',
          onDateChange: value => set({ behaviorDate: value }),
          onOpenDaily: value => {
            set({ behaviorDate: value });
            nav('behavior', 'daily');
          },
          onOpenRules: () => nav('behavior', 'rules'),
          onOpenInsight
        });
      case 'rules':
        return h(views.ScoringRulesView, {
          onOpenInsight,
          onRegenerate: () => app.timeline.analyze(contact.id, { force: true })
        });
      case 'evidence':
        return h(EvidencePage, { evidence: conversation.evidence, state: evidenceState });
      default:
        return h(MetricsPage, {
          contact,
          conversation,
          overallIndex: E.analyzePeriodsCached(contact, 'all')[0]?.index ?? null
        });
    }
  };
}
