import js from '@eslint/js';
import globals from 'globals';

// 只开能抓到真实错误的规则；排版由 Prettier 负责。
const rules = {
  ...js.configs.recommended.rules,
  'no-shadow': ['error', { ignoreOnInitialization: true }],
  // 解析聊天文本时需要匹配控制字符。
  'no-control-regex': 'off',
  'no-unused-vars': [
    'error',
    { args: 'after-used', argsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }
  ],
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
  },
  {
    // 由构建注入 client.js 的全局名（见 tools/pdf-runtime.mjs）。
    files: ['src/**/*.js'],
    languageOptions: {
      globals: { ANALYSIS_WORKER_SOURCE: 'readonly', PDF_WORKER_SOURCE: 'readonly', loadPDFJS: 'readonly' }
    }
  },
  {
    // 测试里经常用同名变量重现一份数据，也用空生成器模拟“没有输出”的模型。
    files: ['**/*.test.mjs', 'test/**'],
    rules: { 'no-shadow': 'off', 'require-yield': 'off' }
  }
];
