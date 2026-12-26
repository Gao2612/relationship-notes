import test from 'node:test';
import assert from 'node:assert/strict';
import { contactOf, createTestApp, deferred, message, mockHost, settle } from '../../test/support/app.mjs';
import { batchMessages } from './profile.js';

const FACT = { field: 'interests', value: '喜欢做饭', id: 0, quote: '我喜欢做饭' };

for (const [name, change] of Object.entries({
  'the user switched contacts': () => ({ selectedId: 'other' }),
  'the messages changed': s => ({
    contacts: s.contacts.map(c => ({ ...c, messages: [...c.messages, message('对方', '新的资料')] }))
  })
}))
  test('a profile response is ignored after ' + name, async t => {
    const app = createTestApp({ contacts: [contactOf([message('对方', '我喜欢做饭')])], selectedId: 'c' }),
      stop = app.contacts.watchSelection(),
      gate = deferred();
    t.after(stop);
    mockHost(t, async () => {
      await gate.promise;
      return { ok: true, facts: [FACT] };
    });
    const running = app.profile.analyze(app.contacts.selected());
    await settle();
    app.set(change(app.store.getSnapshot()));
    gate.resolve();
    await running;
    const s = app.store.getSnapshot();
    assert.equal(s.contacts[0].facts, undefined);
    assert.equal(s.contacts[0].profileSummary, undefined);
    assert.equal(s.profileBusy, false);
    assert.doesNotMatch(s.status, /已整理|已更新/);
  });

test('extracted facts are summarised into the profile with their source message', async t => {
  const calls = mockHost(t, () => ({ ok: true, facts: [FACT, { ...FACT, quote: '原文里没有的话' }] })),
    app = createTestApp({ contacts: [contactOf([message('对方', '我喜欢做饭')])], selectedId: 'c' });
  await app.profile.analyze(app.contacts.selected());
  assert.deepEqual(
    calls.map(call => call.body.mode ?? 'extract'),
    ['extract', 'summary']
  );
  const [contact] = app.store.getSnapshot().contacts;
  assert.equal(contact.facts.length, 1, '引用对不上原文的资料被丢弃');
  assert.equal(contact.profileSummary[0].quote, '我喜欢做饭');
  assert.equal(app.store.getSnapshot().status, '联系人档案已更新。');
});

test('only the contact’s own text is sent, and ids keep pointing at the original messages', () => {
  const contact = contactOf([
    message('我', '你好'),
    message('对方', '【图片】'),
    message('对方', '我喜欢做饭'),
    message('对方', 'x'.repeat(5000))
  ]);
  const rows = batchMessages(contact).flat();
  assert.deepEqual(
    rows.map(row => row.id),
    [2, 3]
  );
  assert.equal(rows[1].text.length, 2000);
});
