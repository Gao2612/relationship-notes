import test from 'node:test';
import assert from 'node:assert/strict';
import { createAutoAnalysisStatusView } from './auto-analysis-status.js';
import { createInterpretationView } from './interpretation.js';
import { createAutoAnalysisScheduler } from '../reply/auto-analysis.js';
import { ensureContactMessageIds } from '../chat/message-identity.js';
const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
  useState: value => [value, () => {}]
};
const nodes = (node, out = []) => {
  if (node && typeof node === 'object') {
    out.push(node);
    for (const child of node.children || []) nodes(child, out);
  }
  return out;
};
async function fixture() {
  let state = {
    persistenceReady: true,
    provider: 'p',
    model: 'm',
    contacts: [
      ensureContactMessageIds({
        id: 'c',
        self: '我',
        target: '对方',
        messages: [{ sender: '对方', text: '最近在看电影' }]
      })
    ]
  };
  const listeners = new Set();
  const scheduler = createAutoAnalysisScheduler({
    getState: () => state,
    subscribe: fn => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    updateContact: (id, fn) => {
      state = { ...state, contacts: state.contacts.map(c => (c.id === id ? fn(c) : c)) };
      for (const listener of listeners) listener();
    },
    request: async (path, body) =>
      path === 'analysis-history'
        ? { memory: '聊到电影' }
        : {
            interpretations: [1, 2].map(i => ({
              explanation: '可能解释' + i,
              uncertainty: '不确定',
              reply: '好呀',
              evidence: [{ messageId: body.messages[0].id, quote: body.messages[0].text }]
            }))
          }
  });
  scheduler.start();
  for (let i = 0; i < 30 && state.contacts[0].autoAnalysis?.status !== 'complete'; i++)
    await new Promise(r => setImmediate(r));
  scheduler.stop();
  return state;
}
test('interpretation view only displays current cache and has no manual analysis action', async () => {
  const s = await fixture(),
    View = createInterpretationView(React);
  let reference;
  const tree = View({ contact: s.contacts[0], s, onEvidence: value => (reference = value) }),
    all = nodes(tree);
  assert.match(JSON.stringify(tree), /可能解释1/);
  assert.equal(
    all.find(n => n.children.includes('分析可能解释')),
    undefined
  );
  all.find(n => n.type === 'button' && n.children.includes('查看解释依据上下文')).props.onClick();
  assert.equal(reference.messageId, s.contacts[0].messages[0].messageId);
});
test('changed messages or model hide expired cached interpretations', async () => {
  const s = await fixture(),
    View = createInterpretationView(React),
    contact = { ...s.contacts[0], messages: s.contacts[0].messages.map(m => ({ ...m, text: '新的消息' })) };
  assert.doesNotMatch(JSON.stringify(View({ contact, s })), /可能解释1/);
  assert.doesNotMatch(JSON.stringify(View({ contact: s.contacts[0], s: { ...s, model: 'other' } })), /可能解释1/);
});
test('global progress shows coverage, skips sample records, and exposes pause/resume controls', () => {
  const contact = {
      id: 'a',
      target: '对方',
      self: '我',
      messages: [{ sender: '对方', text: '你好' }],
      autoAnalysis: { status: 'summarizing', coveredMessages: 1, totalMessages: 5 }
    },
    View = createAutoAnalysisStatusView(React);
  let paused, resumed;
  let all = nodes(
    View({
      contacts: [contact, { ...contact, id: 'sample', target: '示例', isSample: true }],
      onPause: id => (paused = id)
    })
  );
  assert.doesNotMatch(JSON.stringify(all), /示例/);
  assert(JSON.stringify(all).includes('1 / 5'));
  all.find(n => n.type === 'button' && n.children.includes('暂停')).props.onClick();
  assert.equal(paused, 'a');
  all = nodes(
    View({
      contacts: [{ ...contact, autoAnalysis: { ...contact.autoAnalysis, paused: true, status: 'paused' } }],
      onResume: id => (resumed = id)
    })
  );
  all.find(n => n.type === 'button' && n.children.includes('继续')).props.onClick();
  assert.equal(resumed, 'a');
});
