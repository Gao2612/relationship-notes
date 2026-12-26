import test from 'node:test';
import assert from 'node:assert/strict';
import { createIcon, ICON_NAMES } from './icons.js';
import { NAVIGATION } from '../state/navigation.js';
import { THEME_CSS } from './theme.js';

const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() })
};

test('every level-one navigation entry has an icon and icons are decorative by default', () => {
  const Icon = createIcon(React);
  for (const group of NAVIGATION) {
    assert.ok(ICON_NAMES.includes(group.id), group.id);
    const svg = Icon({ name: group.id });
    assert.equal(svg.type, 'svg');
    assert.equal(svg.props['aria-hidden'], true);
    assert.equal(svg.props.stroke, 'currentColor');
  }
  assert.equal(Icon({ name: 'missing' }), null);
  assert.equal(Icon({ name: 'book', title: '关系手记' }).props.role, 'img');
});

test('design tokens keep one accent per meaning and the phone layout moves navigation to the bottom', () => {
  for (const token of [
    '--rn-brand:#3E8A7E',
    '--rn-pulse:#B95C7E',
    '--rn-ai:#4361A8',
    '--rn-amber:#B07A22',
    '--rn-font-num:'
  ])
    assert.ok(THEME_CSS.includes(token), token);
  assert.match(
    THEME_CSS,
    /@media\(max-width:620px\)\{[\s\S]*?\.rn-tabs\.rn-group-tabs\{position:fixed;left:0;right:0;bottom:0/
  );
  assert.match(THEME_CSS, /env\(safe-area-inset-bottom\)/);
  // 分区不再统一套阴影：阴影只给浮层
  assert.match(THEME_CSS, /\.rnw \.rn-box\{[^}]*box-shadow:none!important/);
});
