import test from 'node:test';
import assert from 'node:assert/strict';
import { contactOf, createTestApp, message, mockHost } from '../../test/support/app.mjs';
import { parseManualText } from './manual-messages.js';

const contact = { self: '阿远', target: '小禾' };

test('lines are split only when every line names a known speaker', () => {
  assert.deepEqual(parseManualText('我：在吗\n小禾: 在的\n对方：怎么了', contact, '小禾'), [
    { sender: '阿远', text: '在吗' },
    { sender: '小禾', text: '在的' },
    { sender: '小禾', text: '怎么了' }
  ]);
  assert.deepEqual(parseManualText('时间：八点\n地点：老地方', contact, '小禾'), [
    { sender: '小禾', text: '时间：八点\n地点：老地方' }
  ]);
  assert.deepEqual(parseManualText(' 我：一句话 ', contact, '小禾'), [{ sender: '小禾', text: '我：一句话' }]);
});

test('an exchange is recorded only when both sides are filled in', t => {
  mockHost(t, () => new Promise(() => {}));
  const app = createTestApp({ contacts: [contactOf([message('对方', '在吗', '2026-11-06 09:00')])], selectedId: 'c' });
  app.set({ exchangeSent: '我也喜欢摄影' });
  assert.equal(app.messages.recordExchange(), false);
  assert.equal(app.contacts.selected().messages.length, 1);
  app.set({ exchangeReply: '周末一起拍照吗？' });
  assert.equal(app.messages.recordExchange(), true);
  const s = app.store.getSnapshot();
  assert.deepEqual(
    s.contacts[0].messages.slice(1).map(m => [m.sender, m.text, m.source]),
    [
      ['我', '我也喜欢摄影', 'manual'],
      ['对方', '周末一起拍照吗？', 'manual']
    ]
  );
  assert.equal(s.contacts[0].pairCount, 3);
  assert.equal(s.exchangeReply, '');
  assert.ok(s.draft);
});
