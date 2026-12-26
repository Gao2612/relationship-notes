// 近期可能解释的自动分析：调度逻辑在 reply/auto-analysis.js，这里只负责接上宿主接口与本机保存。
import { hostPost } from './host-api.js';

export function createAutoAnalysisController(app) {
  const { E, store } = app;
  let scheduler = null;

  const request = async (path, body, signal) => {
    const response = await hostPost(path, body, { signal }),
      data = await response.json();
    if (!response.ok || !data.ok)
      throw Object.assign(new Error(data.error || '自动分析失败。'), { status: response.status });
    return data;
  };

  return {
    start() {
      scheduler = E.createAutoAnalysisScheduler({
        getState: store.getSnapshot,
        subscribe: store.subscribe,
        updateContact: (id, transform) => app.contacts.update(id, transform),
        request,
        persist: () => app.persistence.flush()
      });
      scheduler.start();
      return () => {
        scheduler?.stop();
        scheduler = null;
      };
    },
    pause: id => scheduler?.pause(id),
    resume: id => scheduler?.resume(id)
  };
}
