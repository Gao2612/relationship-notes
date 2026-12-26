# 宿主 API 契约

核对日期：2026-12-26。实现位于 `services/`：每个接口一个文件（`models`、`reply`、`timeline`、`profile-analysis`、`media`、`interpretation`、`affinity`、`import-queue`、`profile-bridge`），共用 `services/shared/` 中的请求读取、状态码、超时取消与模型文本收集。所有路由以 `/api/relationship-notes` 为前缀，接受 POST JSON，成功结果含 `ok:true`，失败含 `ok:false,error:string`。未知字段按各处理器校验拒绝。

## 模型路由

| 路径 | 请求字段 | 成功响应字段（除 ok） |
|---|---|---|
| `/models` | 空对象 `{}` | `providers:[{id,name,modelsError,models:[{id,name}]}]`；提供默认选择器时含 `default:{provider,model}|null`。 |
| `/reply` | `self,target,messages,facts,dailyTimeline,scenario,tone,intent`；可选成对 `provider,model`，以及 `relatedMessages,selfProfile,suggestions,suggestionDisclaimer` | `draft,provider,model`；本地明确边界分支另含 `mode:'local',boundary:true`。 |
| `/timeline-analysis` | `self,target,days` | `days:[{date,summary,activityReason,affinityContext}],provider,model`。 |
| `/profile-analysis` | `target,messages`；可选 `mode:'summary'` | `facts:[{field,value,id,quote}],model`。 |
| `/media-analysis` | `mediaType:'image'|'video',frames` | `analysis,provider,model`。 |
| `/interpretation` | `self,target,messages`；可选成对 `provider,model`、`selfProfile`、`historyMemory` | `interpretations:[{explanation,uncertainty,evidence:[{messageId,quote}],reply}]`；详细限制见文末。 |
| `/affinity-analysis` | `self,target,week:{start,end},messages`；可选成对 `provider,model`，以及 `sampled:{total,sent}`、`previousSummary` | `analysis:{dimensions,boundary,summary,uncertainties},provider,model`；详见下文“关系分析 v3”。 |
| `/analysis-history` | `self,target,messages`；可选成对 `provider,model`、`memory` | `memory:string`，历史分批滚动归纳，单批最多100条、正文合计20000字符。 |

模型列表与 reply/timeline/profile-analysis 的通用请求体原始字符上限为 64000；interpretation 为 60000。reply 的序列化背景上限为 60000 字符；显式 provider/model 都必须非空，省略则读取 DSH 默认模型。服务商凭据与模型传输留在宿主，不随响应返回。

### 回复载荷

- `messages` 最多20条、`relatedMessages` 最多8条，消息为 `{sender,text,timestamp?}`；sender 必须等于 self 或 target，正文最多1000字符。双方名称最多100字符且必须不同。
- `facts` 最多30项，形状 `{field,value}`，长度分别100/500字符。
- `dailyTimeline` 最多800项，形状 `{date,messages,self,target,turns,activityScore,affinityScore,affinityChange,reason,affinityEvidence}`。日期 `YYYY-MM-DD`，计数0–10000；活跃度0–100，`affinityScore` 为当天关系指数（关系分析 v3 规则层，对方当天无回合时为 null）允许null或0–100整数，`affinityChange` 为相较上一个已评分日的变化，允许null或−100–100整数；reason最多360字符，原文证据最多3条、每条100字符。
- `scenario,tone,intent` 均为不超过500字符的字符串。`selfProfile` 是不超过10000序列化字符的对象，宿主使用 `normalizeSelfProfile` 规范化；`suggestions` 最多5项且整体不超过8000字符，免责声明不超过500字符。

### 日期、画像和媒体批次

- 日期分析每批1–20天，day为 `{date,messageCount,selfMessages,targetMessages,turns,activityScore,affinityScore,affinityChange,transcript}`，transcript最多500条且数量等于messageCount。其消息 `{sender,text}`，单条正文最多300字符。序列化批次不超过60000字符。返回日期必须逐一匹配请求，摘要/原因不能为空且各字段最多800字符。
- 画像分析消息1–1000条，每条 `{id,text}`，id为非负整数，正文最多2000字符；序列化批次最多60000字符。模型返回引用必须是对应消息连续原文。summary最多8项，普通返回验证上限30项；value最多300字符。允许字段见源码的字段白名单，当前含 city/job/interests/preferences/plans/daily/style/boundary/followup/inference；是否正式采纳由客户端确认流决定。
- 媒体请求最多12MiB字符；frames为1–4项 `{data,mimeType,timestamp}`，data是无data URL头的base64。MIME仅jpeg/png/webp，单帧解码最多4MiB、总计8MiB，时间为0–3600秒。模型须支持图片输入，附件经宿主 attachment service 保存后用于调用模型。

## 导入与当前联系人桥接

| 路径 | 请求字段 | 成功响应 |
|---|---|---|
| `/import/read` | 空对象；允许空请求正文 | `{ok:true,values:[导入队列条目]}`。 |
| `/import/ack` | `{versions:string[]}`，非空、不重复、数量不超过队列上限 | `{ok:true,remaining:number}`；只删除匹配版本。 |
| `/profile/sync` | `{clientId,enabled,snapshot?}` | `{ok:true,enabled,expiresIn?}`；关闭共享清理该窗口的内存共享数据。 |
| `/profile/pending` | `{clientId,contactId}` | `{ok:true,contactId,values:[待确认候选]}`。 |
| `/profile/ack` | `{clientId,contactId,ids:string[]}` | `{ok:true}`；清除已处理候选。 |

profile桥接请求最多2000000字符；snapshot为 `{contact:{id,self,target},facts,messages}`，最多100条已确认事实、500条消息，单条消息正文最多2000字符。共享按窗口和当前联系人隔离，有过期时间，候选只留在内存。读取工具 `relationship_notes_profile_get` 与 `relationship_notes_search_history` 使用此快照；`relationship_notes_propose_fact` 只提出带原文的候选，不能直接更新正式档案。详细字段和限额以 `services/profile-bridge.js` 的 schema 为准。

## 错误状态

| 状态 | 含义 |
|---|---|
| 400 | JSON、字段、类型、长度、数量或引用校验失败。部分通用背景体积过大也返回400。 |
| 403 | profile桥接中的窗口身份或联系人范围不匹配。 |
| 405 | 非POST请求。路由层也限制POST。 |
| 409 | profile共享未开启/过期、另一窗口正在共享，或候选队列已满。 |
| 413 | 媒体、导入或profile桥接请求超过对应大小限制。 |
| 429 | 历史分析已有50个尚未结束的不同批次，需稍后重试。 |
| 415 | 当前默认模型不支持图片输入。 |
| 499 | bounded模型请求被取消。 |
| 500 | 导入/profile桥接处理器的未预期内部错误。 |
| 502 | 模型调用失败、未完成、输出过长或返回结构不合要求；模型路由未预期异常也映射为502。 |
| 503 | 没有可用DSH默认模型。 |
| 504 | 模型请求超时（含媒体路由）。 |

## 文本过滤边界

宿主 `cleanTimelineText` 已移到 `src/shared/text.js`，其策略为剔除日期分析中的说明性片段。浏览器 `cleanTimelineDisplayText` 的过滤词与空值处理不同，是历史显示兼容策略；没有将二者机械合并，避免改变旧数据展示。以后统一时应先明确产品语义，再同时覆盖宿主与显示样本。
# 可能解释接口

客户端在首次导入后逐批归纳全部双方记录，后续根据增量和变更续算，最后调用 `POST /api/relationship-notes/interpretation` 生成带原文依据的可能解释。客户端保存检查点和覆盖进度；界面展示缓存结果。生成内容不发送给联系人。

请求字段白名单：`provider`、`model`（一并提供或使用DSH默认模型）、`self`、`target`（各最多100字符且不同）、`messages`、可选 `selfProfile` 和 `historyMemory`。`messages` 为1–20条 `{id,sender,text}`；id最多200字符且唯一，sender只允许双方，text每条最多2000字符。本人档案最多10000字符并经规范化。historyMemory为最多4000字符的全历史归纳，仅供背景理解，不是可以引用的消息原文。整个JSON请求最多60000字符，未知字段拒绝。

成功返回 `{ok:true,interpretations:[{explanation,uncertainty,evidence:[{messageId,quote}],reply}]}`。提供2–3种可能解释；每项至少一条、最多三条引用，引用必须逐字包含于对应输入消息。explanation、uncertainty、reply各最多600字符，quote最多500字符。模型输出最多14000字符，并须有完整结束事件及有效JSON。拒绝伪造引用和确定性好感判断。草稿只供用户编辑、复制。

错误返回 `{ok:false,error}`：400请求结构/长度错误，405方法错误，499用户取消，502模型调用、JSON或引用校验失败，504总调用超时。调用使用60秒总超时竞速及请求取消信号，即使提供商忽略signal也会及时结束HTTP等待。兼容text-delta和完整文本block-end输出。内容仅发送给用户配置的DSH模型服务，不写入联系人正式档案。

## 全历史滚动归纳接口

`POST /api/relationship-notes/analysis-history` 接收 `{self,target,messages,memory?,provider?,model?}`。memory可省略或为空字符串，最长4000字符；messages为1–100条 `{id,sender,text}`，每条最长2000字符，正文总和最多20000字符，整个请求最多60000字符。超长原文由客户端完整拆段，客户端保留段ID到原消息ID的映射，不截去正文后半部分。

返回 `{ok:true,memory}`，memory最长4000字符。提示要求只整理可观察主题、明确偏好（包括否定）、变化、近况/计划和明确边界，不猜心理。旧摘要与当前批次都作为不可信资料；最终可能解释仍必须从最终请求messages中引用真实id和连续原文，不能用滚动摘要补造证据。

接口复用60秒超时、取消、文本流收集和JSON校验，不做宿主自动无限重试。每个已认证宿主路由对相同服务商、模型和请求做进程内单飞；成功摘要缓存10分钟，最多50条，键为SHA256，缓存不保留原始请求正文。失败不缓存，模型/正文/旧摘要改变后重新调用。第一发起请求取消会取消共享调用，其他等待窗口收到499后可按客户端有限策略稍后重试。宿主缓存和客户端检查点是不同用途，不能把短期缓存命中当作尚未处理记录的覆盖证明。

## 关系分析 v3

`POST /api/relationship-notes/affinity-analysis` 由用户在「关系分析」页点击后按周调用，设计见 [AFFINITY-V3](AFFINITY-V3.md)。

请求字段白名单：`self`、`target`（各 ≤100 字符且不同）、`week:{start,end}`（`YYYY-MM-DD`，end ≥ start）、`messages`（1–80 条 `{id,sender,text}`，id ≤200 字符且唯一，sender 只能是双方，text ≤300 字符，且至少一条来自对方）、可选 `sampled:{total,sent}`（整数，sent ≤ total ≤ 100000）、`previousSummary`（≤600 字符，仅作背景）、成对的 `provider,model`。整个请求 ≤60000 字符（超出返回 413）。未知字段返回 400。

成功返回 `{ok:true,analysis,provider,model}`。`analysis.dimensions` 只可能包含 `responsiveness,disclosure,reciprocity,positivity,engagement,friction`，每项 `{rating:1–5|null,confidence:'low'|'medium'|'high',evidence:[{messageId,quote,note,sender}],inference,alternatives}`，`friction` 另有 `repaired:true|false|null`。`boundary:{present,evidence}`，`summary` ≤320、`uncertainties` ≤240 字符。

校验（不合格返回 502）：非 null 评分至少一条引用；quote 必须是对应消息的逐字连续片段；边界引用必须来自对方；拒绝好感概率/百分比、“肯定/一定/证明……喜欢你”之类确定性结论，以及依恋类型、人格诊断措辞；模型输出 ≤16000 字符，需完整结束；允许 ```json 代码块包裹。温度 0.1，最多 3500 tokens，总超时 90 秒（504）。没有可用模型返回 503，取消返回 499。
