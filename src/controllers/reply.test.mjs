import test from 'node:test';
import assert from 'node:assert/strict';
import { contactOf, createTestApp, deferred, message, mockHost, settle } from '../../test/support/app.mjs';

const READY = {
  provider: 'p',
  model: 'm',
  contacts: [contactOf([message('对方', '周末去爬山吗？', '2026-11-06 09:00')])],
  selectedId: 'c'
};

test('three candidates are requested in turn and shown as they arrive', async t => {
  const calls = mockHost(t, (_path, body) => ({ ok: true, draft: '草稿-' + body.tone })),
    app = createTestApp({ ...READY, draft: '旧稿' });
  await app.reply.generate(true);
  const s = app.store.getSnapshot();
  assert.deepEqual(
    calls.map(call => call.body.tone),
    ['gentle', 'concise', 'direct']
  );
  assert.equal(s.draft, '草稿-gentle');
  assert.equal(s.draftVersions.length, 3);
  assert.equal(s.previousDraft, '旧稿');
  assert.equal(s.replyBusy, false);
});

test('switching contacts discards a running reply and restores each contact’s own draft', async t => {
  const gate = deferred();
  mockHost(t, async () => {
    await gate.promise;
    return { ok: true, draft: '迟到的草稿' };
  });
  const app = createTestApp({
    ...READY,
    contacts: [...READY.contacts, contactOf([message('小李', '在吗')], { id: 'd', target: '小李' })],
    draft: '给对方的草稿'
  });
  const running = app.reply.generate(true);
  await settle();
  app.contacts.choose('d');
  gate.resolve();
  await running;
  assert.equal(app.store.getSnapshot().draft, '');
  app.contacts.choose('c');
  assert.equal(app.store.getSnapshot().draft, '给对方的草稿');
});

test('stopping keeps the existing draft; a host error is shown as a failure', async t => {
  let respond = () => new Promise(() => {});
  mockHost(t, () => respond());
  const app = createTestApp({ ...READY, draft: '现有草稿' });
  void app.reply.generate(true);
  await settle();
  assert.equal(app.store.getSnapshot().replyBusy, true);
  app.reply.stop();
  assert.equal(app.store.getSnapshot().replyBusy, false);
  assert.equal(app.store.getSnapshot().draft, '现有草稿');
  respond = () => ({ status: 502, ok: false, error: '上游失败' });
  await app.reply.generate(true);
  assert.equal(app.store.getSnapshot().status, '生成失败：上游失败');
  assert.equal(app.store.getSnapshot().draft, '现有草稿');
});

test('without a model only local templates are used and nothing is requested', async t => {
  const calls = mockHost(t, () => ({ ok: true })),
    app = createTestApp({ ...READY, provider: '', model: '' });
  await app.reply.generate(false);
  assert.equal(calls.length, 0);
  assert.equal(app.store.getSnapshot().draftSource, '本地草稿');
  assert.equal(app.store.getSnapshot().draftVersions.length, 3);
});
