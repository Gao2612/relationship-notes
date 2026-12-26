import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestApp, mockHost } from '../../test/support/app.mjs';
import { modelId, modelOptions, resolveModelSelection } from './models.js';

const PROVIDERS = [
  { id: 'a', models: ['a1', { modelId: 'a2', displayName: 'A 二' }] },
  { id: 'b', models: [{ name: 'b1' }] }
];

test('model ids and labels are read from every shape the host returns', () => {
  assert.deepEqual(modelOptions(PROVIDERS[0]), [
    ['a1', 'a1'],
    ['a2', 'A 二']
  ]);
  assert.equal(modelId({ model_id: 'x' }), 'x');
  assert.deepEqual(modelOptions({ models: [null, {}, { id: 'ok' }] }), [['ok', 'ok']]);
  assert.deepEqual(modelOptions(undefined), []);
});

test('selection: a valid manual choice wins, then the host default, then the first model', () => {
  const hostDefault = { provider: 'b', model: 'b1' };
  const pick = (current, fallback = hostDefault) => {
    const { provider, model } = resolveModelSelection(PROVIDERS, fallback, current);
    return provider + '/' + model;
  };
  assert.equal(pick({ provider: 'a', model: 'a2', modelOverride: true }), 'a/a2');
  assert.equal(pick({ provider: 'a', model: 'a2', modelOverride: false }), 'b/b1');
  assert.equal(pick({ provider: 'gone', model: 'x', modelOverride: true }), 'b/b1');
  assert.equal(pick({ provider: 'a', model: 'gone', modelOverride: true }), 'a/a1');
  assert.equal(pick({}, null), 'a/a1');
  assert.equal(resolveModelSelection([], null, {}).modelError, 'DSH 没有返回可用服务商。');
});

test('a failed catalogue request leaves the current model selection alone', async t => {
  mockHost(t, () => ({ status: 503, ok: false, error: '模型服务未就绪' }));
  const app = createTestApp({ provider: 'a', model: 'a1' });
  await app.models.load();
  const s = app.store.getSnapshot();
  assert.equal(s.modelError, '模型服务未就绪');
  assert.equal(s.modelBusy, false);
  assert.equal(s.provider + '/' + s.model, 'a/a1');
});
