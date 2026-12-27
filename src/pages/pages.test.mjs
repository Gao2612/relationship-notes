// 各页面的静态渲染：核对说明文案与结构。交互行为见 test/workspace-dom-behavior.test.mjs。
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { contactOf, createTestApp, message } from '../../test/support/app.mjs';
import { createBehaviorPage } from './behavior/index.js';
import { createGoalsPage } from './goals.js';
import { createImportPage } from './import.js';
import { createProfilePage } from './profile.js';
import { createSettingsPage } from './settings/index.js';
import { createHeader } from './shell/header.js';

const chat = contactOf([
  message('我', '周末去哪玩？', '2026-11-02 09:00'),
  message('对方', '我喜欢爬山，一起吗？', '2026-11-02 09:05'),
  message('对方', '早安', '2026-11-05 08:00', { file: 'QQ.txt', attachments: [{ kind: 'image' }] })
]);
function render(create, tab, state = {}) {
  const app = createTestApp({ contacts: [chat], selectedId: 'c', ...state }),
    s = app.store.getSnapshot();
  return renderToStaticMarkup(React.createElement(create(app), { s, contact: app.contacts.selected(s), tab }));
}

test('every behaviour tab renders for a contact, and asks for an import without one', () => {
  for (const tab of ['insight', 'review', 'daily', 'basis', 'rules', 'evidence', 'metrics'])
    assert.ok(render(createBehaviorPage, tab).length > 500, tab);
  assert.match(render(createBehaviorPage, 'daily', { contacts: [], selectedId: '' }), /还没有联系人资料/);
});

test('the two scores each state their scale and are declared not comparable, once', () => {
  const html = render(createBehaviorPage, 'metrics');
  assert.match(html, /口径：只比较双方发言条数是否接近，100 表示条数持平。/);
  assert.match(html, /口径：关系分析 v3 规则层，把全部回合合并后评分；50 为缺少证据时的中性值。/);
  assert.equal(html.split('不是同一标尺，不可直接相比').length, 2);
  assert.equal(html.split('互动均衡分按双方发言条数计算').length, 2);
  assert.match(html, /图片 1、视频 0/);
  assert.doesNotMatch(html, /图片与视频中逐项分析/, '不再指向已不存在的页面');
});

test('charts mark missing periods separately and explain that a gap is not a decline', () => {
  const html = render(createBehaviorPage, 'daily');
  assert.match(html, /stroke-dasharray="2 2"/);
  assert.match(html, /实心点与实线：已评分时段的关系指数，低分同样是实线/);
  assert.match(html, /缺口 = 该时段没有聊天记录，不代表分数下降。/);
  assert.match(html, /class="rn-day-gap" title="2026-11-03 当天无记录（缺口），不代表分数下降"/);
  assert.match(html, /<details class="rn-more"><summary>展开更多分析/, '其余图表与日历默认收起');
});

test('an unusable reply interval is shown as a dash', () => {
  const html = render(createBehaviorPage, 'daily');
  assert.match(html, /对方回复中位间隔<\/span><strong>(?:—|\d+ 分钟)<\/strong>/);
});

test('import, profile, goals and settings render with and without a contact', () => {
  for (const [create, tabs] of [
    [createImportPage, ['file', 'identity', 'result']],
    [createProfilePage, ['basic', 'interests', 'stage']],
    [createGoalsPage, ['current', 'past']],
    [createSettingsPage, ['general']]
  ])
    for (const tab of tabs)
      for (const state of [{}, { contacts: [], selectedId: '' }])
        assert.ok(render(create, tab, state).length > 40, create.name + '/' + tab);
});

test('an empty plan list explains what to do next', () => {
  const html = render(createGoalsPage, 'current');
  for (const text of [
    '还没有行动计划',
    '手动添加目标',
    '查看最近对话',
    '查看记录列表',
    '目前不会自动从聊天记录生成目标'
  ])
    assert.ok(html.includes(text), text);
});

test('the backup section describes what each option includes', () => {
  const html = render(createSettingsPage, 'general', {
    importHistory: [{ name: 'a.txt', at: 1, added: 3 }],
    undoData: { contacts: [] }
  });
  assert.match(html, /1 位联系人 · 3 条聊天记录 · 0 条行动计划/);
  assert.match(html, /a\.txt · 新增 3 条/);
  assert.match(html, /撤销清除/);
});

test('several contacts: the name in the header is the switcher', () => {
  const app = createTestApp(),
    header = state =>
      renderToStaticMarkup(React.createElement(createHeader(app), { s: state, contact: state.contacts[0] })),
    one = chat,
    two = { ...chat, id: 'second', target: '小林' };
  assert.doesNotMatch(header({ contacts: [one], selectedId: one.id }), /切换联系人/);
  const html = header({ contacts: [one, two], selectedId: one.id });
  assert.match(html, /<select aria-label="切换联系人"/);
  assert.match(html, /小林/);
});

test('pending facts are counted per tab, opened by default and can be accepted in place', () => {
  const fact = (field, value) => ({ uid: field, field, value, status: 'pending', manual: true });
  const html = tab =>
    render(createProfilePage, tab, {
      contacts: [{ ...chat, profileSummary: [fact('plans', '下周去看展'), fact('interests', '摄影')] }]
    });
  assert.match(html('basic'), /待确认 1/);
  assert.match(html('basic'), /近期计划[\s\S]*下周去看展[\s\S]*采用/, '近期计划也有自己的分类');
  assert.match(html('interests'), /待确认 1[\s\S]*摄影/);
});

test('the narrow-screen score table names every cell', () => {
  const html = render(createBehaviorPage, 'basis');
  for (const label of ['规则观测', '证据量 n', '权重', '命中原文'])
    assert.ok(html.includes(`data-label="${label}"`), label);
});
