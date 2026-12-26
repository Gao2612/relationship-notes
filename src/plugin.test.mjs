import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as E from './engine.js';
import { textPairs } from './locale-text.js';
import { createPlugin } from './plugin.js';

const MODULE_EFFECT = 'local-relationship-notes: module';
const zh = Object.fromEntries(Object.entries(textPairs).map(([key, pair]) => [key, pair[0]]));

/** 只有 subdsh 容器的宿主；effects 记录插件登记的副作用，只执行注册模块那一个。 */
function applyToHost() {
  const effects = [],
    registered = [],
    plugin = createPlugin(React, E, { zh });
  plugin.apply({
    locale: { bind: () => key => zh[key], register() {} },
    subdsh: {
      register(entry) {
        registered.push(entry);
        return () => {};
      }
    },
    effect(fn, label) {
      effects.push({ fn, label });
      if (label === MODULE_EFFECT) fn();
    }
  });
  return { plugin, effects, registered };
}

test('registers one module in the Sub DSH container and requires only the locale service', () => {
  const { plugin, effects, registered } = applyToHost();
  // subdsh 是嵌套注入：缺少该容器的宿主不会被整体阻塞。
  assert.deepEqual(plugin.inject, ['locale']);
  assert.equal(registered.length, 1);
  assert.equal(registered[0].id, 'relationship-notes');
  assert.equal(registered[0].label, '关系手记');
  assert.equal(
    effects.some(({ fn }) => String(fn).includes('registerTool')),
    false
  );
});

test('the registered page renders two tab lists that control one panel', () => {
  const { registered } = applyToHost(),
    html = renderToStaticMarkup(React.createElement(registered[0].render)),
    tabs = html.match(/<button[^>]*role="tab"[^>]*>/g);
  assert.deepEqual(
    [...html.matchAll(/<\w+ [^>]*role="tablist"[^>]*>/g)].map(([tag]) => /class="([^"]*)"/.exec(tag)[1]),
    ['rn-tabs rn-group-tabs', 'rn-tabs rn-context-tabs']
  );
  assert.equal(tabs.length, 7, '四个一级分组 + 联系人档案的三个页内 tab（含关系阶段）');
  assert.equal(tabs.filter(tab => tab.includes('id="rn-tab-rn-group-tabs-')).length, 4);
  for (const tab of tabs) {
    assert.match(tab, /aria-controls="rn-panel"/);
    assert.match(tab, /aria-selected="(?:true|false)"/);
    assert.doesNotMatch(tab, /aria-pressed/);
  }
  assert.match(html, /<div id="rn-panel" tabindex="-1"[^>]*role="tabpanel"/);
  assert.match(html, /三步开始/, '没有联系人时显示引导');
});
