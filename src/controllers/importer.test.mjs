import test from 'node:test';
import assert from 'node:assert/strict';
import { contactOf, createTestApp, message, mockHost } from '../../test/support/app.mjs';

const file = (name, text) => new File([text], name);
const state = app => app.store.getSnapshot();

test('identity is preselected only for a reliable two-person split', async () => {
  const app = createTestApp();
  await app.importer.importFile(file('a.txt', '我: 你好\n小禾: 在吗'));
  assert.deepEqual([state(app).self, state(app).target], ['我', '小禾']);
  assert.equal(state(app).tab, 'identity');
  await app.importer.importFile(file('b.txt', '我: 你好\n小禾: 在吗\n小林: 在'));
  assert.deepEqual([state(app).self, state(app).target], ['', ''], '多人聊天由用户手动选择');
  await app.importer.importFile(file('c.txt', '阿远: 你好\n小禾: 在吗'));
  assert.deepEqual([state(app).self, state(app).target], ['', '']);
  // 以前导入时用过的本人昵称也算可靠。
  app.set({ contacts: [contactOf([message('阿远', '嗨')], { self: '阿远' })] });
  await app.importer.importFile(file('c.txt', '阿远: 你好\n小禾: 在吗'));
  assert.deepEqual([state(app).self, state(app).target], ['阿远', '小禾']);
});

test('unreadable files explain what is wrong and keep the current contacts', async () => {
  const app = createTestApp({ contacts: [contactOf([message('对方', '嗨')])] });
  for (const [input, expected] of [
    [file('x.bak', 'x'), /QQ 加密备份/],
    [file('x.csv', 'x'), /无法识别此文件格式/],
    [new File([new Uint8Array([255, 254])], 'x.json'), /不是有效的 UTF-8/],
    [file('x.txt', '没有发言人'), /第 1 行无法识别发言人/],
    [file('empty.txt', ' '), /没有找到可识别的聊天记录/],
    [file('x.json', '{'), /JSON 文件内容不完整/],
    [file('y.json', '{"messages":[],"extra":1}'), /JSON 结构无法识别/]
  ]) {
    await app.importer.importFile(input);
    assert.match(state(app).importError, expected, input.name);
    assert.equal(state(app).importBusy, false);
    assert.equal(state(app).contacts.length, 1);
  }
});

test('a newer selection, or clearing the data, wins over a file still being read', async () => {
  const app = createTestApp();
  const slow = app.importer.importFile(file('old.txt', '我: 旧\n小禾: 旧'));
  const fast = app.importer.importFile(file('new.txt', '我: 新\n小禾: 新'));
  await Promise.all([slow, fast]);
  assert.equal(state(app).pending.messages[0].file, 'new.txt');
  app.set({ pending: null });
  const reading = app.importer.importFile(file('late.txt', '我: 晚\n小禾: 晚'));
  app.importer.invalidate();
  await reading;
  assert.equal(state(app).pending, null);
});

test('importing the same person again adds only new messages and can be undone', async t => {
  mockHost(t, () => ({ status: 503, ok: false }));
  const app = createTestApp();
  const load = async text => {
    await app.importer.importFile(file('a.txt', text));
    app.importer.commit();
  };
  await load('2026-11-06 09:00 我: 你好\n2026-11-06 09:01 小禾: 我喜欢摄影');
  await load('2026-11-06 09:00 我: 你好\n2026-11-06 09:01 小禾: 我喜欢摄影\n2026-11-07 09:00 小禾: 早');
  assert.equal(state(app).contacts.length, 1);
  assert.equal(state(app).contacts[0].messages.length, 3);
  assert.deepEqual(state(app).lastImportResult.added, 1);
  assert.equal(state(app).importHistory.length, 2);
  app.data.undoImport();
  assert.equal(state(app).contacts[0].messages.length, 2);
});
