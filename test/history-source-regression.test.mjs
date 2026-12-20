import { createInterpretationView } from '../src/interpretation-view.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as analysis from '../src/client-engine.js';
import { suggestNextSteps } from '../src/suggestions.js';
import { compactSource } from '../src/test-support/compact-source.mjs';
// 沟通页已拆到 src/pages/replies.js：截取其中的 Replies 函数，共享依赖经 deps() 取自 scope。
const text = compactSource(fs.readFileSync(new URL('../src/pages/replies.js', import.meta.url), 'utf8')),
  body = text
    .slice(text.indexOf('function Replies('), text.lastIndexOf('}'))
    .replace(
      'function payload(s,contact){return E.buildReplyPayload(s,{...contact,messages:s.replyContextMessages||contact.messages,facts:[...(contact.facts||[])]});}',
      ''
    )
    .replace(
      '  function saveProfileFact(action){const state=store.getSnapshot(),contact=selected(state);if(!contact)return;set({contacts:state.contacts.map(item=>item.id===contact.id?E.changeProfile(item,action):item)});}\n',
      ''
    );
const node = (type, props, ...children) => ({ type, props: props || {}, children });
function renderSource(source) {
  let index = 0;
  const effects = [],
    messages = Array.from({ length: 5000 }, (_, i) => ({
      sender: i % 2 ? 'them' : 'me',
      text: 'message ' + i,
      timestamp: '2026-03-01 10:00:00',
      file: i < 1000 ? 'QQ-test.json' : '微信.json'
    })),
    contact = { id: 'c', self: 'me', target: 'them', messages },
    historyViews = new Map([
      ['c', { start: 4880, top: 100, count: 5000 }],
      ['c:all', { start: 4880, top: 100, count: 5000 }]
    ]),
    setters = [];
  const React = {
    useState: init => {
      const i = index++,
        value = i === 5 ? source : typeof init === 'function' ? init() : init;
      return [value, v => setters.push([i, v])];
    },
    useRef: () => ({ current: null }),
    useMemo: fn => fn(),
    useLayoutEffect() {},
    useEffect: fn => effects.push(fn)
  };
  const scope = {
    React,
    ReplyFeedbackView: analysis.createReplyFeedbackView({ ...React, createElement: node }, analysis),
    TopicSuggestionsView: analysis.createTopicSuggestionsView({ ...React, createElement: node }, analysis),
    InterpretationView: createInterpretationView({ ...React, createElement: node }),
    E: { ...analysis, suggestNextSteps },
    h: node,
    box: (title, ...children) => node('section', {}, ...children),
    muted: x => node('p', {}, x),
    button: (text, fn, props) => node('button', { onClick: fn, ...props }, text),
    select: (label, value, options, onChange) => node('select', { label, value, onChange }),
    historyViews,
    emptyMessages: [],
    formatChatTimestamp: () => '',
    formatChatDayKey: () => '2026-03-01',
    empty: () => null,
    messageMediaKind: () => null,
    mediaLabels: {},
    localFileUrl: () => '',
    source: () => null,
    set() {},
    nav() {},
    generate() {},
    models() {},
    store: { getSnapshot: () => ({ contacts: [contact] }) }
  };
  scope.deps = () => scope;
  const Replies = new Function('scope', 'with(scope){' + body + ';return Replies;}')(scope),
    tree = Replies({ s: { models: [], draftEvidence: [], contacts: [contact], exchangeReply: '' }, contact });
  effects.forEach(fn => fn());
  const articles = [];
  const visit = n => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) {
      n.forEach(visit);
      return;
    }
    if (n.type === 'article') articles.push(n);
    n.children?.forEach(visit);
  };
  visit(tree);
  return { articles, setters };
}
test('QQ source view does not inherit all-source history start beyond its length', () => {
  const result = renderSource('qq');
  assert.ok(result.articles.length > 0, 'filtered QQ messages should render even when all-history start is 4880');
});
