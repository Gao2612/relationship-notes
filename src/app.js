// 工作区共用的上下文 app：状态、宿主无关的控制器与共用小组件。
//
// 控制器之间、页面与控制器之间都经 app 互相调用（例如 app.reply.cancel()），不直接 import 对方的实例。
// E 是纯函数门面（engine.js），其中的整段分析已换成“先查后台 Worker 缓存”的版本。
import { createAffinityController } from './controllers/affinity.js';
import { createAutoAnalysisController } from './controllers/auto-analysis.js';
import { createContactsController } from './controllers/contacts.js';
import { createImporter } from './controllers/importer.js';
import { createManualMessages } from './controllers/manual-messages.js';
import { createModelsController } from './controllers/models.js';
import { createProfileController } from './controllers/profile.js';
import { createReplyController } from './controllers/reply.js';
import { createTimelineController } from './controllers/timeline.js';
import { createWorkspaceData } from './controllers/workspace-data.js';
import { createWorkspacePersistence } from './state/persistence.js';
import { createUi } from './ui/components.js';

export function createApp({ React, E, offload, views, mediaUrl, parsePdf, persistence }) {
  const store = E.createWorkspaceStore({ persistenceReady: false, persistenceStatus: '' });
  const app = {
    React,
    h: React.createElement,
    E,
    offload,
    views,
    mediaUrl,
    store,
    set: store.set,
    nav: store.navigate,
    persistence: persistence ?? createWorkspacePersistence({ E, store })
  };
  app.contacts = createContactsController(app);
  app.models = createModelsController(app);
  app.reply = createReplyController(app);
  app.affinity = createAffinityController(app);
  app.autoAnalysis = createAutoAnalysisController(app);
  app.timeline = createTimelineController(app);
  app.profile = createProfileController(app);
  app.importer = createImporter(app, { parsePdf });
  app.messages = createManualMessages(app);
  app.data = createWorkspaceData(app);
  app.ui = createUi(app);
  return app;
}
