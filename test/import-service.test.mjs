import test from 'node:test';
import assert from 'node:assert/strict';
import { apply } from '../services/import-queue.js';

const sample = {
  self: '我',
  target: '小林',
  messages: [
    { sender: '我', text: ' 原文\n第二行 ', timestamp: '昨天 20:00' },
    { sender: '小林', text: '好' }
  ]
};
function setup() {
  const routes = [],
    tools = [];
  apply({
    inject(deps, cb) {
      assert.deepEqual(deps, ['connection', 'tools']);
      cb({ connection: { fetch: { register: r => routes.push(r) } }, tools: { register: t => tools.push(t) } });
    }
  });
  return { route: routes[0], ackRoute: routes[1], tool: tools[0] };
}
const request = () =>
  new Request('http://localhost/api/relationship-notes/import/read', { method: 'POST', body: '{}' });
test('native tool queues raw messages for authenticated connection polling, with stable unique versions', async () => {
  const { route, tool } = setup();
  assert.equal(tool.name, 'relationship_notes_import');
  assert.equal(route.path, '/api/relationship-notes/import/read');
  assert.deepEqual(route.methods, ['POST']);
  assert.deepEqual(await (await route.fetch(request())).json(), { ok: true, values: [] });
  const result = await tool.execute(sample, {});
  assert.equal(result.count, 2);
  let values = (await (await route.fetch(request())).json()).values;
  assert.equal(values.length, 1);
  assert.deepEqual({ ...values[0], version: undefined }, { ...sample, version: undefined });
  const first = values[0].version;
  await tool.execute(sample, {});
  values = (await (await route.fetch(request())).json()).values;
  assert.equal(values[0].version, first);
  assert.notEqual(values[1].version, first);
});
test('rejects ambiguous participants, unknown senders, malformed entries and large inputs', async () => {
  const { route, tool } = setup();
  for (const input of [
    { ...sample, target: '我' },
    { ...sample, self: '' },
    { ...sample, messages: [{ sender: '? ', text: 'x' }] },
    { ...sample, messages: [{ sender: '我', text: '' }] },
    { ...sample, messages: [{ sender: '我', text: 'x', unknown: 1 }] },
    { ...sample, messages: Array(501).fill(sample.messages[0]) },
    { ...sample, messages: [{ sender: '我', text: 'x'.repeat(50001) }] }
  ])
    await assert.rejects(() => tool.execute(input, {}));
  assert.deepEqual((await (await route.fetch(request())).json()).values, []);
});
test('full queue rejects new imports without evicting unconsumed records and instances are independent', async () => {
  const a = setup(),
    b = setup();
  for (let i = 0; i < 20; i++) await a.tool.execute(sample, {});
  const before = (await (await a.route.fetch(request())).json()).values;
  await assert.rejects(() => a.tool.execute(sample, {}), /队列已满/);
  assert.deepEqual((await (await a.route.fetch(request())).json()).values, before);
  assert.deepEqual((await (await b.route.fetch(request())).json()).values, []);
  await a.ackRoute.fetch(
    new Request('http://localhost', { method: 'POST', body: JSON.stringify({ versions: [before[0].version] }) })
  );
  await a.tool.execute(sample, {});
  assert.equal((await (await a.route.fetch(request())).json()).values.length, 20);
});
test('read endpoint accepts only an empty POST request', async () => {
  const { route } = setup();
  for (const req of [
    new Request('http://localhost/', { method: 'GET' }),
    new Request('http://localhost/', { method: 'POST', body: '{"x":1}' }),
    new Request('http://localhost/', { method: 'POST', body: 'bad' })
  ])
    assert.equal((await route.fetch(req)).ok, false);
});
test('native registration has an output schema and requires messages from both people', async () => {
  const { tool } = setup();
  assert.equal(typeof tool.output?.render, 'function');
  assert.equal(tool.output?.schema?.type, 'object');
  await assert.rejects(() => tool.execute({ ...sample, messages: [] }, {}));
  await assert.rejects(() => tool.execute({ ...sample, messages: [{ sender: '我', text: '你好' }] }, {}));
});
test('normalizes sender labels while retaining original message text', async () => {
  const { tool, route } = setup();
  await tool.execute(
    {
      ...sample,
      messages: [
        { sender: ' 我 ', text: '  原文  ' },
        { sender: ' 小林 ', text: '好' }
      ]
    },
    {}
  );
  const { values } = await (await route.fetch(request())).json();
  assert.equal(values[0].messages[0].sender, '我');
  assert.equal(values[0].messages[0].text, '  原文  ');
});
test('2 MiB total input limit counts UTF-8 bytes for Chinese transcripts', async () => {
  const { tool, route } = setup();
  const messages = Array.from({ length: 16 }, (_, i) => ({ sender: i % 2 ? '小林' : '我', text: '汉'.repeat(45000) }));
  await assert.rejects(() => tool.execute({ ...sample, messages }), /2 MiB/);
  assert.deepEqual((await (await route.fetch(request())).json()).values, []);
});
test('acknowledges only consumed versions so imported chats do not reappear on refresh', async () => {
  const { tool, route, ackRoute } = setup();
  await tool.execute(sample, {});
  await tool.execute(
    {
      ...sample,
      target: '小王',
      messages: [
        { sender: '我', text: '你好' },
        { sender: '小王', text: '好' }
      ]
    },
    {}
  );
  const values = (await (await route.fetch(request())).json()).values;
  const ack = await ackRoute.fetch(
    new Request('http://localhost/api/relationship-notes/import/ack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ versions: [values[0].version] })
    })
  );
  assert.equal(ack.ok, true);
  assert.deepEqual((await ack.json()).remaining, 1);
  assert.deepEqual(
    (await (await route.fetch(request())).json()).values.map(v => v.version),
    [values[1].version]
  );
});
test('acknowledgement rejects malformed input and treats already-consumed versions idempotently', async () => {
  const { tool, route, ackRoute } = setup();
  await tool.execute(sample, {});
  for (const body of ['bad', '{}']) {
    const response = await ackRoute.fetch(
      new Request('http://localhost/api/relationship-notes/import/ack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body
      })
    );
    assert.equal(response.ok, false);
  }
  const version = (await (await route.fetch(request())).json()).values[0].version;
  const ack = versions =>
    ackRoute.fetch(
      new Request('http://localhost/api/relationship-notes/import/ack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ versions })
      })
    );
  assert.equal((await ack([version]).then(r => r.json())).ok, true);
  const duplicate = await ack([version]);
  assert.equal(duplicate.ok, true);
  assert.equal((await duplicate.json()).remaining, 0);
  const concurrentWindow = await ack([version]);
  assert.equal(concurrentWindow.ok, true);
  assert.equal((await concurrentWindow.json()).remaining, 0);
  assert.equal((await (await route.fetch(request())).json()).values.length, 0);
});
