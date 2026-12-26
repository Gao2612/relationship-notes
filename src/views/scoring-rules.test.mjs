import test from 'node:test';
import assert from 'node:assert/strict';
import { RECOGNITION_RULES } from './scoring-rules.js';
import * as E from '../engine.js';
import * as Views from './index.js';
// 无 DOM 的最小 React：createElement 生成树，renderToStaticMarkup 输出带 class 的文本，足以核对文案与结构。
const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) })
};
const renderToStaticMarkup = node =>
  node === null || node === undefined || node === false
    ? ''
    : typeof node !== 'object'
      ? String(node)
      : typeof node.type === 'function'
        ? renderToStaticMarkup(node.type(node.props))
        : '<' +
          node.type +
          (node.props.className ? ' class="' + node.props.className + '"' : '') +
          '>' +
          node.children.map(renderToStaticMarkup).join('') +
          '</' +
          node.type +
          '>';

test('评分规则页展示 v3 公式：数值取自模型常量，不另写一份数字', () => {
  const Rules = Views.createScoringRulesView(React, E),
    html = renderToStaticMarkup(React.createElement(Rules, { onRegenerate() {}, onOpenInsight() {} }));
  assert.match(html, /评分规则（关系分析 v3）/);
  for (const d of E.DIMENSIONS) {
    assert.ok(html.includes(d.label), d.label);
    assert.ok(html.includes(Math.round(d.weight * 100) + '%'), d.key);
  }
  assert.ok(html.includes('d = (n·x + ' + E.PRIOR_STRENGTH + '·' + E.PRIOR + ')'));
  assert.ok(html.includes('不超过 ' + E.BOUNDARY_CAP));
  assert.ok(html.includes('±' + E.MAX_SHIFT));
  assert.ok(html.includes('不是“对方喜欢你的概率”'));
  assert.equal(RECOGNITION_RULES.length, 11);
  for (const rule of RECOGNITION_RULES) assert.ok(html.includes(rule.title), rule.id);
  // 旧版 v2.3 的计分口径不再出现在规则页。
  for (const legacy of ['38 分起算', '直接记中性 32 分', '总分封顶 48', '正向四项合计最多 +45'])
    assert.ok(!html.includes(legacy), legacy);
});

test('评分规则页使用卡片布局，公式单独成块', () => {
  const html = renderToStaticMarkup(React.createElement(Views.createScoringRulesView(React, E), {}));
  assert.match(html, /class="rn-rules"/);
  assert.match(html, /class="rn-rule-card"/);
  assert.match(html, /class="rn-rule-value"/);
});
