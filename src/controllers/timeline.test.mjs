import test from 'node:test';
import assert from 'node:assert/strict';
import { contactOf, createTestApp, deferred, message, mockHost, settle } from '../../test/support/app.mjs';
import { batchDays, SUMMARY_VERSION } from './timeline.js';

const DAY = [message('我', '你好', '2026-11-06 09:00'), message('对方', '我喜欢摄影', '2026-11-06 09:01')];
const reply = body => ({
  ok: true,
  days: body.days.map(({ date }) => ({ date, summary: '聊了摄影', activityReason: '说明', affinityContext: '线索' }))
});

const CHANGES = {
  none: contacts => contacts,
  messages: ([c]) => [{ ...c, messages: [...c.messages] }],
  corrections: ([c]) => [{ ...c, interactionCorrections: [] }],
  identity: ([c]) => [{ ...c, target: '另一人' }],
  delete: () => []
};
for (const [change, apply] of Object.entries(CHANGES))
  test('a summary is stored only if the chat is unchanged: ' + change, async t => {
    const app = createTestApp({ contacts: [contactOf(DAY)] }),
      gate = deferred();
    mockHost(t, async (_path, body) => {
      await gate.promise;
      return reply(body);
    });
    const running = app.timeline.analyze('c');
    await settle();
    app.set({ contacts: apply(app.store.getSnapshot().contacts) });
    gate.resolve();
    await running;
    const stored = app.store.getSnapshot().contacts[0]?.timelineAnalysis;
    assert.equal(Boolean(stored), change === 'none');
    if (stored) assert.equal(stored['2026-11-06#wechat'].version, SUMMARY_VERSION);
    assert.equal(app.store.getSnapshot().timelineAnalysisContact, '');
  });

test('only days without a current summary are requested, per channel', async t => {
  const calls = mockHost(t, (_path, body) => reply(body));
  const app = createTestApp({
    contacts: [
      contactOf([...DAY, message('对方', '在吗', '2026-11-06 10:00', { file: 'QQ.txt' })], {
        timelineAnalysis: { '2026-11-06#wechat': { version: SUMMARY_VERSION, summary: '已有' } }
      })
    ]
  });
  await app.timeline.analyze('c');
  assert.equal(calls.length, 1);
  assert.deepEqual(
    calls[0].body.days.map(day => day.transcript.map(row => row.text)),
    [['在吗']]
  );
  const { timelineAnalysis } = app.store.getSnapshot().contacts[0];
  assert.equal(timelineAnalysis['2026-11-06#wechat'].summary, '已有');
  assert.equal(timelineAnalysis['2026-11-06#qq'].summary, '聊了摄影');
});

test('undoing a manual message cancels its summary and leaves nothing marked as running', async t => {
  mockHost(t, () => new Promise(() => {}));
  const app = createTestApp({ contacts: [contactOf(DAY)], selectedId: 'c' });
  app.messages.add([{ sender: '对方', text: '晚安' }], '2026-11-06T22:00');
  await settle();
  assert.equal(app.store.getSnapshot().timelineAnalysisContact, 'c');
  app.messages.undo();
  const s = app.store.getSnapshot();
  assert.equal(s.contacts[0].messages.length, 2);
  assert.equal(s.timelineAnalysisContact, '', '不会一直显示“正在重算…”');
  assert.equal(s.undoMessageContact, null);
});

test('batches respect the day limit, and a day too large to send does not block the others', () => {
  const contact = { self: '我', target: '对方' },
    day = (date, size = 10) => ({ date, transcript: [{ sender: '我', text: 'x'.repeat(size) }] });
  const { batches, oversized } = batchDays(contact, [
    ...['01', '02', '03', '04', '05'].map(d => day('2026-11-' + d)),
    day('2026-11-06', 60000),
    day('2026-11-07', 23900)
  ]);
  assert.deepEqual(
    batches.map(batch => batch.map(d => d.date.slice(-2))),
    [['01', '02', '03', '04'], ['05'], ['07']]
  );
  assert.deepEqual(
    oversized.map(d => d.date),
    ['2026-11-06']
  );
});
