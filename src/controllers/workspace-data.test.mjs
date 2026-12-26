import test from 'node:test';
import assert from 'node:assert/strict';
import { contactOf, createTestApp, message } from '../../test/support/app.mjs';
import { persistableState } from '../state/persistence.js';
import { buildBackup } from '../state/backup.js';
import { createWorkspaceStore } from '../state/store.js';

const person = extra => contactOf([message('对方', '你好', '2026-02-25 12:00:00')], extra);
const asFile = record => new File([JSON.stringify(record)], 'backup.json', { type: 'application/json' });
/** 导出 source 的状态并恢复到 target。 */
const transfer = async (source, target, options) => {
  const record = await buildBackup(source.store.getSnapshot(), options);
  await target.data.restore(await target.data.readBackup(asFile(record)));
  return target.store.getSnapshot();
};

test('feedback, lifecycle, preferences and drafts survive a restore; sharing authorization does not', async () => {
  const contact = person({
    topicFeedback: [{ suggestionId: 'topic-a', status: 'discussed', at: 1 }],
    profileSummary: [{ uid: 'f', field: 'followup', value: '已处理事项', status: 'completed' }],
    timelineAnalysis: { '2026-02-25#wechat': { summary: '聊花' } }
  });
  const source = createTestApp({
    contacts: [contact],
    selectedId: 'c',
    sharedContactId: 'c',
    shareScope: { since: '2026-01-01', until: '2026-12-31', limit: 30 },
    reviewPreferences: { c: { period: 'month', anchor: '2026-11-01' } },
    selfProfile: { plans: [{ text: '旅行', when: '周末', planState: 'cancelled' }] },
    draft: '草稿',
    drafts: { c: { draft: '保存草稿' } },
    goals: [{ id: 'g', title: '买花', contactId: 'c' }],
    displayFontSize: 17,
    photoFit: 'contain'
  });
  const restored = await transfer(source, createTestApp());
  assert.deepEqual(restored.contacts[0].topicFeedback, contact.topicFeedback);
  assert.equal(restored.contacts[0].profileSummary[0].status, 'completed');
  assert.deepEqual(restored.contacts[0].timelineAnalysis, contact.timelineAnalysis);
  assert.equal(restored.selfProfile.plans[0].planState, 'cancelled');
  assert.equal(restored.selfProfile.plans[0].when, '周末');
  assert.equal(restored.shareScope.limit, 30);
  assert.equal(restored.reviewPreferences.c.period, 'month');
  assert.equal(restored.sharedContactId, '');
  assert.equal(restored.draft, '草稿');
  assert.equal(restored.drafts.c.draft, '保存草稿');
  assert.equal(restored.goals[0].title, '买花');
  assert.equal(restored.displayFontSize, 17);
  assert.equal(restored.photoFit, 'contain');
});

test('restoring an older backup resets omitted fields, and can itself be undone', async () => {
  const contact = person(),
    app = createTestApp({
      contacts: [contact],
      selectedId: 'c',
      draftVersions: [{ text: '旧候选' }],
      previousDraft: '旧版',
      drafts: { c: { draft: '旧稿' } },
      undoImportContacts: [contact],
      undoMessageContact: contact,
      replyContextMessages: contact.messages
    }),
    defaults = createWorkspaceStore().getSnapshot();
  await app.data.restore(
    await app.data.readBackup(
      asFile({ format: 'relationship-notes-backup', version: 1, state: { contacts: [], goals: [] } })
    )
  );
  const restored = app.store.getSnapshot();
  for (const key of ['draftVersions', 'previousDraft', 'drafts']) assert.deepEqual(restored[key], defaults[key], key);
  for (const key of ['undoImportContacts', 'undoMessageContact', 'replyContextMessages'])
    assert.equal(restored[key], null, key);
  assert.equal(restored.selectedId, '');
  app.data.undoRestore();
  assert.equal(app.store.getSnapshot().contacts[0].id, 'c');
  assert.equal(app.store.getSnapshot().drafts.c.draft, '旧稿');
});

test('an invalid backup is rejected before anything is replaced', async () => {
  const app = createTestApp({ contacts: [person()] });
  await assert.rejects(app.data.readBackup(new File(['{'], 'x.json')));
  await assert.rejects(
    app.data.readBackup(asFile({ format: 'other', version: 1, state: { contacts: [], goals: [] } })),
    /完整项目备份/
  );
  assert.equal(app.store.getSnapshot().contacts.length, 1);
});

test('clearing removes everything saved about contacts but keeps the user’s own profile and display settings', async () => {
  const app = createTestApp({
    contacts: [person()],
    selectedId: 'c',
    drafts: { c: { draft: '草稿' } },
    draftVersions: [{ text: '候选' }],
    previousDraft: '上一版',
    importHistory: [{ name: 'a.txt', at: 1, added: 1 }],
    reviewPreferences: { c: { period: 'month' } },
    shareScope: { limit: 30 },
    undoImportContacts: [person()],
    undoRestore: { contacts: [person()] },
    undoMessageContact: person(),
    replyContextMessages: person().messages,
    persistenceExtensions: { future: '对方的旧数据' },
    selfProfile: { interests: ['摄影'] },
    displayFontSize: 17,
    provider: 'p',
    model: 'm'
  });
  await app.data.clear();
  const s = app.store.getSnapshot();
  assert.equal(app.persistence.cleared, 1);
  const { undoData, ...rest } = s;
  assert.doesNotMatch(JSON.stringify(rest), /对方|草稿|候选|上一版|a\.txt|"c"/, '清除后不残留联系人数据');
  assert.doesNotMatch(JSON.stringify(persistableState(s)), /对方/, '之后自动保存也不会写回');
  assert.deepEqual(s.selfProfile, { interests: ['摄影'] });
  assert.equal(s.displayFontSize, 17);
  assert.equal(s.provider + '/' + s.model, 'p/m');
  assert.equal(undoData.contacts.length, 1);
  app.data.undoClear();
  assert.equal(app.store.getSnapshot().contacts.length, 1);
  assert.equal(app.store.getSnapshot().drafts.c.draft, '草稿');
});
