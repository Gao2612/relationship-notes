// 联系人选择、单个联系人的更新，以及随联系人切换保存 / 恢复的草稿。

/** 草稿区的初始值；切换联系人、导入新聊天后使用。 */
export const emptyDraft = () => ({
  draft: '',
  draftReason: '',
  draftSource: '',
  draftEvidence: [],
  draftVersions: [],
  previousDraft: '',
  exchangeSent: '',
  exchangeReply: '',
  status: '',
  replyBusy: false
});

/** 离开联系人时需要保留的草稿字段。 */
export const draftOf = s => ({
  draft: s.draft,
  draftReason: s.draftReason,
  draftSource: s.draftSource,
  draftEvidence: s.draftEvidence,
  draftVersions: s.draftVersions,
  previousDraft: s.previousDraft
});

/** 各联系人的草稿，已并入当前联系人正在编辑的内容。 */
export const draftsWithCurrent = s => ({
  ...(s.drafts || {}),
  ...(s.selectedId ? { [s.selectedId]: draftOf(s) } : {})
});

export function createContactsController(app) {
  const { store, set } = app;
  const find = id => store.getSnapshot().contacts.find(contact => contact.id === id);
  const selected = (s = store.getSnapshot()) => s.contacts.find(contact => contact.id === s.selectedId);

  /** 用 transform 换掉一个联系人；extra 为同一次更新里的其他字段。 */
  const update = (id, transform, extra) =>
    set({
      contacts: store.getSnapshot().contacts.map(contact => (contact.id === id ? transform(contact) : contact)),
      ...extra
    });

  const choose = selectedId => {
    const s = store.getSnapshot();
    if (selectedId === s.selectedId) return;
    app.reply.cancel();
    const drafts = draftsWithCurrent(s);
    set({
      selectedId,
      drafts,
      evidenceContext: null,
      sharedContactId: '',
      replyContextMessages: null,
      ...emptyDraft(),
      ...(drafts[selectedId] || {})
    });
  };

  /** 打开“原文上下文”。引用资料时改用资料自带的来源定位。 */
  const showEvidence = (contactId, reference) => {
    const fact = reference.factId && (find(contactId)?.profileSummary || []).find(f => f.uid === reference.factId);
    set({
      evidenceContext: {
        contactId,
        reference: fact
          ? {
              ...reference,
              sourceMessageIds: fact.sourceMessageIds,
              message: fact.message,
              quote: fact.quote || reference.quote
            }
          : reference
      }
    });
  };

  /** 当前联系人、其消息或本人档案变化时，进行中的回复与资料整理都已过期。 */
  const watchSelection = () => {
    const snapshot = () => {
      const s = store.getSnapshot();
      return [s.selectedId, selected(s)?.messages, s.selfProfile];
    };
    let previous = snapshot();
    return store.subscribe(() => {
      const current = snapshot();
      if (current.every((value, index) => value === previous[index])) return;
      previous = current;
      app.reply.cancel();
      app.profile.cancel();
      const s = store.getSnapshot();
      if (s.replyBusy || s.profileBusy) set({ replyBusy: false, profileBusy: false });
    });
  };

  return { find, selected, update, choose, showEvidence, watchSelection };
}
