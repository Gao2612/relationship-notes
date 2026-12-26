import test from 'node:test';
import assert from 'node:assert/strict';
import { THEME_CSS } from './theme.js';
import { css } from './styles.js';

test('theme layer is appended after the legacy styles so it wins the cascade', () => {
  assert.ok(css.includes(THEME_CSS));
  assert.ok(css.indexOf(THEME_CSS) > css.indexOf('.rn-session{'), '主题样式在基础样式之后');
});

test('theme colours derive from host variables so dark hosts stay readable', () => {
  for (const token of [
    '--rn-bg:var(--background',
    '--rn-fg:var(--foreground',
    '--rn-line:var(--border',
    '--rn-sub:var(--muted-foreground'
  ])
    assert.ok(THEME_CSS.includes(token), token);
  // 会话区不再写死白底/浅绿底
  assert.match(THEME_CSS, /\.rn-session-history\{background:var\(--rn-surface\)!important/);
  assert.match(THEME_CSS, /\.rn-session-bubble\{background:var\(--rn-bg\)!important/);
});

test('theme keeps keyboard focus visible and honours reduced motion', () => {
  assert.match(THEME_CSS, /:focus-visible\{outline:2px solid/);
  assert.match(THEME_CSS, /prefers-reduced-motion:reduce/);
  assert.doesNotMatch(THEME_CSS, /min-height:(?:[0-3]\d|4[0-3])px/);
});
