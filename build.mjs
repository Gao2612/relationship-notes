import { copyFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { pdfRuntimeModule } from './tools/pdf-runtime.mjs';
import { textPairs } from './src/workspace.js';
const root = fileURLToPath(new URL('.', import.meta.url));
const dictionaries = Object.fromEntries(
  ['zh', 'en'].map((language, index) => {
    const dict = Object.fromEntries(
      Object.entries(textPairs).map(([key, pair]) => {
        if (!pair[index]) throw Error('Missing locale ' + key);
        return [key, pair[index]];
      })
    );
    writeFileSync(
      new URL('./locale/' + language + '.json', import.meta.url),
      JSON.stringify(
        {
          _generated:
            'Generated from src/workspace.js textPairs; experimental: only nav and privacy are localized. Edit the source.',
          meta: { title: dict.nav, description: dict.privacy },
          ...dict
        },
        null,
        2
      ) + '\n'
    );
    return [language, dict];
  })
);
const worker = (
  await build({
    absWorkingDir: root,
    entryPoints: ['node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs'],
    bundle: true,
    format: 'iife',
    globalName: 'PDFWorker',
    platform: 'browser',
    target: 'chrome120',
    minify: true,
    write: false
  })
).outputFiles[0].text;
// PDF.js 主库（官方压缩版）也以字符串内嵌，第一次导入 PDF 时才执行，插件启动时不必解析这约 0.5 MB 代码。
// 打包为 IIFE（全局名 __RN_PDFJS__）；运行时可包成 ES 模块经 Blob URL 加载，或在禁止 blob 脚本时用 Function 执行。
const pdfLibrary = (
  await build({
    absWorkingDir: root,
    entryPoints: ['node_modules/pdfjs-dist/legacy/build/pdf.min.mjs'],
    bundle: true,
    format: 'iife',
    globalName: '__RN_PDFJS__',
    platform: 'browser',
    target: 'chrome120',
    minify: true,
    logLevel: 'error',
    write: false
  })
).outputFiles[0].text;
// 分析 Worker：只含分析纯模块，压缩后以字符串内嵌，运行时用 Blob URL 启动（与 PDF Worker 相同）。
const analysisWorker = (
  await build({
    absWorkingDir: root,
    entryPoints: ['src/analysis-worker.js'],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'chrome120',
    charset: 'utf8',
    minify: true,
    write: false
  })
).outputFiles[0].text;
const result = await build({
  absWorkingDir: root,
  stdin: {
    contents: `import * as React from 'react';import * as E from './src/client-engine.js';import {createPlugin} from './src/workspace.js';export default createPlugin(React,E,${JSON.stringify(dictionaries)});`,
    resolveDir: root,
    sourcefile: 'client-entry.js'
  },
  bundle: true,
  format: 'iife',
  globalName: 'RelationshipNotesPlugin',
  platform: 'browser',
  target: 'chrome120',
  external: ['react'],
  charset: 'utf8',
  write: false,
  // 去空白并简化语法，但保留标识符：宿主报错时堆栈里仍是可读的函数名。
  minifyWhitespace: true,
  minifySyntax: true,
  legalComments: 'none',
  inject: ['rn:pdf-runtime'],
  plugins: [
    {
      name: 'pdf-runtime',
      setup(api) {
        api.onResolve({ filter: /^rn:pdf-runtime$/ }, () => ({ path: 'pdf-runtime', namespace: 'rn' }));
        api.onLoad({ filter: /.*/, namespace: 'rn' }, () => ({
          contents: pdfRuntimeModule({ pdfLibrary, worker, analysisWorker }),
          resolveDir: root,
          loader: 'js'
        }));
      }
    }
  ],
  banner: { js: "window.__ModuleLoader__.load({id:'dsh-relationship-notes',factory(require){" },
  footer: { js: 'return RelationshipNotesPlugin.default;}});' }
});
const client = result.outputFiles[0].text;
new Function(client);
copyFileSync(new URL('../LICENSE', import.meta.resolve('pdfjs-dist')), new URL('./PDFJS-LICENSE.md', import.meta.url));
writeFileSync(new URL('./client.js', import.meta.url), client);
console.log('BUILD bundled native React client; ' + Object.keys(textPairs).length + ' en/zh locale keys');
