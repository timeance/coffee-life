# Phase 0 源码审计

审计日期：2026-12-01，Asia/Hong_Kong。文档包：v1.0.0。本文是固定快照的源码结论；构建与运行结果另见 [TECH_VALIDATION.md](TECH_VALIDATION.md)。静态发现不记为运行 PASS/FAIL。

## 1. 输入、身份与证据

工作区起初为空，已从指定 ZIP 导入全部 15 个文件。原始 ZIP 未修改；现行 PRD、DECISIONS、DATA_CONTRACT、ROADMAP、ACCEPTANCE、TRACEABILITY、PHASE_0、启动提示词与 CHANGELOG 是执行依据，三份历史评审仅作溯源。尤其不能重新采用历史评审中“创建时间晚即视为盘点后消耗”或“恢复默认覆盖服务器”的旧建议。没有新发产品问卷。

下文 `R/` 指 `docs/phase0/01a231f9-674b-7490-b636-7db104f7bac0/roastbook/`，`E/` 指同会话目录下 `evidence/`。输入文件哈希见 [input_manifest.json](01a231f9-674b-7490-b636-7db104f7bac0/input_manifest.json)，Roastbook 初始状态见 [source_snapshot.json](01a231f9-674b-7490-b636-7db104f7bac0/evidence/source_snapshot.json)。

| 项目 | 官方身份 / 固定快照 | 主许可 | 本次深度 |
|---|---|---|---|
| Roastbook | `https://github.com/roastbook/app`；main；`b2acf7a21836607070201bac9e0b80ab6723318b`；2026-11-26 19:42:18 UTC | MIT，©2026 Michi | 深入源码、锁文件安装、构建、类型检查、既有测试；未启动应用/浏览器/数据库服务 |
| Brewlog | `https://github.com/jnsgruk/brewlog`；main；`c4c5ad537c575f75e00be13d2c552d0276f4cd1d` | Apache-2.0 | 深入服务端、库存、AI、权限及备份；未构建 |
| Beanconqueror | `https://github.com/graphefruit/Beanconqueror`；develop；`2d6aa37d5cdfaa39e601da5ef14c226643c5cd41` | GPL v3 正文 | 参数、本地存储、导出、AI 及素材；不是 release v8.8.2 的等同审计 |
| Timer.Coffee | `https://github.com/antonkarliner/timer-coffee`；main；`537b9b542bc4e17fe4549a2b8ff07f42b9945272` | GPL v3 正文 | 计时、本地 SQLite、Supabase、库存和冲突比较 |
| Open Beans | `https://github.com/thkleinert/open-beans`；main；`1258aea02bdf8097af9546bd029121cc6144be5d` | MIT，©2026 Thomas Kleinert | 当前 Workers/D1/R2 源码与全部 tree；可访问，不能沿用旧评审的访问失败结论 |

旧 `michidk/roastbook` API 指向同一仓库 ID 1283056936，现 canonical 名称是 `roastbook/app`。Roastbook 浅克隆、不递归子模块；核对了顶层、HEAD、分支、fetch/push URL、hooks/SSH 配置，没有额外 push URL、嵌入凭据或 `.gitmodules`。未改全局 Git 配置、ACL 或所有权。其他四仓的同类核对、维护时间及 86 处固定路径证据见 [替代候选审计](01a231f9-674b-7490-b636-7db104f7bac0/alternatives/ALTERNATIVES_AUDIT.md) 和 [证据索引](01a231f9-674b-7490-b636-7db104f7bac0/alternatives/EVIDENCE_INDEX.md)。

享咖小记及其他商业产品仅列为产品参考；本次没有启动浏览器，也没有获取其非公开源码或把既有评审的界面评价当成本次观察。未对这些产品作功能通过判断。

## 2. Roastbook 实际数据流

```mermaid
flowchart TD
  UI[React / TanStack Start 页面] --> RT[platform runtime.browser]
  RT -->|在线常规操作| SF[服务端 journal functions]
  RT -->|离线/读超时/待回放修改| LP[本地 PGlite journal]
  LP --> TX[领域 SQL + 图片 + outbox 同事务]
  TX --> SY[按序回放 / receipts / pull cursor]
  SY --> SF
  SF --> PG[PostgreSQL / owner context / RLS]
  DM[Demo edition] --> DL[本地 PGlite + 种子数据 + mock AI]
  DL -.不进入正式同步.-> LP
```

这个实现已有相当实质内容，不能概括为“没有本地库”或“只有时间戳 LWW”。也不能把它等同于本项目要求的正式纯本地模式。

| 边界 | 实际实现与路径 | 对本项目的影响 |
|---|---|---|
| 正式首次初始化 | `R/docs/offline.md`、`src/journal/local/edition.ts`：同步 journal 需要已登录在线 bootstrap/download；服务器预留 ID | 全新离线正式本地、无账户起步及以后迁入需要另设生产模式；不能只打开 Demo 开关 |
| 本地副本 | `src/journal/local/device-copy.ts`：Demo、既有选择或安装的 standalone 等决定是否保留副本；普通在线浏览器不总是本地读写 | 当前是服务端优先、条件本地副本，需改成本地作为核心读写来源 |
| 本地存储 | `src/journal/local/client.ts`：PGliteWorker、IndexedDB、Web Locks、BroadcastChannel；`migrate.ts` 运行同套 PG 迁移并加 outbox | 源码有真实事务与媒体机制。20 项上游运行测试通过的是进程内 PGlite，不是浏览器 worker/IndexedDB 持久化 |
| Demo | `docs/demo-mode.md`、`packages/journal-demo/src/edition.ts`：种子 journal、本地 ID、不参与同步；AI 返回预设结果；文档明确 Demo 不可安装且无正式 offline shell | 可研究共享 SQL 的本地执行方式，不能当正式免登录产品；文档所称约 5MB 压缩 PGlite 未在 Android 实测 |
| 回放与拉取 | `src/journal/local/sync.ts`、`src/lib/server/journal-sync.server.ts:187–274`：命令 ID 回执、记录值重放、增量/快照、pending rebase、失败按序重试、人工 retry/discard | 有成熟机制可学。服务器 PG 回放与账户隔离集成测试本次未执行；不能据本地测试宣称端到端同步通过 |
| 并发 | `src/journal/domain/shots-operations.ts:513–597`：baseRevision / updatedAt 检查、revision 增量及 WHERE 旧 revision，删除也可带修订；`shot-edit-form.tsx:94` 发送 baseRevision | 确有 CAS，不能误报纯 LWW。schema 部分 revision 可选、其他实体覆盖和同命令不同载荷绑定仍需逐操作核验 |
| 本地 ID | `docs/client-data.md`、`src/lib/journal-mutations.ts:30–36`：服务器 serial 序列按表预留；离线耗尽会拒绝创建 | 正式本地无服务器无限创建不能照搬；修改身份体系也影响回放、媒体路径和导入 |
| 退出 | `src/lib/sign-out.ts`：有未同步操作时要求先同步或 discard；完成退出删除本地 journal/owner keys | 与“解绑后可保护未同步数据并保留独立本地使用”有差距；不能直接保留该清理策略 |

## 3. PostgreSQL / SQLite 改造边界

实际计数：`schema.ts` 有 69 次 `pgTable(`，`drizzle/` 有 89 个 SQL 迁移文件；另有 225 个组件 TSX、66 个路由 TSX、148 个测试文件。这些是规模线索，不是要重写的行数、测试用例数或节省比例。

| 层 | 已见耦合 | 可保留部分 / 代价 |
|---|---|---|
| 连接/类型 | `src/db/connection.server.ts` 用 postgres-js；`src/db/index.ts` 暴露 PostgresJsDatabase；公开配置 `DATABASE_PROVIDER` 只接受 postgres | 不是改一项连接字符串；连接、事务接口、schema 和测试都要适配 |
| Schema/迁移 | `src/db/schema.ts` 的 pgEnum、serial、jsonb、numeric；PG 默认值/函数、外键、索引、触发器；`migrate.ts` 本地也执行 PG SQL | SQLite schema、迁移和历史数据转换必须单独验证，不能原样执行 89 份迁移 |
| 安全/事务 | `src/db/journal-context.server.ts:70–110` 的 advisory lock、`set_config`、`SET LOCAL ROLE`；`drizzle/0065_smooth_vance_astro.sql` 的 owner RLS | SQLite 需显式账户查询约束、事务串行与测试。删除 RLS 不是获得同等隔离 |
| 同步身份 | `nextval(pg_get_serial_sequence(...))`、generate_series、预留 ID、PG 回放 receipts | 数据库切换与纯本地身份改造互相影响，不宜局部强替换后称成熟同步仍自动成立 |
| 领域代码 | `src/journal/domain/portable-query.ts` 用 lower + LIKE；AGENTS/ADR 要求显式 owner 和 portable mutation batch | 上游确有可移植意图，不应断言所有领域代码都必须重写；但本次没有完成 SQLite adapter，也没有证明移植净收益 |
| 扩展 | ADR 提到 PG/D1；`vite.config.ts` 可加载 `extension/vite.mjs` | 当前公开 checkout 不含该 extension；未取得其实现/许可，不能以此宣称 SQLite/D1 支持已可用 |

本次没有证据证明用户需求必须采用 PostgreSQL。保留完整 Fork 的真实现状会引入 PostgreSQL；强行换库则要承担上表改造与回归。推荐换开发基底，而不是因 Fork 默认批准 PG，也不是先重写整个 Roastbook 数据层。SQLite 原语验证见 P01；完整服务资源、驱动和 Docker 未测。

## 4. PRD 覆盖与实际缺口

这里“已有”仅指找到实现；是否可直接使用仍受契约、许可和测试约束。

| 需求 | Roastbook 源码事实 | 处理与成本 |
|---|---|---|
| 母档案/批次/复购 | `src/db/schema.ts`、`src/journal/domain/bean-purchases.ts` 已分 beans / bean_purchases，日期/重量/价格可空，按批次汇总 dose | 有复用价值；盘点、批次业务字段与最终状态仍需补 |
| 库存/盘点 | purchaseUsageById 汇总冲煮 dose；未见本需求所需绝对盘点、因果覆盖、未知余额/冲突协议 | 属新增领域逻辑，不能把普通 SUM 当 S07/S14 已解决 |
| 状态与扣耗 | brews 具有剂量/配方等，但所审 schema 没有本项目 normal/failed/dial_in 语义 | 需要状态、草稿提交、统计与消耗一致规则；改造影响历史与复盘 |
| 设备/组合/参数 | Gear、gear set、brewing method、参数显隐、机器设定/修订与丰富高级字段；`src/lib/shot-parameters.ts`、`src/modules/brews/shot-form-values.ts` | 值得参考；PCM03/幻刺 Pro/粉碗、目标/设定/实测、未知值和预设需按契约确认。表单默认 false/none 不总等于用户真实测量 |
| 评分/感官 | `src/db/schema.ts:1483–1523` rating 为 1–5 整数；`src/lib/shot-sensory.ts` 为酸/苦/甜/body/astringency 五项，UI 0 转 null | 半星及六维需要修改；不能把 extraction balance 当 aroma 补齐第六维 |
| 快速复用/配方 | `src/modules/brews/shot-form-values.ts`、`src/journal/domain/shot-recipes.ts` 有参数复制、配方及部分设定历史 | 不应移除成熟能力；但要清空实测/评价/状态，验证独立字段 label/unit/type/value 快照，而非仅保存关联 ID |
| 时间/比较 | `src/components/shots/shot-timer.tsx` 有 performance.now 基准、暂停/重置/显示；历史、统计和差异组件已存在 | 大部分计时 UI 可参考；未证明手冲阶段、通用 Mark、跨刷新/后台恢复满足 B01/B02 |
| 国际化/主题 | 页面布局、深浅色、responsive class、labels 存在；表单/metadata/提示有大量英文硬编码，未找到成熟 i18n 框架边界 | 需要贯穿路由、表单、校验、空态与单位的资源化，不是加一个语言开关；U 类全部未做视觉/流程实测 |
| 包装识别 | `src/lib/server/ai-image-extraction.server.ts` 有提取流程；`ai-runtime.server.ts` 在服务端调用 provider | 改成客户端服务、独立模型/凭据、失败降级；不能直接搬入服务端日志/重鉴权存储 |
| 备份 | `src/lib/server/auth/jobs.server.ts` 的 exportJournal 输出 ZIP、JSONL、图片，排除令牌/回执等；AI 配置导出不含 Key | 已有服务端导出，不是“没有备份”；未找到本需求完整的免服务器客户端安全恢复、同步中旧备份恢复隔离链路 |
| REST/MCP/账户 | `src/lib/server/integrations/*`、`src/lib/server/mcp/*` 已实现，不是仅 roadmap；PG owner/RLS、媒体处理存在 | 若 Fork 保留须全面测隔离；独立路线按 D09 首版只做安全单用户私库，不引入这些公开接口 |

MCP 特别边界：`src/lib/server/mcp/settings.server.ts` 的 DEFAULT_POLICY 为 enabled=true、disabledTools=[]，`tool-policy.server.ts` 做逐工具屏蔽；catalog 包含写操作。已有 scope/授权也不等于“外部写默认关闭”。Fork 必须明确移除/拒绝写工具授权与执行并测试，不能仅隐藏设置入口。

UI 的局部提取也有依赖成本：`src/hooks/use-selectable-diffs.ts` 较接近纯 React 辅助逻辑；完整 shot form 同时依赖 journal read model、路由、server validation 和模块常量，不是可直接复制的独立组件。保留整套表单意味着带入较大边界，未证明比按本项目字段建一个渐进表单省维护。

## 5. 轻量替代候选的关键判断

| 候选 | 值得参考的实物 | 决定性差距 |
|---|---|---|
| Brewlog | `src/infrastructure/database.rs:16–55`：SQLite WAL/FK/busy timeout/SQLx；Roast/Bag、图片字节备份；服务端标准 image_url | 是在线 Axum/Datastar 应用，没有业务本地库/SW/outbox；库存删除不返还、扣量截零、盘点清 inventory_deducted，备份不保留该基准；部分 GET 公开、全库备份恢复，不能当个人私库隔离 |
| Beanconqueror | Ionic Storage 的 IndexedDB/原生 fallback、丰富参数和中英资源；客户端 fetch 文本 AI | Angular/Ionic/原生插件范围较大；视觉链路是 OCR 后文本，非 image_url；普通设置含 cloud_ai_api_key，而所审 export/ZIP 链没有排除该键；未见合要求的自托管同步 |
| Timer.Coffee | Flutter/Drift 本地 SQLite 和 offline partition；分段 ID/排序/UTC 锚点/lifecycle；图像清洗 | Supabase/Auth/Storage/Edge Function 不等于 SQLite 自托管；所谓 VersionVector 是单 device/version 排序，并不检测并发；冲煮与重量两条 Future 非同事务，内存去重不足；AI 非通用直连 |
| Open Beans | MIT React 参数卡、主题 tokens、小规模 UI | 当前 Workers/D1/R2；SW 空 fetch handler 不缓存；schema 仅 settings/tag/bean/recipe template/recipe，无本项目 Bag/Brew/库存/可靠同步；空口令配置 fail-open |

上述是固定路径行为，不将静态缺口写成“运行测试失败”。替代仓库未安装依赖或运行测试，未测不作为淘汰理由；淘汰完整 Fork 的依据是数据与部署边界。四仓详细路径、命令和许可抽查见 [替代审计](01a231f9-674b-7490-b636-7db104f7bac0/alternatives/ALTERNATIVES_AUDIT.md)。

## 6. 许可证、依赖与素材

目标项目仍按用户要求采用 AGPL-3.0。MIT/Apache 可复用不表示可以删除原通知；GPLv3 与 AGPLv3 组合应遵守各自条款，不能把所有第三方文件统一改标 AGPL。直接复制前固定文件、SHA、依赖闭包和第三方通知。本节是工程清单，未签发全量法律清关。

### Roastbook 的实际清点

锁文件隔离安装了 851 个 package name/version。逐份 package.json 读取许可字段及 LICENSE/NOTICE 文件存在性，结果见 [dependency_licenses.json](01a231f9-674b-7490-b636-7db104f7bac0/evidence/dependency_licenses.json)。851 项都有声明；这不代表 851 份许可正文、平台分支和所有二进制已全部复核。691 项 MIT、66 项 Apache-2.0，其余包括 ISC/BSD、OFL、MPL、LGPL 组合及 CC-BY 等。这里只审当前 Windows 安装集合，不是 Linux 镜像的最终 SBOM，也不是漏洞扫描。

| 项目 | 已见证据 | 采用边界 |
|---|---|---|
| 应用代码 | 根 LICENSE 为 MIT，保留 ©2026 Michi | 可提取许可清楚的代码，保留原通知；品牌/logo 不随之自动授权 |
| `@roastbook/ui` | 固定 Git commit `ade5b83ab566d8797e6b9fec28245c4f84f09337`，实际安装 LICENSE 与独立官方 LICENSE 均为 MIT；package version 0.1.0 | 不只依据应用根 MIT；选择组件后再核依赖。Bricolage Grotesque / Hanken Grotesk 5.3.0 各有 OFL-1.1 LICENSE，需保留字体通知 |
| `@roastbook/open-coffee-schema` | 0.4.0，MIT，已安装 LICENSE | 不表示其中任何外部资料/图片都已分别授权；仅按需要提取 |
| PGlite | 0.5.16，Apache-2.0，含 LICENSE | 运行时/分发通知随实际采用范围处理；不等同整套 Electric 服务许可结论 |
| sharp 二进制 | sharp 0.35.5 声明 Apache-2.0；`@img/sharp-win32-x64` 声明 Apache-2.0 AND LGPL-3.0-or-later | 不能只写 sharp=Apache 就结束；若再分发原生组件须核 libvips 等随附许可、源码/链接义务及 Linux 对应包 |
| 构建依赖 | lightningcss 1.33.0 / win32 native 为 MPL-2.0；caniuse-lite 数据 CC-BY-4.0 | 按最终分发/修改范围保留适用声明；不视为自动不兼容 |
| SCA 风味数据 | `src/lib/taste-tags.ts:1–32` 明确 `SCA_FLAVOR_WHEEL`；README 介绍官方轮；`drizzle/0087_sca-taste-tags.sql` 也包含相关迁移 | **不直接复用这组数据/图/分类。** 本项目明确自建通用中英词库；不能借根 MIT 假定第三方数据授权 |
| 示例图片/商标 | seed gear webp、public/营销资源，未取得逐项授权链 | 不整包复制；使用用户自有图片、独立素材或分别许可清楚的资源 |
| 可选私有扩展 | 当前 checkout 不含 extension | 未读实现/许可，禁止把它当免费可用依赖 |

### 其他候选与独立路线

Brewlog Apache，Beanconqueror/Timer GPLv3，Open Beans MIT；字体、风味数据、配方、声音、图标、模型及服务条款仍分别核。Beanconqueror 的 LLM wrapper MPL、原生 SDK 与模型不能按 JS wrapper MIT 一并清关；Timer 的贡献者署名也不等于所有配方/音效再分发许可。抽查未完成项已在替代报告列出，阻止原样复制，不阻止独立实现。

C 路线候选 Dexie 4.4.7 的官方 registry 声明 Apache-2.0，better-sqlite3 13.2.0 声明 MIT；元数据保存在会话目录。它们未在本次构建成正式应用。阶段开发时锁定实际采用版本、读随包 LICENSE、建立第三方通知；使用系统字体可避免不必要字体依赖。AGPL 网络使用场景的对应源码提供义务也要进入发布文档。

## 7. 三路线结论

A 完整 Fork：Roastbook 的构建、领域边界、CAS/回执/媒体值得肯定，成熟代码是真实收益；但正式本地、服务端 SQLite、AI 直连、盘点因果、评分/六维、完整恢复和 i18n 都触及核心。当前不能证明整包保留比轻底座更省维护，且保留公开实现需要 PG 例外。

B 部分复用：小的 MIT 纯 helper、比较/参数 UI、主题或计时展示可以逐个评估；完整表单/同步层不按“可拔插模块”看待。没有做第三个提取原型，所以不能声称已证明某组件可零成本移植。备选成立的前提是实际提取后依赖少、许可清楚、回归小。

C 独立开发：首选轻量本地 PWA + 可选单实例 SQLite 服务，按已确定领域协议实现最小同步；不复制 SCA 数据，不拼接 Angular/Flutter/React 多套运行时。代价是同步和安全恢复由本项目负责，不能以两个原型替代完整验收。推荐及停止门槛见 [总报告](PHASE_0_REPORT.md)。
