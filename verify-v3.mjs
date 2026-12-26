import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { compactSource } from './src/test-support/compact-source.mjs';
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const pkg = JSON.parse(read('./package.json'));
const client = read('./client.js');
new Function(client);
assert.match(client, /window\.__ModuleLoader__\.load/);
const appSource = compactSource(read('./src/workspace.js'));
assert.doesNotMatch(appSource, /ctx\.styles|iframe|dangerouslySetInnerHTML|localStorage|sessionStorage/);
assert.match(appSource, /ctx\.subdsh\.register/);
// 不再接管 DSH 侧栏的 workspaces 区域；原生侧栏面板只作为“宿主没有 subdsh 容器”时的退路。
assert.doesNotMatch(client, /sidebar\.workspaces|ctx\.slots/);
assert.match(
  appSource,
  /if\(hasService\('subdsh'\)\)return;ui\.effect\(function\*\(\)\{[\s\S]{0,300}?name:'sidebar\.panellist'/
);
assert.equal((client.match(/sidebar\.panellist/g) || []).length, 2);
assert.match(client, /消息均衡度|互动评分/);
assert.match(client, /useSyncExternalStore/);
assert.match(client, /AbortController/);
assert.match(pkg.version, /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/);
for (const p of ['index.js', 'services/reply.js', 'src/analysis.js', 'client.js', 'cordis.patch.yml', 'icon.svg'])
  assert(existsSync(new URL(p, import.meta.url)), p);
const zh = JSON.parse(read('./locale/zh.json')),
  en = JSON.parse(read('./locale/en.json'));
assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
console.log(
  'PASS packaged factory, native sidebar, source files, locales, cancellation and no embedded credential/storage UI'
);
const fs = await import('node:fs/promises');
const tests = (await fs.readdir(new URL('./src/', import.meta.url), { recursive: true }))
  .filter(name => name.endsWith('.test.mjs'))
  .map(name => 'src/' + name.replaceAll('\\', '/'));
tests.push(
  ...(await fs.readdir(new URL('./test/', import.meta.url)))
    .filter(name => name.endsWith('.test.mjs'))
    .map(name => 'test/' + name)
);
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;
delete childEnv.NODE_OPTIONS;
let totalPass = 0,
  totalFail = 0;
const failures = [];
// 每个测试文件仍在独立的 node --test 进程中运行，按 CPU 数并行（RN_TEST_JOBS 可覆盖）。
const run = p =>
  new Promise(resolve => {
    const child = spawn(
      process.execPath,
      ['--test', '--test-reporter=tap', fileURLToPath(new URL(p, import.meta.url))],
      { env: childEnv }
    );
    let out = '';
    child.stdout.setEncoding('utf8').on('data', chunk => (out += chunk));
    child.stderr.setEncoding('utf8').on('data', chunk => (out += chunk));
    child.on('close', status => resolve({ p, out, status }));
  });
const queue = tests.sort(),
  results = [];
const jobs = Math.max(1, Number(process.env.RN_TEST_JOBS) || Math.min(availableParallelism(), 8));
await Promise.all(
  Array.from({ length: jobs }, async () => {
    for (let p = queue.shift(); p; p = queue.shift()) results.push(await run(p));
  })
);
for (const { p, out, status } of results.sort((a, b) => a.p.localeCompare(b.p))) {
  if (/skipping running files/.test(out)) {
    failures.push(p + ' (child skipped running files)');
    continue;
  }
  const pass = Number((/# pass (\d+)/.exec(out) || [])[1]);
  const fail = Number((/# fail (\d+)/.exec(out) || [])[1]);
  if (!/^# pass \d+$/m.test(out)) {
    failures.push(p + ' (no test report emitted)');
    continue;
  }
  totalPass += pass;
  totalFail += fail;
  if (fail > 0 || status !== 0 || pass === 0)
    failures.push(
      p +
        ' (' +
        pass +
        ' pass / ' +
        fail +
        ' fail)\n' +
        out
          .split('\n')
          .filter(l => /^not ok |error:|Error:|expected|actual/.test(l))
          .slice(0, 12)
          .join('\n')
    );
}
if (failures.length) console.error('FAILED:\n' + failures.join('\n\n'));
console.log('REAL COUNTS: ' + totalPass + ' pass / ' + totalFail + ' fail across ' + results.length + ' test files');
assert.deepEqual(failures, [], 'test failures');
console.log(
  'PASS Relationship Notes ' +
    pkg.version +
    ' verification (' +
    results.length +
    ' test files, ' +
    totalPass +
    ' assertions pass)'
);
