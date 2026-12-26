// POST models：列出 DSH 已配置的服务商、模型与默认模型。
import { bounded, jsonHandler, readJson } from './shared/http.js';
import { applyModelRoutes, defaultModel } from './shared/llm.js';
import { GENERATION_STOPPED, LLM_FAILURE, record } from './shared/chat-validation.js';

const listOf = (response, ...keys) =>
  Array.isArray(response) ? response : (keys.map(key => response?.[key]).find(Array.isArray) ?? []);
function modelEntry(model) {
  const id =
    typeof model === 'string'
      ? model
      : model?.id || model?.modelId || model?.model_id || model?.model || model?.name || model?.displayName;
  if (typeof id !== 'string' || !id.trim()) return null;
  return { id: id.trim(), name: typeof model === 'string' ? id.trim() : model.displayName || model.name || id.trim() };
}
async function availableModels(llm) {
  try {
    if (typeof llm.listAvailableModels === 'function') return listOf(await llm.listAvailableModels());
  } catch {}
  return [];
}
async function catalog(llm) {
  const providers = [...listOf(await llm.listProviders(), 'providers')],
    available = await availableModels(llm);
  for (const model of available) {
    const id = model?.provider;
    if (typeof id === 'string' && id && !providers.some(provider => provider.id === id))
      providers.push({ id, name: model.providerName || id });
  }
  return Promise.all(
    providers.map(async provider => {
      let models = [],
        modelsError = '';
      try {
        models = listOf(await llm.listModels(provider.id), 'models', 'data');
      } catch (error) {
        modelsError = error?.message || '无法读取该服务商的模型列表。';
      }
      if (!models.length) {
        models = available.filter(model => model?.provider === provider.id);
        if (models.length) modelsError = '';
      }
      return {
        id: provider.id,
        name: provider.displayName || provider.name || provider.id,
        modelsError,
        models: models.map(modelEntry).filter(Boolean)
      };
    })
  );
}

export function createModelsHandler(llm, { timeoutMs = 30_000, defaultSelection } = {}) {
  return jsonHandler(LLM_FAILURE, async request => {
    record(await readJson(request, { limit: 64_000 }), []);
    const providers = await bounded(request.signal, timeoutMs, () => catalog(llm), GENERATION_STOPPED);
    return defaultSelection ? { providers, default: defaultModel(defaultSelection) } : { providers };
  });
}

export const apply = ctx =>
  applyModelRoutes(ctx, { models: (scoped, options) => createModelsHandler(scoped.llm, options) });
