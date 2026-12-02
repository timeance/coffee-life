# Phase 0 轻量候选源码审计

审计日期：2026-12-01（Asia/Hong_Kong）。范围：Brewlog（重点）、Beanconqueror、Timer.Coffee、Open Beans。**仅调研；无业务开发、原型、依赖安装、候选构建/运行、浏览器启动、推送、部署或 PR。** Roastbook 未研究，交由主代理。

已读 `AGENTS.md`、`docs/PHASE_0.md`、`DECISIONS.md`、`PRD.md`、`ACCEPTANCE.md`、`DATA_CONTRACT.md`、`ROADMAP.md`、`TRACEABILITY.md`；采用当前用户裁定：SQLite 优先、客户端标准 OpenAI-compatible 直连、本地免登录与可选同步、包装识别在 Alpha。主代理告知两个原型已完成，本子任务没有增加原型。

模型要求为 `gpt-6.1-sol`、推理档位 `high`；本子任务工具接口不能切换或读取当前模型/档位，因此不将该要求写成已核验事实。

## 1. 独立结论与路线影响

**仅比较本次四个候选，C（独立轻量本地底座 + SQLite 同步服务）优先于完整 Fork，B（少量明确模块复用）可作为实施手段或备选。** 理由是以下实际架构与数据语义差距，不是工具失败或没有构建环境。这个结论不代替主代理对 Roastbook、两个既有原型及全局路线的综合判断，也不说明 C 的同步已经通过验收。

| 候选 | 完整 Fork 判断 | 部分复用边界 | 对 C/B 的意义 |
|---|---|---|---|
| Brewlog | 不推荐作为本需求完整基底：SQLite 在服务端，核心读写依赖在线 Rust 服务；缺少正式离线客户端和同步协议，库存与权限还有语义冲突。 | 若最终需要 Rust 服务端，可评估 SQLx/SQLite 连接、迁移组织、图片处理与备份事务思路；提取 DTO/AI 消息形状也有参考价值。不能把库存、权限、备份原样搬入。 | 是有价值的 SQLite 在线服务参考；不能据其轻量部署推出“本地优先改造很小”。[B02] [B06] [B08] [B12] [B20] [B26] |
| Beanconqueror | 本地记录与专业参数丰富，但 Angular/Ionic/Capacitor、原生插件、数据模型和硬件范围较重；本次未见完整自托管同步实现证据。 | 参数字段、显隐/历史复用思路、少量纯 TS 校验/文本 AI 传输模块；优先独立参考后选择边界清楚的模块。 | 可以避免漏掉实际咖啡参数，但不适合把整个应用当轻量 PWA 底座；导出凭据问题须先修。[C01] [C02] [C05] [C12] [C13] |
| Timer.Coffee | 不是单纯计时器，现有 Flutter/SQLite + Supabase + Firebase/购买/账号链路；与轻量 SQLite 自托管、通用客户端 AI 差距明显。 | 分段模型、UTC 时间锚点、暂停/后台恢复与图像去元数据处理可参考；Dart 代码仅在选择 Flutter 时才有直接复用价值。 | 计时方案参考较强，库存和同步实现不应复用为可靠性核心。[T01] [T05] [T07] [T10] [T12] [T14] |
| Open Beans | 仓库可正常读取，不能再因历史访问失败排除；但当前是 Workers/D1/R2 在线应用，实际业务仅豆子与参数配方卡片，缺主要库存/冲煮历史/同步能力。 | MIT 下的小型 React 参数卡、主题 tokens、交互组织；替换服务端自动保存边界并处理未知值。 | 轻量 UI 局部参考优于完整 Fork；当前不是浏览器 SQLite 或 Docker SQLite 底座。[O01] [O02] [O03] [O06] [O09] [O11] |

本次没有找到“已证明可直接满足本地免登录 + 图片 + 可靠可选同步 + 客户端视觉 AI”的完整候选。C 路线仍须由主代理现有原型/后续验证证明 S03–S10、S14–S16；不能因候选有缺口便把独立开发的风险视为已解决。

## 2. 官方身份、固定版本与维护快照

仓库身份、默认分支、SHA、许可标识和完整 Git tree 来自 GitHub 官方 API（通过 GitHub 连接器），并与隔离 clone 的 HEAD 对上。以下是审计时快照，不承诺默认分支随后不变。每仓原始记录在 `metadata/*-connector.json`，release 查询在 `metadata/*-releases.json`。

| 候选 / 官方仓库 | 审计分支 | 固定 SHA | 主许可证（已读文本） | 当前维护证据 |
|---|---|---|---|---|
| [jnsgruk/brewlog](https://github.com/jnsgruk/brewlog) | `main` | `c4c5ad537c575f75e00be13d2c552d0276f4cd1d` | Apache-2.0 | 该提交 2026-12-01 09:50:02 UTC，更新 WebAuthn 依赖；release 列表本次返回空，不能说没有其他发布方式。 |
| [graphefruit/Beanconqueror](https://github.com/graphefruit/Beanconqueror) | `develop`（默认） | `2d6aa37d5cdfaa39e601da5ef14c226643c5cd41` | GPL v3 正文 | 该提交 2026-11-14 08:31:50 UTC；最新 API release 为 `v8.8.2`，2026-11-11 发布。**审计的是 develop，不将其等同 v8.8.2。** |
| [antonkarliner/timer-coffee](https://github.com/antonkarliner/timer-coffee) | `main` | `537b9b542bc4e17fe4549a2b8ff07f42b9945272` | GPL v3 正文 | 该提交 2026-11-21 10:50:34 UTC，版本提交 `v 3.10.3`；`pubspec.yaml` 为 `3.10.3+493`；release 列表返回空。[T01] |
| [thkleinert/open-beans](https://github.com/thkleinert/open-beans) | `main` | `1258aea02bdf8097af9546bd029121cc6144be5d` | MIT，Copyright 2026 Thomas Kleinert | API `pushed_at` 为 2026-08-17；release 列表返回空。仓库公开、未归档，完整 tree 可读。[O12] |

四个仓库本次 API 都显示 `public`、`archived=false`。`pushed_at` 是仓库级活动，不等于本次默认分支提交时间，也不构成维护质量保证。未用 star 数推断成熟度。

### 2.1 隔离与信任核对

- 所有文件都在本目录；源码分别位于 `sources/brewlog`、`sources/beanconqueror`、`sources/timer-coffee`、`sources/open-beans`。
- 使用浅 clone、`--filter=blob:none`、不递归子模块；大型仓库采用 sparse checkout，避免视频、截图等大媒体。保留完整 tree 元数据；没有把 sparse 工作树误说成全部媒体都已审计。
- clone/checkout 使用仅本次命令生效的 `-c core.hooksPath=NUL`，不修改全局配置。逐仓核对 top level、HEAD、`status --short --branch`、fetch/push remote、有效 `core.hooksPath`/`core.sshCommand`、submodule 配置和 `.gitmodules`。
- 四仓均为固定 SHA 的 detached HEAD，状态仅 `## HEAD (no branch)`；origin 的 fetch/push URL 均为上表官方 HTTPS `.git` 地址。未发现额外 push URL、有效 hooksPath/sshCommand、`.gitmodules` 或 gitlink 子模块。
- 原始命令/退出状态在 `metadata/{candidate}.json`；终检在 `metadata/final_source_checks.json`。`.gitmodules` 的退出码 128 表示该路径在已读取的 Git tree 中不存在，不是 clone 失败。

直接匿名 GitHub API 曾返回 403 rate limit；Open Beans 一次连接被关闭。改用 GitHub 连接器成功取得元数据并克隆。**这些错误没有用作否定候选的证据。**

## 3. Brewlog 深入审计

### 3.1 真实架构与 SQLite 的位置

实际链路是浏览器表单/Datastar → Axum 路由/服务 → SQLx repository → **服务器上的 SQLite 文件**；AI 是 Rust `reqwest` 请求外部模型，图片存服务器数据库，备份由服务器导出。Rust/Axum/Askama/SQLx 的依赖可在 `Cargo.toml` 定位；不是浏览器 SQLite-WASM，也不是本地客户端 + 同步服务器。[B01] [B02] [B12] [B17] [B20] [B26]

`src/infrastructure/database.rs:16–55` 已使用 WAL、外键、5s busy timeout、单连接池及 SQLx migrations。它为低运维的 SQLite 在线服务提供合理出发点；本次未启动服务，因此不评价实际吞吐、启动耗时、内存或数据库抗并发表现。[B02]

前端 `templates/base.html:61–64` 从 CDN 装载 Datastar，源码 tree 未见业务本地库、service worker 离线缓存或持久化待同步队列。页面有 manifest 与主题 localStorage，**这不等于离线业务持久化**。即使用户将服务只绑定 localhost，手机也不能因此获得无需服务的离线记录能力。[B20] [B26]

完整 Fork 若改为本地优先，至少要增加/替换：客户端业务数据层、离线应用资源、稳定本地身份、媒体本地存储、持久化操作队列、服务器修订与幂等协议、冲突/墓碑、纯本地迁入与解绑保护。这里的核心工作不在“把 PostgreSQL 换成 SQLite”；它本来就用 SQLite，缺的是**离线客户端和同步语义**。[B02] [B07] [B26] [B29]

### 3.2 实体与 PRD 覆盖

| 能力 | 源码事实 | 对本项目的缺口 / 复用限制 |
|---|---|---|
| Coffee/Bag | `roasts` 与 `bags` 分离，一种 Roast 可有多袋；烘焙日期可空。[B03] [B04] | 可参考母档案/批次关系；购买币种价格、渠道、开封/储存/养豆等缺少对应字段。袋重量/剩余为必填 `f64/REAL`，不能原样表达未知库存。 |
| 设备 | Gear 仅 grinder/brewer/filter_paper 分类，Brew 关联磨豆机、器具及可选滤纸。[B03] [B05] | 缺设备组合、粉碗/压粉等模板和轻量自定义字段历史语义。 |
| 冲煮 | 粉量、磨豆机刻度、注水体积/温度、时间、QuickNote 等；表单会读取最近记录初始值。[B05] [B28] | 固定字段偏手冲；缺目标/实测分离、意式出液与通用打点、失败/调磨、六维评价、正式 Recipe/草稿结构。不能因能录 brew_time 就称实时计时通过。 |
| 历史 | Brew 有已保存的数值；详情使用关联的现设备名称；timeline 另存部分详情。[B05] [B27] | timeline 快照不等于完整设备/字段/配方历史快照；修改、重建后的语义需验证。 |
| AI 识别 | 已有 bag scan 提取、可选字段、返回 UI signals/JSON 的预填路径。[B16] [B17] [B19] | 可参考“提取后人工确认”；客户端直连、独立文本/视觉配置、凭据清除与导出排除均不是现状。 |
| 图片/备份 | 服务器图片字节进入 version 2 JSON 备份；恢复在事务内。[B12] [B14] | 是有图备份基础，不是已满足 S10 的客户端完整恢复；见下文库存基准及并发快照缺口。 |
| UI | 英文模板、暗/亮/系统主题、响应式样式与 manifest。[B20] | 中英 i18n、手机完整流程、桌面对比、无障碍与 U01–U05 未运行验证，不能据模板存在判 PASS。 |
| REST/MCP | 有大量 REST 读写、图片、备份与管理路由。[B26] | REST 不等于同步；所审 tree/路由未发现 MCP 实现。不能默认公开这些写入端点。 |

### 3.3 库存：已有投入值得参考，但不可按本契约直接复用

`brews.rs` 在新增/更新时用 `BEGIN IMMEDIATE`，并记录 `inventory_deducted`；跨袋修改和剂量修正有专门对账逻辑。已有上游测试覆盖相同更新重试、扣减上限、盘点后修正、跨连接等。这些是实在的源码证据，不因本次未执行而抹掉其价值。[B06] [B07] [B09] [B11]

但下列差异直接影响 A03/A04、S05/S07/S10/S14，不应当作“再补 UI”即可解决：

1. **删除冲煮不返还库存。** `src/infrastructure/repositories/coffee/brews.rs:395–408` 只 DELETE；上游测试 `tests/server/brew_inventory.rs:101–102` 还明确断言库存保持扣减后的值。本项目要求修改/删除按真实消耗修正，两者语义不同。[B08] [B11]
2. **负库存被截断。** 扣减使用 dose 与 remaining 的较小值，再 `MAX(...,0)`，不会保留不足的真实消耗余额；DATA_CONTRACT 明确不能用静默截零掩盖问题。[B06]
3. **新建重试不等于更新重试。** 插入由服务器生成自增实体 ID；请求没有本地稳定 Brew ID/op ID，未见唯一幂等键处理。不能用“相同更新已幂等”的测试推出“响应丢失后重复 POST 不重复建/扣”。[B07] [B29]
4. **盘点是覆盖余额并重置旧扣减额度。** `bags.rs:177–184` 将该袋全部历史 `inventory_deducted` 清零；没有盘点实体、覆盖消耗集合、base revision 或因果未知状态。在线单写锁不证明晚到离线冲煮已经/尚未包含于盘点；S14 仍需重新设计边界。[B09] [B10]
5. **备份未保留库存修正基准。** `BackupData` 用公开 `Brew`，未包含 `inventory_deducted`；恢复 SQL 也没有写该列，迁移默认 0。因此恢复后余额可以相同，但下一次对旧记录减少剂量的行为与备份前可能不同，不能宣称完整业务语义 round-trip。[B05] [B10] [B12] [B13]
6. **库存与显示历史不是同一原子操作。** Brew 插入事务完成后才写 timeline，失败只记录 warning。若复用，应明确重建策略与历史事实来源；不能把 timeline 当库存事实账本。[B27]

以上为静态确定的实现行为/契约差异，**没有伪报运行 FAIL**。现有事务与测试可供研究，实际业务库存应按本项目契约验证，不能原样搬运。

### 3.4 AI：协议有参考价值，调用位置与安全边界必须改变

- `InferenceProvider::OpenAiCompatible` 已与 OpenRouter 分开，前者不发私有工具；消息支持 `image_url`，90s timeout，Bearer Key 可选。这证实它不是“只能用 OpenRouter”。[B16] [B17]
- 但 `reqwest::Client.post(provider.url())` 在服务器执行；配置来自服务端启动参数/环境。URL 直接使用配置值，不负责把用户 Base URL 安全归一化成 `/chat/completions`。它不能证明客户端 CORS/HTTPS、`/v1`/自定义路径拼接或双模型独立配置已满足。[B16] [B17]
- scan prompt 明确请求 web search，并尝试补充烘焙商/产品资料；本项目包装识别要求以可见信息为依据、未知留空，不需要商品检索。不能直接采用该 prompt 与 OpenRouter search 工具语义。[B18]
- 非 2xx 会把 provider 原始响应 body 加到 AppError；复用前须做脱敏、长度约束与可观察错误分类，不能默认上游错误内容安全。[B17]
- `extract_bag_scan` 返回表单 signals/JSON，再由后续流程保存，是可参考的人工确认分离点；本次没有用真实包装、模型 Key 或端点测试，不保证识别效果。[B19]
- 当前 CSP 的 `default-src 'self'` 且未另设 `connect-src`，保留该前端时客户端调用外部 AI 还需明确连接策略；CDN 脚本与宽松脚本执行策略也须纳入客户端 Key 风险评估，不能把服务器安全假设照搬到本地 Key。[B20] [B21]

建议只参考请求 DTO、图像消息形状、提取结果可选字段与确认流程；若 C 选用 JS/TS 客户端，移植 Rust 完整 AI 服务通常不如建立一个小的标准客户端模块清楚。无需供应商适配器体系，也不应引入默认 AI 代理。

### 3.5 权限与多用户：账户存在不等于个人数据隔离

业务表未包含 owner/user_id，authenticated user 主要保护写操作；Brew list 和图片 GET 没有鉴权提取器，整体 router 未见统一认证墙。`list_brews` 可列全部记录，图片按 entity_type/id 返回。**这是公开读取、登录写入的在线日志模型，不能当作本项目安全单用户私库或隔离多租户。**[B03] [B21] [B31] [B32]

备份/恢复/reset 虽要求登录，但作用于全库；不是按用户隔离。[B15] 若以其为未来同步服务基础，必须补上所有读、媒体、API 与全局管理操作的授权边界；未验证前不应直接对外开放。MCP 不在已审实现中，无法拿它替代本项目的只读 MCP 验收。

### 3.6 备份与部署维护

备份显式包含 images/thumbnail bytes，且不列 session/token/auth 表或 AI provider 配置；这是良好范围起点。导出逐表查询，未在同一读事务中形成一致快照；恢复先要求空库、再事务插入。`version` 字段在所审恢复入口没有兼容版本拒绝逻辑；图片按多态引用直接插入，完整性仍需验证。此外存在上面的库存基准丢失问题。[B12] [B13] [B14] [B15]

Dockerfile 是多阶段 Ubuntu 构建与 chisel runtime，最终非 root，SQLite 路径 `/data/brewlog.db`，没有服务端 PostgreSQL 依赖。构建会 apt 安装工具、管道运行 rustup、下载 `latest` Tailwind 和 chisel；`build.rs` 执行 git/Tailwind 并可能写占位 CSS；`.mise.toml` 有 sudo apt、Chrome/Chromedriver 安装及会改写文件的格式化命令。`scripts/bootstrap-db.sh` 会构建并通过已认证 CLI 写示例数据。均已静态读过，**全部未执行**。[B22] [B23] [B24] [B30]

源码 tree 未见 Compose 或定时备份编排，不能把 Dockerfile 等同已经满足 B04/D12。可将“单进程 + SQLite 文件”作为运维参考，但真实资源、快照备份、恢复、反向代理/HTTPS、版本升级回滚均未实测。

## 4. Beanconqueror：本地专业参数参考与明确复制限制

### 4.1 代码证据

`src/main.ts:35–45` 的 Ionic Storage driver 顺序是 IndexedDB → Cordova SQLite → LocalStorage；`UIStorage` 存取业务对象。本地数据基础是真实存在的，不能因为它不是 SQLite-WASM 就否定其本地价值，也不能把原生 SQLite fallback 当作本需求的 SQLite 同步服务。[C01]

Bean 字段包含购买/烘焙/开封/最佳日期、价格、附件、状态、评分、产地混豆信息等；Brew 保存粉量、设备标识、毫秒计时、首滴/闷蒸、评分/杯测等丰富参数。相关冲煮的使用重量可聚合计算，适合作为避免漏字段的参考。[C11] [C12] [C14]

但 Bean 构造器用 0 初始化重量/价格，Brew 设备从当前 storage 获取；没有因此证明 Coffee/Bag 分离、未知 null、设备/字段标签单位快照满足 DATA_CONTRACT。专业杯测、冰冲、冷冻、蓝牙/机器接入等现成范围也显著超出本项目主流程。[C11] [C12] [C13]

AI 云端模块是少见的可关注边界：`CloudLLMConfig` 支持 custom Base URL，`fetch` 从客户端发出，30s abort；通用传输主要为纯 TypeScript。但 `CloudLLMMessage.content` 是 string，数据链路先通过 Capacitor Camera/MLKit OCR，再把文本交给云端；不满足本项目视觉 `image_url` 基线。custom URL 只移除尾 `/` 然后附加 `/chat/completions`，仍需定义 `/v1` 与完整 endpoint 的输入约束，并验证 CORS、HTTPS、错误脱敏及独立文本/视觉配置。[C05] [C06] [C07] [C08] [C09] [C10]

### 4.2 直接复用前的阻塞

1. **导出 Key。** `Settings.cloud_ai_api_key` 是普通设置字段；`UIStorage.export()` 遍历所有存储键，只清空 Visualizer 用户名/密码。`buildExportZIP()` 克隆这份数据直接写 JSON；所审链路没有排除 cloud AI Key。按源码，已配置的非空 Key 有进入 JSON/ZIP 的路径，违反本项目 A11/A12/C02。未使用真实 Key 验证，也无需真实 Key 才能识别此静态缺口。[C02] [C03] [C04]
2. **备份覆盖范围。** 现有 JSON/ZIP 与导入失败后安全副本回写机制值得参考；不能视为完整含图/版本/原子恢复已验证。所审 ZIP 构建主体打包 storage JSON；附件实际文件、清理语义、损坏包大小限制及回滚完整性仍需沿最终选中模块验证。[C04] [C19]
3. **同步。** 本次审阅本地存储、导入导出、业务/AI 模块与完整 tree，未找到能证明本项目可靠自托管双向同步的实现证据；分享/导入、设备连接或后台 async 操作不等于 S03–S16。
4. **PWA/原生耦合。** 相机 OCR、文件、硬件等依赖 Capacitor/Cordova；测试脚本是 Karma ChromeHeadless，不应在未授权时启动。Android app 的成熟能力不自动证明浏览器 PWA 等价。[C10] [C16]

中文/英文资源文件存在，主题与参数显示可作为结构参考；没有测试翻译完整性或 U01–U05。若 C 最终不用 Angular/Ionic，不建议为了复用几个组件引入整个框架。[C20] [C16]

## 5. Timer.Coffee：计时参考强，SQLite/Supabase 边界不能混淆

当前固定版本有 Flutter、Drift、原生 SQLite 和浏览器 SQLite WASM executor；不是纯远程应用。`account_data_store.dart` 有无当前 session 时持久化 offline partition，以及后续 Supabase anonymous claim/handoff，说明其本地/账号迁入已有实作投入，不能简单称“必须登录才可用”。但其运行配置、默认匿名登录、媒体与迁入绑定 Supabase，未证明无服务器完整核心流程与本项目安全迁入已通过。[T01] [T02] [T03] [T04]

可参考的模块是：

- `BrewStepModel` 的稳定步骤 ID、order、duration；计时屏幕有 UTC 冲煮/步骤锚点和 lifecycle listener，elapsed 可依据锚点重算。这比单纯每秒自减有更明确的后台恢复依据，但后台/杀进程恢复和 Android 真机表现本次均未测。[T05] [T06] [T07] [T08]
- 标签识别前重新编码图片，限制像素、缩放、重建 RGB 并移除拍照元数据，可借鉴隐私处理。[T10]

不能原样复用为本项目核心的部分是：

1. **识别是 Edge Function。** `BeansLabelParserClient` 调用 Supabase `parse-coffee-label`，带 session/Authorization，而非用户 Base URL/Key 直连标准视觉 API。该客户端的存在不证明后端函数源码、部署和限额机制都随仓库开源；完整 tree 本次没有包含对应 Edge Function 源码。[T09]
2. **VersionVector 不等于并发保护。** 它只保存 `{deviceId, version}`，比较先看数值，同值按设备 ID 字典序决胜；没有每设备计数映射，也没有并发状态。Bean sync 据此整行 upsert；遇到并发字段修改并不保留两方冲突，不能通过 S03/S04/S07/S14。这个结论来自实现，不是名称推断。[T11] [T12]
3. **库存是独立余额更新。** `updateBeanWeightAfterBrew` 读取 packageWeight、扣减并 clamp 到 0，再保存 Bean；`BrewCompletionWriteGate` 同时启动 Brew 与重量两条 future，并非同一数据库事务。`_recordedStatUuids` 是内存 Set，不能作为持久化幂等/跨设备一致性证明。修改/删改的返还逻辑也须结合盘点因果重审。[T13] [T14] [T15]
4. **数据导出不是已验证完整备份。** 有本地 JSON dump，但现有用户导出还调用 `export-user-data` Edge Function、邮箱 OTP 等链路；本次未找到客户端全量含图离线恢复已通过的证据。不能因有 export 命名就判 S10 PASS。[T16]
5. **自托管不能仅替换一个 URL。** Supabase SDK、数据库表、Auth、Storage/Functions 链路和权限策略需要对应服务；默认复用会带来非 SQLite 服务器体系。用户未批准 PostgreSQL 例外，不能因客户端用 SQLite 就说已满足服务器 SQLite 优先。[T01] [T04] [T09] [T11]

若最终选择 TS/React 的 C 底座，Dart 的平台服务和 StatefulWidget 不适合直接移入；独立按同一时间语义实现小计时模块，通常比桥接两套 UI/runtime 更清楚。配方数据、名称、图标、声音不随算法思路一起自动获得复制许可。

## 6. Open Beans：可访问，但当前不是本地优先轻底座

当前官方源码已变为 React/React Router + Cloudflare Workers + Drizzle D1，图片用 R2；不能沿用旧 Flask/本机 SQLite 描述。`app/db/index.ts` 直接使用 `cloudflare:workers` 的 `env.DB`，`wrangler.jsonc` 绑定 D1/R2。[O01] [O11]

`public/sw.js` 明确是无缓存 pass-through，fetch handler 为空；仅让 Android 可安装，不承担离线资源或业务队列。因此 A12/S01/S02/X02 未实现本需求所需的本地模式，不能将 PWA manifest 与 SQLite-derived D1 推论成浏览器本地 SQLite。[O03]

Schema 实际只有 app_settings、tag、bean、recipe_template、recipe；bean 仅品牌/名称/图/归档/整数评分，配方仅几项参数。没有 Coffee/Bag 批次、真实冲煮事件、库存账、设备快照、同步状态和 AI；这些缺口来自完整 64 项 tree 与 schema，不是访问限制。[O02]

较合适的复用候选是 `RecipeCard.tsx` 的四项参数卡、触摸交互、主题 tokens 和主题跟随系统。卡片 400ms debounce 后调用服务端 action，缺持久化离线待保存状态；默认值/slider clamp 不能被当作用户真实实测值，直接复制会违反未知值与目标/实测分离。适合提取 UI，数据写入边界必须换成本项目自己的小模块。[O06] [O07] [O08] [O09]

共享口令配置为空时 worker 显式 fail-open；配置后也只是全实例口令，非隔离多用户。不能直接当作安全同步服务器。`scripts/export-data.py` 只是旧 SQLite → D1 的 SQL 迁移，不包含完整图片备份/版本校验/恢复。[O04] [O13]

MIT 源码可在保留版权与许可下复用；Google Fonts 的 DM Sans/Outfit、图标与截图另查来源/许可，离线时还须本地化资源或使用系统字体。[O08] [O12]

## 7. 许可证、依赖与素材的可复用门槛

### 7.1 主许可证不能一律改成 AGPL

| 候选 | 已核实的义务与边界 |
|---|---|
| Brewlog | Apache-2.0 第 4 条要求附许可、保留适用声明、标记改动，原分发若有 NOTICE 则保留适用通知。AGPL 目标项目采用其代码时仍履行 Apache 条款，不能移除来源。本次 tree 未见项目 NOTICE；依赖仍须各自处理。[B25] |
| Beanconqueror、Timer.Coffee | 根 LICENSE 为 GPL v3 文本，不能因 GPL 就断言与 AGPLv3 不兼容；第 13 条明确允许组合，同时原 GPL 部分仍受 GPL 约束，AGPL 网络交互要求适用于组合。这不是获得把上游所有文件统一改标 AGPL 的权利。没有把 LICENSE 末尾的模板示例当作项目实际选择“or later”的单独证据。[C18] [T20] |
| Open Beans | MIT 要保留 Copyright 2026 Thomas Kleinert 与许可声明；可用于 AGPL 目标项目，但必须保留第三方许可。[O12] |

这些是基于所读许可文本的工程合规边界，不是全项目法律清关。直接复用前必须固定**实际提取文件、依赖闭包、版权声明、素材清单**；本次未对任何候选签发全量依赖/素材可分发证明。

### 7.2 固定版本依赖抽查

可重复脚本 `collect_dependency_licenses.py` 从本次 lockfile 解析版本，读取官方 crates.io/npm/pub.dev 元数据；对小的 crate/pub 包仅在内存中读取压缩包内 LICENSE，不安装、不执行包脚本，也不保留整包。详情、错误、原始下载地址和 SHA-256 在 `metadata/dependency_licenses.json`，成功读到的许可文本在 `metadata/dependency_licenses/`。这是**核心依赖抽查，不是完整 SBOM 或漏洞审计**。

| 候选 | 已核实范围 | 仍阻塞直接完整复制的事项 |
|---|---|---|
| Brewlog | lock 中 SQLx `0.9.1`、Axum `0.8.9`、Askama `0.16.1`、image `0.25.10`、reqwest `0.12.28`/`0.13.4`、WebAuthn `0.6.2` 等固定版本。registry 成功返回 Axum MIT、reqwest MIT OR Apache-2.0、webauthn-rs/core MPL-2.0 的声明。 | 部分 registry/静态包读取出现 `URLError(FileNotFoundError...)`，部分包无独立 LICENSE 文件；Askama/image/SQLx 本次抽查未完成，不可据错误断言不兼容。Cargo.lock 共 514 包记录（含 dev/平台分支），并未全部清查。 |
| Beanconqueror | exact-version npm 声明：Angular `21.2.9`、Ionic `8.8.4`、Capacitor core `8.6.0` 为 MIT；MLKit wrapper `8.0.0` 为 MIT；zip.js `2.8.26` 为 BSD-3-Clause；`@capgo/capacitor-llm 8.0.11` 为 MPL-2.0。 | 声明不是已审全部原生二进制、模型与 SDK。LLM/MediaPipe/模型权重、原生 OCR、硬件 SDK、来自 SheetJS CDN 的 xlsx tarball 与传递依赖须按最终保留范围审查；不能把 wrapper 的 MIT 等同云/系统服务或模型权重许可。 |
| Timer.Coffee | 已读取 `supabase_flutter 2.12.0` 与 `sqlite3_flutter_libs 0.5.42` 的 MIT LICENSE；`image 4.8.0` 有 MIT LICENSE 及额外 `LICENSE-other.md`，后者列 JPEG 等代码的其他来源/许可。 | `drift 2.31.0` 包超过本次 6MB 有界读取上限，未继续拉取，许可内容本次未核验；不据此否定 Drift。pubspec 的 Git override、Flutter/native runtime、Firebase、购买插件和服务条款未全审，不能承诺即取即用。 |
| Open Beans | package-lock 与 exact-version npm 声明一致：React `19.2.8`、React Router `8.3.0`、Cloudflare Vite plugin `1.49.0` 为 MIT；Drizzle `0.45.2` 为 Apache-2.0；Wrangler `4.116.0` 为 MIT OR Apache-2.0。 | Workers/D1/R2 是运行服务边界，npm 开源许可不代表可以原样本地自托管这些托管产品。仍需最终依赖闭包与资源审查。 |

MPL-2.0 不是本次认定的自动 No-Go；应保留对应文件级义务并检查具体组合条件。若只参考参数/交互思路而不复制实现或资源，能避免将大批与需求无关的运行依赖一起带入。

### 7.3 素材与数据

- **风味分类**：Beanconqueror 有带固定层级与颜色的 `src/data/cupping-flavors/cupping-flavors.json`，README 还提 SCA 杯测；本次未取得能确认该词库/配色全部来源与授权链的单独证明。不能断言它一定侵权，也不能当作主 GPL 自动清关。符合本项目约束的做法是独立维护中英通用词库，不复制其风味轮图/分类数据。[C15]
- **字体/图标**：Beanconqueror tree 有 BalooTamma2/Karla 字体，未找到随这些文件的独立 OFL 证据；直接携带前需补证或使用自行许可清楚的字体。Timer.Coffee 的 `ProviderLabelSans-OFL.txt` 明确 OFL 1.1，须保留该独立许可及改名等要求；不能因此推及所有字体。[T18] [T21]
- **Timer.Coffee 配方/声音/图标**：seed JSON、audio、CoffeeTimerIcons、贡献者署名都在 tree；`assets/CONTRIBUTORS.md` 明确有他人配方和图标贡献，但署名不等于所有素材拥有独立、明确的再分发许可。不整包复制，按所选内容补来源或替换；算法思路不要求复制这些资源。[T17] [T21]
- **Brewlog/Open Beans 外部资源**：Datastar CDN、Google Fonts、应用商标/logo、截图和示例咖啡资料分别清查；主代码开源不自动授予第三方商标/包装照片权利。当前没有发现强制付费代码门槛的源码证据，也不保证模型、云服务或应用商店能力免费。[B20] [O08]

## 8. 验收映射：静态证据与运行验证分开

本次严格按用户“仅必要源码审查”收敛；不执行候选测试、不新建业务演示。下表状态描述**所审实现对本需求的覆盖**；有实现但未运行只记 PARTIAL，明确缺实现记 NOT_IMPLEMENTED；实际设备/网络/构建验收另记 BLOCKED。不存在把源码阅读标成业务 PASS 的情况。

| 验收范围 | Brewlog | Beanconqueror | Timer.Coffee | Open Beans |
|---|---|---|---|---|
| A01/A02 母档案、批次、未知值 | PARTIAL：Roast/Bag 已分离，但必填重量/其他字段缺口 | PARTIAL：资料丰富，未知 0/母档案关系不合契约 | PARTIAL：Bean/SQLite 已有，母档案与批次未证明 | PARTIAL：仅简单 Bean，无 Bag |
| A03/A04 库存；S07/S14 盘点因果 | PARTIAL：在线事务已有，删改/截零/盘点差异明确 | PARTIAL：用量聚合已有，因果盘点未证明 | PARTIAL：独立余额更新/截零/并发缺口 | NOT_IMPLEMENTED |
| S01/S02 本地免登录持久化 | NOT_IMPLEMENTED：仅服务端业务库 | PARTIAL：本地 driver 存在 | PARTIAL：离线 partition/SQLite 存在 | NOT_IMPLEMENTED：SW 明确不缓存 |
| S03–S06/S09/S15/S16 可选可靠同步/迁入 | NOT_IMPLEMENTED：未见同步协议 | NOT_IMPLEMENTED：未找到所需完整同步实现 | PARTIAL：Supabase/迁入有实现，但并发比较不满足契约 | NOT_IMPLEMENTED |
| A11/X05 客户端文本+视觉 AI | PARTIAL：服务端标准消息可参考，客户端未实现 | PARTIAL：文本直连+OCR，视觉 image_url 未实现 | PARTIAL：Edge Function，非通用直连 | NOT_IMPLEMENTED |
| S08/S10 图片/完整备份/恢复 | PARTIAL：有图 JSON/事务，库存基准与一致快照缺口 | PARTIAL：导入导出已有，Key 排除/媒体完整性缺口 | PARTIAL：JSON 导出与媒体服务，不是本地完整恢复证明 | PARTIAL：R2 图片及旧库迁移，不是完整备份 |
| S11/S12 历史字段/设备/配方语义 | PARTIAL：数值已保存，完整快照缺口 | PARTIAL：丰富参数，设备活引用 | PARTIAL：已有记录/配方，完整快照未证 | NOT_IMPLEMENTED：主要为可变配方卡，无 Brew 历史实体 |
| B01/B02 分段/意式实时辅助 | NOT_IMPLEMENTED：brew_time 字段不等于计时器 | PARTIAL：毫秒参数/计时相关实现，真实流程未测 | PARTIAL：分段/锚点已有，未证明本项目意式 Mark/目标实测 | NOT_IMPLEMENTED |
| S13 私有读取/授权隔离 | PARTIAL：写认证，公开读/全库操作不合私库要求 | PARTIAL：本地模型；不把分享当安全多用户同步 | PARTIAL：账号分区/依赖远程策略，服务端 RLS 未审 | PARTIAL：单共享口令，未配置时 fail-open |
| X03 SQLite 服务端与维护 | PARTIAL：服务端 SQLite 有代码，部署未测 | NOT_IMPLEMENTED：本地存储不是同步服务器 | PARTIAL：本地 SQLite；现同步服务器体系不是 SQLite 路线 | PARTIAL：D1 不是既有 Docker 自托管 SQLite |
| X06/U01–U05 UI、中英、主题 | PARTIAL：主题/布局，英文模板 | PARTIAL：中英资源/专业 UI | PARTIAL：Flutter/localizations/计时 UI | PARTIAL：主题/轻 UI，英文 |

运行验收统一边界：X01 构建/上游测试、X04 Android 冷启动/后台/数据持久化、X05 真端点/CORS/HTTPS/凭据清除、U01–U05 实机操作，以及全部 S 类运行场景均 **BLOCKED（本子任务未执行，范围/浏览器/真机/依赖约束）**，而非 FAIL。主代理可合并自己的两个原型证据，但不得将它们冒记为这些候选已真实通过。

唯一明确 PASS 的是仓库身份/固定 HEAD/信任边界检查与证据路径行号完整性检查；它们不代表功能通过。

## 9. 给主代理的收敛建议

1. **C 首选有源码依据**：四个候选没有一个同时提供可直接采用的本地免登录、可靠可选同步、客户端视觉直连与库存契约。C 能避免改造多套不匹配的数据层；前提仍是主代理的既有原型对最高风险点有真实证据。不要因为独立开发而自建通用同步平台、插件系统或 AI 代理。
2. **B 控制在有净收益的小模块**：若选 React，可具体评估 Open Beans 的主题/参数卡；若选 TS，可评估 Beanconqueror 的部分参数/纯传输逻辑，但不要搬入 OCR 原生栈、Key 导出逻辑或风味数据；Timer.Coffee 的计时语义/图像清洗可参考。实际复制文件之前再审所需最小依赖闭包，避免拼 Angular/Flutter/React 三个 runtime。
3. **Brewlog 不是失败候选**：它证明了单服务进程 + SQLite、Roast/Bag、图片及 JSON 备份、标准图像消息这条轻在线路线可以形成完整应用。它适合服务端组织参考；若完整 Fork 仍须新建离线客户端和同步核心、修正库存/备份语义及私有读取，净收益目前没有证据优于 C。
4. **不额外提出新原型**：主代理已完成两个原型，本报告以路径、契约差异与补测门槛交付。下一步是把既有证据合并到 PHASE_0_REPORT/路线提案并等待用户批准，不开始 Alpha。

## 10. 交付与复核方法

- `ALTERNATIVES_AUDIT.md`：本报告。
- `EVIDENCE_INDEX.md`、`metadata/evidence.json`：固定 SHA、源码路径、行号、官方永久链接、文件 SHA-256。
- `metadata/*-connector.json`、`*-releases.json`：官方 API 身份/版本/tree/维护快照。
- `metadata/{candidate}.json`、`final_source_checks.json`：clone 命令结果、路径、HEAD、状态、remotes、hooks/SSH/submodule 核对。
- `metadata/dependency_licenses.json` 及 `dependency_licenses/`：固定核心依赖抽查、明确失败与少量许可原文。
- `collect_sources.py`：可用匿名官方 API 重新观察；也可 `--snapshot --clone` 使用已保存官方快照。已存在仓库只读核对，不 reset/fetch/覆盖。
- `read_source.py`：按固定 snapshot 读取行号；sparse 外文本用 git show，可能触发只读 blob 下载。
- `collect_dependency_licenses.py`：核心依赖许可的有界读取，不安装依赖。
- `evidence_catalog.py`：核对固定 HEAD 和每个引用的路径/行号，生成索引及终检元数据。
- `EXECUTION_LOG.md`：真实执行命令、结果与未执行项。

在本目录执行：

```powershell
python read_source.py brewlog src/infrastructure/repositories/coffee/brews.rs 395 408
python read_source.py timer-coffee lib/utils/version_vector.dart 70 75
python evidence_catalog.py
```

完整 source 路径与行号链接见 `EVIDENCE_INDEX.md`；以下引用全部固定到本次 SHA。

<!-- PINNED_SOURCE_LINKS -->
[B01]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/Cargo.toml#L1-L56
[B02]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/database.rs#L16-L55
[B03]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/migrations/0002_coffee.sql#L14-L50
[B04]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/domain/coffee/bags.rs#L45-L91
[B05]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/domain/coffee/brews.rs#L80-L114
[B06]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/repositories/coffee/brews.rs#L65-L143
[B07]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/repositories/coffee/brews.rs#L198-L240
[B08]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/repositories/coffee/brews.rs#L395-L408
[B09]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/repositories/coffee/bags.rs#L171-L219
[B10]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/migrations/0009_brew_inventory.sql#L1-L4
[B11]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/tests/server/brew_inventory.rs#L80-L151
[B12]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/backup.rs#L61-L147
[B13]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/backup.rs#L445-L476
[B14]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/backup.rs#L572-L588
[B15]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/system/backup.rs#L11-L75
[B16]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/ai.rs#L65-L127
[B17]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/ai.rs#L219-L305
[B18]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/infrastructure/ai.rs#L39-L63
[B19]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/coffee/scan.rs#L23-L102
[B20]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/templates/base.html#L1-L64
[B21]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/mod.rs#L26-L70
[B22]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/Dockerfile#L1-L71
[B23]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/build.rs#L1-L52
[B24]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/.mise.toml#L1-L44
[B25]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/LICENSE#L89-L128
[B26]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/mod.rs#L20-L114
[B27]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/services/brews.rs#L26-L38
[B28]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/coffee/brews.rs#L50-L90
[B29]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/domain/ids.rs#L6-L19
[B30]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/scripts/bootstrap-db.sh#L1-L33
[B31]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/images.rs#L154-L183
[B32]: https://github.com/jnsgruk/brewlog/blob/c4c5ad537c575f75e00be13d2c552d0276f4cd1d/src/application/routes/api/coffee/brews.rs#L353-L377
[C01]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/main.ts#L35-L45
[C02]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/uiStorage.ts#L144-L157
[C03]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/classes/settings/settings.ts#L259-L272
[C04]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/uiExportImportHelper.ts#L73-L118
[C05]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/cloud-llm-communication.service.ts#L16-L26
[C06]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/cloud-llm-communication.service.ts#L92-L132
[C07]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/cloud-llm-communication.service.ts#L191-L230
[C08]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/cloud-llm-communication.service.ts#L286-L319
[C09]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/cloud-ai-bean-import.service.ts#L162-L181
[C10]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/aiBeanImport/camera-ocr.service.ts#L1-L16
[C11]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/classes/bean/bean.ts#L21-L96
[C12]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/classes/brew/brew.ts#L50-L111
[C13]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/classes/brew/brew.ts#L247-L280
[C14]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/components/bean-information/bean-information.component.ts#L228-L240
[C15]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/data/cupping-flavors/cupping-flavors.json#L1-L55
[C16]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/package.json#L1-L20
[C17]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/pnpm-workspace.yaml#L1-L18
[C18]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/LICENSE#L552-L561
[C19]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/services/uiStorage.ts#L238-L253
[C20]: https://github.com/graphefruit/Beanconqueror/blob/2d6aa37d5cdfaa39e601da5ef14c226643c5cd41/src/assets/i18n/zh.json#L1-L12
[T01]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/pubspec.yaml#L1-L120
[T02]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/database/connection/web.dart#L6-L26
[T03]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/database/connection/native.dart#L9-L15
[T04]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/database/account_data_store.dart#L44-L126
[T05]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/screens/brewing_process_screen.dart#L150-L158
[T06]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/screens/brewing_process_screen.dart#L702-L765
[T07]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/screens/brewing_process_screen.dart#L1190-L1224
[T08]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/models/brew_step_model.dart#L1-L32
[T09]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/services/clients/beans_label_parser_client.dart#L17-L68
[T10]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/services/clients/beans_label_parser_client.dart#L72-L106
[T11]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/providers/coffee_beans_provider.dart#L816-L938
[T12]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/utils/version_vector.dart#L5-L75
[T13]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/providers/coffee_beans_provider.dart#L1091-L1138
[T14]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/services/brew_recording_service.dart#L45-L79
[T15]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/services/brew_recording_service.dart#L140-L154
[T16]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/lib/services/data_export_service.dart#L104-L156
[T17]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/assets/CONTRIBUTORS.md#L1-L11
[T18]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/fonts/ProviderLabelSans-OFL.txt#L1-L25
[T19]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/ios/ci_scripts/ci_post_clone.sh#L1-L23
[T20]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/LICENSE#L552-L561
[T21]: https://github.com/antonkarliner/timer-coffee/blob/537b9b542bc4e17fe4549a2b8ff07f42b9945272/pubspec.yaml#L135-L173
[O01]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/db/index.ts#L1-L19
[O02]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/db/schema.ts#L7-L63
[O03]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/public/sw.js#L1-L5
[O04]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/workers/app.ts#L103-L148
[O05]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/lib/images.server.ts#L3-L32
[O06]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/components/RecipeCard.tsx#L31-L116
[O07]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/routes/bean.tsx#L52-L114
[O08]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/root.tsx#L16-L95
[O09]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/app/app.css#L1-L19
[O10]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/package.json#L5-L38
[O11]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/wrangler.jsonc#L7-L33
[O12]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/LICENSE#L1-L21
[O13]: https://github.com/thkleinert/open-beans/blob/1258aea02bdf8097af9546bd029121cc6144be5d/scripts/export-data.py#L1-L31
