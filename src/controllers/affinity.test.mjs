import test from 'node:test';
import assert from 'node:assert/strict';
import { contactOf, createTestApp, message, mockHost, settle } from '../../test/support/app.mjs';

const WEEKS = ['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26'];
const chat = () =>
  contactOf(
    WEEKS.flatMap(day =>
      Array.from({ length: 6 }, (_, i) => [
        message('我', '今天过得怎么样？' + i, `${day} 1${i}:00`),
        message('对方', '挺好的，我今天去跑步了，你呢？' + i, `${day} 1${i}:05`)
      ]).flat()
    )
  );

test('two failed weeks in a row stop the run with one explanation', async t => {
  const calls = mockHost(t, () => ({ status: 502, ok: false, error: '额度不足。' })),
    app = createTestApp({ contacts: [chat()], selectedId: 'c' });
  await app.affinity.run('c');
  assert.equal(calls.length, 2);
  const s = app.store.getSnapshot();
  assert.match(s.affinityError, /连续 2 周分析失败，已停止：额度不足。请检查/);
  assert.equal(s.affinityBusy, '');
});

test('a cancelled run cannot clear the busy state of the run started after it', async t => {
  mockHost(
    t,
    (_path, _body, { signal }) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  );
  const app = createTestApp({ contacts: [chat()], selectedId: 'c' });
  const first = app.affinity.run('c');
  await settle();
  app.affinity.cancel();
  void app.affinity.run('c');
  await first;
  await settle();
  assert.equal(app.store.getSnapshot().affinityBusy, 'c');
  assert.equal(app.store.getSnapshot().affinityError, '');
  app.affinity.cancel();
  assert.equal(app.store.getSnapshot().affinityBusy, '');
});
