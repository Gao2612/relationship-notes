# 维护边界

更新：2026-12-26。

## 目录与分层

```
index.js              宿主入口：注册 services/ 中的九个服务
services/             宿主接口，每个路由一个文件；shared/ 是请求读取、状态码、超时取消、模型文本收集
src/plugin.js         客户端入口：挂到宿主生命周期，注册界面
src/app.js            装配状态、控制器与通用组件，得到 app 上下文
src/controllers/      有副作用的流程：导入、回复、总结、档案、共享、备份与清除……
src/pages/            页面（联系人、记录与评分、沟通、设置、导入）与外壳 shell/
src/views/            可独立渲染的视图工厂 create*View(React, E)
src/ui/               通用组件、样式、图标、格式化、宿主主题与挂载
src/state/            状态仓库、持久化与迁移、备份格式、导航表
src/chat/             聊天文件解析、消息标识、来源、联系人合并、事实摘录
src/analysis/         互动识别、每日时间线、评分（affinity/）、Web Worker 卸载
src/profile/ reply/   档案生命周期、共享范围、关系阶段；回复载荷、本地草稿、话题建议
src/shared/           日期、文本、缓存
src/engine.js         分析与数据纯函数的统一出口（界面中的 E）
```

依赖只能向下：`pages → controllers → state / chat / analysis / profile / reply → shared`。`chat`、`analysis`、`profile`、`reply` 是纯模块，不发请求、不碰界面、不读取操作系统窗口。`test/module-graph.test.mjs` 检查没有循环引用，也没有反向依赖。

## 应用上下文

`createApp({ React, E, offload, views, mediaUrl, parsePdf, persistence })` 返回 `app`：

| 字段 | 内容 |
| --- | --- |
| `store` / `set` / `nav` | 状态仓库、合并更新、页面跳转 |
| `contacts` | 当前联系人、切换、更新、来源筛选视图 |
| `importer` / `messages` / `data` | 导入文件、手动补录与记录往来、备份 / 恢复 / 清除及撤销 |
| `reply` / `timeline` / `affinity` / `autoAnalysis` / `profile` / `models` | 各条模型流程 |
| `ui` | 按钮、卡片、来源、进度条等通用组件 |

- 页面写成 `createXPage(app)`，控制器写成 `createX(app)`；互相调用一律走 `app.*`，在调用时取值，因此不受创建顺序影响。
- 每条模型流程自己持有取消控制器，返回后先核对“还是同一位联系人、同一份消息、同一次运行”再写入；旧的一次运行不能改动新一次的忙碌状态。
- 大体量分析必须经 `E`（即 `offload.engine`）调用，才会用到 Worker 的预计算结果；直接 import 分析模块会在主线程重算。
- 消息变化后，用 `chat/channels.js` 的 `withoutSummariesOf` 让对应日期和来源的每日总结失效。
- 新增状态字段时确认三处：是否持久化与备份（`state/persistence.js`）、清除数据时是否保留（`controllers/workspace-data.js` 的 `KEPT_ON_CLEAR`，默认清除）、是否可能引用媒体文件（`plugin.js` 的 `MEDIA_FIELDS`）。

持久化数据格式、宿主接口与评分口径不因代码结构变化而改变；字段契约见 [HOST-API](HOST-API.md)，评分设计见 [AFFINITY-V3](AFFINITY-V3.md)。

## 接入宿主

由 `src/ui/host-mount.js` 的 `mountWorkspace` 完成：

- 顶层只声明 `inject: ['locale']`。cordis 4.1 的注入全部是必需项，若把 `subdsh` 列在顶层，没有该容器的宿主（npm 公开版 `@deepseek-ai/dsh` Web）会停在 “Failed to load plugins”，整个 DSH 无法使用（2026-11-16 在 0.2.2-rc.1 实测）。
- `ctx.inject(['subdsh'], …)`：宿主提供 `subdsh` 时注册 id `relationship-notes`、label、order 20 的子页面，与此前完全一致。
- 宿主没有 `subdsh` 时，`ctx.inject(['slots'], …)` 在原生侧栏注册 `sidebar.panellist` + `main` 面板（id 同为 `relationship-notes`）；若 `subdsh` 稍后出现，退路面板会被释放，避免出现两个入口。仍然禁止接管 `sidebar.workspaces`（`verify-v3.mjs` 检查）。
- 宿主上下文不支持 `ctx.inject` 时（测试替身等），退回直接调用 `ctx.subdsh.register`。

主题：样式中的宿主变量经 `src/ui/host-tokens.js` 的 `adaptHostTokens` 处理，在桌面版的 `--background` 等变量之后补上 Web 版的 `--dsw-alias-*` 令牌，两种宿主的浅色/深色主题都能生效。会话页三栏的响应式状态由纯函数 `src/ui/session-layout.js` 计算，断点与样式中的容器查询一致。

任何模块都不得自行向联系人发送消息。浏览器资料保存在本机 IndexedDB；模型请求仅由用户触发的流程送往已配置模型。桌面采集与发送只做过研究，见 `CAPTURE-RESEARCH.md`；未来的本机适配器应作为独立组件，不把 Windows 特有依赖引入浏览器模块。

## 分析 Web Worker（2026-11-27）

大体量聊天的整段分析（每日历程、会话分析、各时段评分、关系分析、互动评分、关系阶段）在 Web Worker 中预先计算，主线程只读缓存：

| 模块 | 职责 |
| --- | --- |
| `src/analysis/offload.js` | `createAnalysisOffload(E)`：包装 `OPS` 中的纯函数（按参数 / 联系人相关字段的引用做缓存键）、`warm(contact)` 后台预计算、`isReady(contact)`、`computeAsync`、消息精简（`slimMessages`）与结果还原（`rehydrate`，消息副本换回原对象）、Worker 侧 `runWorkerJob` |
| `src/analysis/worker.js` | Worker 入口，只打包分析纯模块；`build.mjs` 构建为压缩字符串 `ANALYSIS_WORKER_SOURCE`（约 51KB），运行时用 Blob URL 启动（与 PDF Worker 相同） |

构建产物 `client.js` 去空白并简化语法、保留标识符（约 2.5MB）；PDF.js 经动态 `import()` 在第一次导入 PDF 时才初始化（`loadPDFJS`）。

- `createPlugin` 一开始把 `E` 换成 `offload.engine`；所有视图与组件照旧同步调用。缓存命中直接返回，未命中时在主线程当场计算，结果始终正确。
- 消息数 ≥ 3000 且 Worker 可用时，应用外壳（`pages/shell`）在渲染后 `warm` 当前联系人（含来源筛选后的视图）；完成前「记录与评分」与「关系阶段」显示“正在后台分析”，页头脉搏图暂不显示，会话中的每日分数暂空，导入结果页显示“正在统计”。其他页面照常可用。
- 只有 AI 周评定（`affinityV3`）、关系画像或每日总结变化时，先返回同一份聊天上次的结果并在后台重算（stale-while-revalidate），存入每周 AI 结果时页面不会回到等待状态。
- Worker 不可用（测试、jsdom、宿主 CSP 禁止 blob Worker）或运行出错时自动退回主线程同步计算。
- 每个 `OPS` 条目的依赖字段已按实现核对：`CORE`（messages / self / target / interactionCorrections），时段与关系分析加 `affinityV3`，关系阶段加 `relationProfile` / `timelineAnalysis`。新增或修改这些函数读取的联系人字段时，必须同步更新 `OPS`。
- 来源筛选后的联系人按（联系人, 来源）缓存，避免每次渲染新建消息数组让缓存失效。

测试：`src/analysis/offload.test.mjs`（假 Worker，含 esbuild 式只读命名空间）、`test/analysis-worker-bundle.test.mjs`（执行 `client.js` 内嵌的 Worker 源码）、`test/workspace-dom-worker.test.mjs`（jsdom 中模拟 Worker，导入 4000 条消息观察等待与完成）。

## 历史

2026-11 至 2026-12 的旧版代码副本、备份与验证日志曾归档在 `docs/archive/`，已于 2026-12-20 删除，需要时从 git 历史恢复；现在只保留 `docs/archive/reviews/`（复审记录）与 `docs/archive/images/`（v2.3 公式图，仅作历史参考）。2026-12-26 的重构把单文件客户端 `src/workspace.js` 与根目录的 `*-service.js` 拆成上面的结构；更早的文档和 CHANGELOG 中的旧路径按当时原样保留。

## 检查与发布

| 命令 | 作用 |
| --- | --- |
| `pnpm run build` | 生成 `client.js`、`locale/*.json`；修改 `src/` 后必须重新构建并一起提交 |
| `pnpm test` | `verify-v3.mjs`：检查构建产物约束，并行运行 `src/` 与 `test/` 下全部 `*.test.mjs` |
| `pnpm run lint` / `format:check` | ESLint（只开能抓到真实错误的规则）与 Prettier |
| `pnpm run bench` | 大体量聊天的分析耗时 |

测试约定：控制器与页面用 `test/support/app.mjs`（真实状态与分析，只替换宿主接口）；用户可见流程用 `test/support/dom-harness.mjs` 在 jsdom 中运行构建产物。不要按源码文本断言行为。GitHub Actions（`.github/workflows/ci.yml`）在每次推送与 PR 上运行格式、lint、构建一致性、全部测试和打包预览。

发布源码与安装产物应来自同一版本；GitHub 源码不得含真实聊天、本人样例、媒体、备份、凭据及本机日志。归档仅用于保留历史来源，安装包应按 `package.json.files` 的明确清单分发，不把归档当可执行入口。

冻结源码并构建/验证后，可运行 `node tools/package-release.mjs --out <新的交付目录>`。工具按package.files匹配运行文件，并附带package、README、许可证和Markdown说明，排除依赖与历史归档；生成ZIP、SHA256和逐文件清单。已有同名ZIP时拒绝覆盖，源码时间晚于client时要求重新构建。可先加 `--dry-run` 审查文件清单。打包工具只用 Node.js 内置 `zlib` 写 ZIP（2026-11-19 起不再依赖 Windows PowerShell/.NET），跨平台可用，不是客户端运行依赖。

共享预览由纯模块 `src/profile/share-scope.js` 处理：可选择包含首尾日期的上海时区范围和1–500条上限，日期筛选时排除未知时间，单条仍裁为2000字符；预览不包含消息正文。`createProfileBridgeSnapshot(contact,options)`采用相同范围，默认维持最近500条。日期范围仅作用于聊天消息，当前有效且已确认的档案事实另行共享；界面应明确显示这个区别。
