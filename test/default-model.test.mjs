import test from 'node:test';
import assert from 'node:assert/strict';
import { createModelsHandler } from '../services/models.js';
import { createReplyHandler } from '../services/reply.js';
const providers = [
  { id: 'z', name: 'Z' },
  { id: 'deepseek-account', name: 'DeepSeek' },
  { id: 'a', name: 'A' }
];
const llm = {
  listProviders: () => providers,
  listModels: async id => (id === 'deepseek-account' ? [{ id: 'deepseek-flash' }] : [{ id: 'other' }]),
  prepareCall: async config => ({
    config,
    stream: async function* () {
      yield { type: 'text-delta', text: '好' };
      yield { type: 'finish', reason: 'stop' };
    }
  })
};
const req = body => new Request('http://localhost/', { method: 'POST', body: JSON.stringify(body) });
const input = {
  self: '我',
  target: '你',
  messages: [],
  facts: [],
  dailyTimeline: [],
  scenario: 'continue',
  tone: 'gentle',
  intent: ''
};
test('prefers registered host default selection', async () => {
  const response = await createModelsHandler(llm, {
    defaultSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' })
  })(req({}));
  assert.deepEqual((await response.json()).default, { provider: 'deepseek-account', model: 'deepseek-flash' });
});
test('host selection is retained when its catalog is temporarily unavailable', async () => {
  const response = await createModelsHandler(llm, {
    defaultSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash-new' })
  })(req({}));
  assert.deepEqual((await response.json()).default, { provider: 'deepseek-account', model: 'deepseek-flash-new' });
});
test('missing host selection does not silently choose an unrelated provider', async () => {
  const response = await createModelsHandler(llm, { defaultSelection: () => null })(req({}));
  assert.equal((await response.json()).default, null);
});
test('omitted model uses host default for reply', async () => {
  const response = await createReplyHandler(llm, {
    defaultSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' })
  })(req(input));
  assert.deepEqual(await response.json(), {
    ok: true,
    draft: '好',
    provider: 'deepseek-account',
    model: 'deepseek-flash'
  });
});
test('rejects partially specified selection', async () => {
  const response = await createReplyHandler(llm)(req({ ...input, provider: 'deepseek-account' }));
  assert.equal(response.status, 400);
});
