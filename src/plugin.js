// 客户端入口：创建应用上下文，把后台任务挂到宿主生命周期上，并注册界面。
import { createApp } from './app.js';
import { createPdfReader } from './chat/pdf-text.js';
import { createImportQueue } from './controllers/import-queue.js';
import { createProfileBridge } from './controllers/profile-bridge.js';
import { createShell } from './pages/shell/index.js';
import { mountWorkspace } from './ui/host-mount.js';
import { createMediaUrls } from './ui/media.js';
import * as VIEW_FACTORIES from './views/index.js';

const LOCALE_ID = 'local-relationship-notes';
/** 可能引用媒体文件的状态字段：联系人，以及各撤销快照。 */
const MEDIA_FIELDS = ['contacts', 'undoData', 'undoRestore', 'undoImportContacts', 'undoMessageContact'];

/* 以下三个全局名由构建注入（见 tools/pdf-runtime.mjs）；单独运行源码（测试）时不存在。 */
const analysisWorkerSource = () => (typeof ANALYSIS_WORKER_SOURCE === 'string' ? ANALYSIS_WORKER_SOURCE : '');
const pdfRuntime = () => ({
  loadPdf: typeof loadPDFJS === 'function' ? loadPDFJS : null,
  workerSource: typeof PDF_WORKER_SOURCE === 'string' ? PDF_WORKER_SOURCE : ''
});

/** 分析 Worker 的构造函数；环境不支持时返回 null，分析改在主线程进行。 */
function analysisWorkerFactory(source) {
  const supported =
    typeof Worker === 'function' && typeof Blob === 'function' && typeof URL?.createObjectURL === 'function';
  if (!source || !supported) return null;
  return () => {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    try {
      return new Worker(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  };
}

/** createXView(React, E) → { XView }。 */
const createViews = (React, E) =>
  Object.fromEntries(
    Object.entries(VIEW_FACTORIES)
      .filter(([name]) => /^create\w+View$/.test(name))
      .map(([name, create]) => [name.slice('create'.length), create(React, E)])
  );

/** 状态与撤销快照不再引用某个媒体文件时，释放它的 Object URL。 */
function releaseUnusedMedia({ store, mediaUrl }) {
  let previous = store.getSnapshot();
  const unsubscribe = store.subscribe(() => {
    const current = store.getSnapshot();
    if (MEDIA_FIELDS.some(key => current[key] !== previous[key])) mediaUrl.retain(current);
    previous = current;
  });
  return () => {
    unsubscribe();
    mediaUrl.dispose();
  };
}

export function createPlugin(React, engine, dictionaries) {
  const offload = engine.createAnalysisOffload(engine, {
      createWorker: analysisWorkerFactory(analysisWorkerSource())
    }),
    E = offload.engine,
    views = createViews(React, E),
    mediaUrl = createMediaUrls();
  return {
    inject: ['locale'],
    apply(ctx) {
      const t = ctx.locale.bind(LOCALE_ID),
        pdf = createPdfReader(pdfRuntime()),
        parsePdf = async file =>
          E.parseChat((await pdf.readLines(file)).join('\n'), 'txt').map(message => ({
            ...message,
            typeName: 'text',
            attachments: []
          })),
        app = createApp({ React, E, offload, views, mediaUrl, parsePdf });
      ctx.effect(() => Object.entries(dictionaries).map(([lang, dict]) => ctx.locale.register(LOCALE_ID, lang, dict)));

      const background = [
        app.contacts.watchSelection,
        createProfileBridge(app).start,
        () => releaseUnusedMedia(app),
        () => app.persistence.start(),
        () => () => {
          app.reply.cancel();
          app.profile.cancel();
          app.affinity.dispose();
          app.importer.invalidate();
          pdf.dispose();
        },
        createImportQueue(app).start,
        app.autoAnalysis.start,
        app.models.start,
        app.timeline.start
      ];
      for (const start of background) ctx.effect(start);

      const label = () => t('nav');
      mountWorkspace(ctx, {
        h: app.h,
        label,
        namespace: LOCALE_ID,
        entry: {
          id: 'relationship-notes',
          label: label(),
          order: 20,
          description: '联系人档案、行为记录与个性化回复',
          render: createShell(app)
        }
      });
    }
  };
}
