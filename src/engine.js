// 纯函数门面：界面与控制器通过它取用分析、档案、回复等逻辑。
// 插件启动时 createAnalysisOffload(E) 会把耗时的整段分析换成“先查 Worker 缓存”的同名函数，
// 所以界面代码必须用传入的 E，而不是直接 import 分析模块。
export * from './chat/message-identity.js';
export * from './chat/channels.js';
export * from './chat/parse-chat.js';
export * from './chat/wechat-export.js';
export * from './chat/facts.js';
export * from './chat/contacts.js';
export * from './chat/auto-import.js';

export * from './analysis/interaction-context.js';
export * from './analysis/interaction-corrections.js';
export * from './analysis/interaction-metrics.js';
export * from './analysis/daily-timeline.js';
export * from './analysis/conversation.js';
export * from './analysis/period-review.js';
export * from './analysis/affinity/index.js';
export { engagementSignals } from './analysis/interaction-signals.js';
export { createAnalysisOffload } from './analysis/offload.js';

export * from './profile/profile-lifecycle.js';
export * from './profile/self-profile.js';
export * from './profile/relation-stage.js';
export * from './profile/share-scope.js';
export * from './profile/bridge-snapshot.js';

export * from './reply/reply-payload.js';
export * from './reply/local-draft.js';
export * from './reply/reply-feedback.js';
export * from './reply/suggestions.js';
export * from './reply/topic-feedback.js';
export * from './reply/auto-analysis.js';

export * from './state/navigation.js';
export * from './state/store.js';
export * from './state/persistence-schema.js';
