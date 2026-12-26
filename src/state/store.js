import { resolveNavigation } from './navigation.js';

/** 工作区状态。getSnapshot 返回不可变快照：一律用 set 换新对象，不原地改写。 */
export function createWorkspaceStore(initial = {}) {
  let value = {
    feature: 'profile',
    tab: 'basic',
    contacts: [],
    selectedId: '',
    pending: null,
    importName: '',
    importError: '',
    importBusy: false,
    self: '',
    target: '',
    scenario: 'continue',
    tone: 'gentle',
    intent: '',
    draft: '',
    draftReason: '',
    draftSource: '',
    draftEvidence: [],
    exchangeSent: '',
    exchangeReply: '',
    status: '',
    modelBusy: false,
    models: [],
    provider: '',
    model: '',
    modelError: '',
    mediaAnalysis: {},
    goals: [],
    ...initial
  };
  const listeners = new Set();
  return {
    getSnapshot: () => value,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    set(change) {
      value = { ...value, ...(typeof change === 'function' ? change(value) : change) };
      for (const fn of listeners) fn();
    },
    navigate(feature, tab) {
      const n = resolveNavigation(feature, tab);
      value = { ...value, feature: n.item.id, tab: n.tab };
      for (const fn of listeners) fn();
    }
  };
}
