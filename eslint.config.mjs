import js from '@eslint/js';
import globals from 'globals';

// 只开能抓到真实错误的规则；排版由 Prettier 负责。
const rules = {
  ...js.configs.recommended.rules,
  'no-shadow': 'error',
  'no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'none', ignoreRestSiblings: true }],
  'no-empty': ['error', { allowEmptyCatch: true }],
  'no-use-before-define': ['error', { functions: false, variables: false }],
  'prefer-const': ['error', { destructuring: 'all' }],
  eqeqeq: ['error', 'always', { null: 'ignore' }]
};

export default [
  { ignores: ['client.js', 'node_modules/**', 'docs/**'] },
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.browser, ...globals.node } },
    rules
  }
];
