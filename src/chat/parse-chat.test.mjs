import test from 'node:test';
import assert from 'node:assert/strict';
import { identityReady } from './contacts.js';
import { extractFacts } from './facts.js';
import { decodeFile, MAX_BYTES, parseChat } from './parse-chat.js';

const encode = text => new TextEncoder().encode(text);
const TXT =
  '[2026-10-21 09:00] 我: 我住在北京。\n[2026-10-21 09:01] 小禾：我住在杭州。\n2026/10/21 09:02 小禾\n我是一名设计师。\n我喜欢摄影。\n小禾:\n我偏好清淡口味。\n我计划下周去爬山。';

test('TXT colons, timestamps, multiline headers and source ranges', () => {
  const messages = parseChat(TXT, 'txt');
  assert.equal(messages.length, 4);
  assert.equal(messages[2].timestamp, '2026/10/21 09:02');
  assert.equal(messages[2].line, 3);
  assert.equal(messages[2].endLine, 5);
  assert.equal(messages[3].line, 6);
});

test('identities must be explicit, distinct and present in the chat', () => {
  const pending = { messages: parseChat(TXT, 'txt') };
  assert.equal(identityReady(pending, '我', '小禾'), true);
  for (const [self, target] of [
    ['', '小禾'],
    ['我', '我'],
    ['missing', '小禾']
  ])
    assert.equal(identityReady(pending, self, target), false);
  assert.equal(identityReady(null, '我', '小禾'), false);
});

test('facts come only from the contact and keep quote, sender, time and line', () => {
  const facts = extractFacts(parseChat(TXT, 'txt').filter(m => m.sender === '小禾'));
  assert.deepEqual(
    facts.map(fact => fact.field),
    ['city', 'job', 'interests', 'preferences', 'plans']
  );
  assert(!facts.some(fact => fact.value === '北京'));
  for (const fact of facts) {
    assert(fact.quote);
    assert.equal(fact.message.sender, '小禾');
    assert(fact.message.line > 0);
  }
  assert.equal(facts[0].message.timestamp, '2026-10-21 09:01');
});

test('negated, third-person, uncertain, sensitive and question sentences are not facts', () => {
  const messages = parseChat(
    '人: 我不喜欢跑步。她住在上海。我可能住在杭州。我的宗教是X。\n人: 我喜欢摄影吗？\n人: 我住在月球。',
    'txt'
  );
  assert.deepEqual(extractFacts(messages), []);
});

test('strict JSON and string braces preserve object line locations', () => {
  const json = '{\n"messages":[\n{"sender":"我","text":"hello { }"},\n{"sender":"小禾","text":"我喜欢摄影。"}\n]}',
    messages = parseChat(json, 'json');
  assert.equal(messages[1].line, 4);
  assert.equal(messages[1].source, 'JSON messages[1]');
  for (const invalid of [
    '[]',
    '{"messages":[],"extra":1}',
    '{"messages":[{"sender":"a","text":"b","x":1}]}',
    '{"messages":[],"messages":[]}',
    '{"messages":[{"sender":"a","text":"b","timestamp":1}]}'
  ])
    assert.throws(() => parseChat(invalid, 'json'));
});

test('limits, formats, encoding and empty input are rejected', () => {
  for (const text of ['', 'abc', '人:', '人: \u0000']) assert.throws(() => parseChat(text, 'txt'));
  assert.throws(() => decodeFile(new Uint8Array([255]), 'x.txt'));
  assert.throws(() => decodeFile(encode(TXT), 'x.csv'));
  assert.throws(() => decodeFile(encode(TXT), 'x.txt', MAX_BYTES + 1));
  assert.throws(() => parseChat(Array(10002).fill('人: hi').join('\n'), 'txt'));
  assert.equal(decodeFile(encode('\uFEFF' + TXT), 'x.txt').length, 4);
});
