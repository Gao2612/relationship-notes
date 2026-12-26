// 模型清单：读取 DSH 的服务商与模型，选出默认值，并在启动时按退避重试。
import { hostPost } from './host-api.js';

const RETRY_DELAYS = [400, 1200, 3000, 8000, 20000];

/** 宿主返回的模型可能是字符串，也可能用不同字段名存 id。 */
export function modelId(value) {
  if (typeof value === 'string') return value;
  return (
    ['id', 'modelId', 'model_id', 'model', 'name'].map(key => value?.[key]).find(id => typeof id === 'string') ?? ''
  );
}

/** 某个服务商可选的 [id, 显示名]。 */
export const modelOptions = provider =>
  (provider?.models || [])
    .map(model => [
      modelId(model),
      typeof model === 'string' ? model : model?.displayName || model?.name || modelId(model)
    ])
    .filter(([id]) => id);

/** 保留用户手动选过且仍可用的模型；否则用宿主默认，再退到第一个服务商的第一个模型。 */
export function resolveModelSelection(providers, hostDefault, current) {
  const catalogOf = id => providers.find(item => item.id === id);
  const defaultAvailable = Boolean(
    hostDefault &&
    typeof hostDefault.provider === 'string' &&
    hostDefault.provider &&
    typeof hostDefault.model === 'string' &&
    hostDefault.model &&
    catalogOf(hostDefault.provider)
  );
  const keepProvider = Boolean(current.modelOverride && catalogOf(current.provider));
  const provider = keepProvider ? current.provider : defaultAvailable ? hostDefault.provider : providers[0]?.id || '';
  const catalog = catalogOf(provider),
    models = Array.isArray(catalog?.models) ? catalog.models : [];
  const keepModel = keepProvider && models.some(value => modelId(value) === current.model);
  const model = keepModel
    ? current.model
    : defaultAvailable && provider === hostDefault.provider
      ? hostDefault.model
      : models.map(modelId).find(Boolean) || '';
  let modelError = '';
  if (!providers.length) modelError = 'DSH 没有返回可用服务商。';
  else if (!catalog) modelError = '请选择服务商。';
  else if (catalog.modelsError) modelError = catalog.modelsError;
  else if (!model)
    modelError = models.length
      ? '未找到可用模型，可输入已配置的模型 ID。'
      : 'DSH 未返回该服务商的模型列表；可输入已配置的模型 ID。';
  return { provider, model, modelError, modelDefault: defaultAvailable ? hostDefault : null };
}

export function createModelsController({ store, set }) {
  let ticket = 0;

  const load = async () => {
    const current = ++ticket;
    set({ modelBusy: true, modelError: '' });
    try {
      const response = await hostPost('models', {}),
        data = await response.json();
      if (current !== ticket) return;
      if (!response.ok || data.ok === false) throw new Error(data.error || '读取模型失败');
      const providers = Array.isArray(data.providers) ? data.providers : [];
      set({
        models: providers,
        // 自动分析据此判断“模型清单已重新读取”，从等待模型的状态中恢复。
        modelCatalogRevision: Date.now(),
        modelBusy: false,
        ...resolveModelSelection(providers, data.default, store.getSnapshot())
      });
    } catch (error) {
      if (current === ticket) set({ modelBusy: false, modelError: error.message || '无法读取模型列表' });
    }
  };

  /** 宿主可能比插件晚就绪：启动后按退避重试，直到有可用模型或次数用完。 */
  const start = () => {
    let stopped = false,
      timer = null;
    const attempt = async tries => {
      await load();
      const s = store.getSnapshot();
      if (stopped || (s.provider && s.model) || tries >= RETRY_DELAYS.length) return;
      timer = setTimeout(() => void attempt(tries + 1), RETRY_DELAYS[tries]);
    };
    void attempt(0);
    return () => {
      stopped = true;
      clearTimeout(timer);
      ticket++;
    };
  };

  return { load, start };
}
