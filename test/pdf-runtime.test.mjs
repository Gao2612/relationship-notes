import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import { pdfRuntimeModule } from '../tools/pdf-runtime.mjs';

// 在 vm 中执行注入模块：vm 里的 import() 必然失败，于是走 Function 退路；禁止代码生成时给出明确错误。
function runtime({ allowEval }) {
  const source = pdfRuntimeModule({
    pdfLibrary:
      'var __RN_PDFJS__=(()=>{globalThis.evaluations=(globalThis.evaluations||0)+1;return {version:"test"}})();',
    worker: 'worker',
    analysisWorker: 'analysis'
  });
  const { code } = transformSync(source, { format: 'cjs', loader: 'js' });
  const sandbox = {
    module: { exports: {} },
    Blob: class {},
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }
  };
  sandbox.exports = sandbox.module.exports;
  vm.runInNewContext(code, sandbox, { contextCodeGeneration: { strings: allowEval } });
  return { exports: sandbox.module.exports, sandbox };
}

test('PDF.js loads once on demand, falling back to Function when blob modules are unavailable', async () => {
  const { exports, sandbox } = runtime({ allowEval: true });
  assert.equal(sandbox.evaluations, undefined, 'nothing is evaluated before the first PDF import');
  const [a, b] = await Promise.all([exports.loadPDFJS(), exports.loadPDFJS()]);
  assert.equal(a.version, 'test');
  assert.equal(a, b);
  await exports.loadPDFJS();
  assert.equal(sandbox.evaluations, 1);
  assert.equal(exports.PDF_WORKER_SOURCE, 'worker');
  assert.equal(exports.ANALYSIS_WORKER_SOURCE, 'analysis');
});

test('a host that forbids both blob scripts and eval gets a clear message and can retry', async () => {
  const { exports } = runtime({ allowEval: false });
  await assert.rejects(exports.loadPDFJS(), /安全设置不允许加载 PDF/);
  await assert.rejects(exports.loadPDFJS(), /安全设置不允许加载 PDF/);
});

test('client.js keeps PDF.js as a string instead of startup code', () => {
  const client = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  assert.match(client, /PDF_LIBRARY_SOURCE\s*=\s*['"`]/);
  assert.doesNotMatch(client, /pdfjs-dist\/legacy\/build\/pdf\.mjs/);
});
