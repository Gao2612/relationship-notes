// 模块结构约束：没有循环引用，分析与数据层不依赖界面。
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const { metafile } = await build({
  absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
  entryPoints: ['index.js', 'src/plugin.js', 'src/engine.js', 'src/analysis/worker.js'],
  outdir: 'unused',
  bundle: true,
  write: false,
  metafile: true,
  platform: 'node',
  format: 'esm',
  packages: 'external'
});
const graph = new Map(
  Object.entries(metafile.inputs).map(([file, { imports }]) => [
    file,
    imports.filter(item => !item.external).map(item => item.path)
  ])
);

test('there are no import cycles', () => {
  const done = new Set(),
    cycles = [];
  const visit = (file, path) => {
    if (path.includes(file)) return cycles.push([...path.slice(path.indexOf(file)), file].join(' → '));
    if (done.has(file)) return;
    for (const next of graph.get(file)) visit(next, [...path, file]);
    done.add(file);
  };
  for (const file of graph.keys()) visit(file, []);
  assert.deepEqual(cycles, []);
});

test('layers only depend on the layers below them', () => {
  const forbidden = {
    'services/': ['src/controllers/', 'src/pages/', 'src/ui/', 'src/views/'],
    'src/shared/': ['src/analysis/', 'src/chat/', 'src/profile/', 'src/reply/', 'src/state/', 'src/ui/'],
    'src/chat/': ['src/analysis/', 'src/controllers/', 'src/pages/', 'src/ui/', 'src/views/'],
    'src/analysis/': ['src/controllers/', 'src/pages/', 'src/ui/', 'src/views/'],
    'src/profile/': ['src/controllers/', 'src/pages/', 'src/ui/', 'src/views/'],
    'src/reply/': ['src/controllers/', 'src/pages/', 'src/ui/', 'src/views/'],
    'src/views/': ['src/controllers/', 'src/pages/'],
    'src/controllers/': ['src/pages/', 'src/views/']
  };
  const violations = [];
  for (const [file, imports] of graph)
    for (const [layer, banned] of Object.entries(forbidden))
      if (file.startsWith(layer))
        for (const target of imports)
          if (banned.some(prefix => target.startsWith(prefix))) violations.push(file + ' → ' + target);
  assert.deepEqual(violations, []);
});
