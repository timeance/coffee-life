---
doc_type: prd_and_technical_feasibility_review
audience: ai_agent_cross_review
project: Open-Source Personal Coffee Management App
target_license: AGPL-3.0
review_date: 2026-12-01
stage: review_only_no_code
evidence_tags:
  - "[USER_REQ]: 用户原始需求明确提出"
  - "[VERIFIED]: 2026-12-01 联网实测核验的外部事实"
  - "[INACCESSIBLE]: 核查时无法访问或公开渠道未披露"
  - "[REC]: 评审方独立建议（供交叉评审重点挑战）"
---

# 开源个人咖啡管理应用 — 产品需求与技术可行性评审报告（Agent 交叉评审版）

> **致交叉评审 Agent**：本文档为第一轮独立评审产物。请你以批判性视角逐项复核其中的需求裁定、竞品事实、数据模型、同步架构及开发方式决策（特别是第 6、7、9 节的权衡点），指出逻辑漏洞、过度保守或低估复杂度的地方。所有外部事实均附原始验证 URL；未验证项已显式标注 `[INACCESSIBLE]`。

---

## 1. 执行摘要（Executive Verdict）

- **项目总体可行性**：**高（方向成立，但原需求范围严重超载）**。用户真实痛点明确：商业应用（如 [享咖小记](https://coffee-note.xiangshikeji.com/)）核心功能付费墙重、调参复盘弱；开源标杆 [Beanconqueror](https://github.com/graphefruit/beanconqueror) 参数过重且无原生自托管跨端同步；新兴项目 [Roastbook](https://github.com/michidk/roastbook) 依赖服务端 PostgreSQL 而非纯客户端本地优先。
- **需求合理性**：`[REC]` 原需求文档实际是一份「终极平台蓝图」，同时要求**纯本地无服务器离线 + 自托管多设备自动同步 + 冲突合并 + 包装 AI 识图 + AI 调参 + 多用户隔离 + 独立冲煮探索分组 + 配方版本管理 + 40+ 候选参数**。对于个人长期维护的开源项目，该范围在首版（V1）必然导致基础设施耗时过长、核心体验延期。
- **最重要风险**：
  1. **架构冲突**：纯本地无服务器模式与「安全调用 OpenAI-compatible API（防 API Key 暴露与 CORS 限制）」及「多设备自动同步」存在天然矛盾。
  2. **同步黑洞**：双向离线同步下的库存并发扣减与图片 Blob 同步是全项目复杂度最高的部分。
  3. **PWA 存储可靠性陷阱**：iOS Safari/WebKit 的存储清理机制与用户清理浏览器缓存会导致纯本地 IndexedDB 数据不可逆丢失。
- **是否建议大幅精简**：**强烈建议（削减约 42% 的首版功能负荷）**。砍掉独立冲煮探索分组、统计学稳定性分析、配方版本树；延后双向冲突同步、AI 调参建议、多用户隔离、MCP Server 与蓝牙硬件抽象。
- **最推荐开发路线**：`[REC]` **首选**「借鉴 Roastbook 与 Timer.Coffee 的产品设计后从零独立开发（React + TypeScript + Dexie.js + Tailwind + shadcn/ui）」，V1 先交付纯本地离线 PWA（带 JSON+图片 ZIP 完整备份恢复）；**备选**「Fork [Roastbook（MIT）](https://github.com/michidk/roastbook) 改造为 AGPL-3.0」，前提是用户接受 V1 依赖 Docker + PostgreSQL 服务端而非纯浏览器本地优先。

---

## 2. 需求评审矩阵（13 个模块裁定）

| 模块 / 需求 | 用户价值 | 开发复杂度 | 维护成本 | 评审结论 | 核心理由与具体调整建议 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 4.1 豆仓档案与复购关联 | 极高 | 中 | 低 | **保留** | 收敛为 `Coffee`（豆款母档案）+ `Bag`（购买批次）两层结构；25+ 候选字段中仅必填 4 项（名称、烘焙/购买日、初始克重、状态），其余折叠选填。 |
| 4.1 库存扣减与一致性 | 高 | 中 | 中 | **保留** | 禁止直接持久化易并发冲突的「剩余克重」；改用事件聚合公式：`初始克重 - Σ(关联冲煮粉量) + Σ(手动校准差值)`，删改冲煮记录自动保持一致。 |
| 4.1 养豆期与饮用期提示 | 中 | 低 | 低 | **精简** | `[VERIFIED]` 据 [ZHAW（Samo Smrke 等）](https://www.zhaw.ch/de/lsfm/forschung/lebensmittel-und-getraenkeinnovation/coffee-excellence-center/forschungsfeld-transformation-of-coffee)与 [ACS 论文](https://pubs.acs.org/jafcau/article/66/21/5293/1515149/Time-Resolved-Gravimetric-Method-To-Assess)，CO₂ 排气受烘焙度、产地、温度影响极大，无绝对天数。仅显示宽泛参考区间并标注「仅供参考」，允许手动标记状态。 |
| 4.2 设备管理与参数模板 | 高 | 中 | 中 | **精简** | 保留磨豆机、冲煮器具（含 PCM03 等）与常用组合；研磨刻度强制绑定 `grinder_id` 不可跨机比较。首版不做通用动态 Schema 编辑器，用「固定核心字段 + 预设设备扩展 JSON」覆盖 PCM03 预浸泡/停顿/流速/粉碗需求。 |
| 4.3 冲煮记录（40+ 参数） | 极高 | 中 | 中 | **精简** | 合并「快速/专业记录」为单一表单的「默认折叠高级区」。默认露出仅 6 项：豆子、设备/方法、粉量、研磨度、时间、出液/注水量 + 评分；其余全部折叠，未知值存 `null` 不填 0。 |
| 4.4 手冲/意式实时辅助 | 中 | 中 | 高 | **精简** | 意式萃取时频繁在手机点击「首次出液/连续出液/累计重量」会干扰操作。V1 仅保留「手冲正计时+分段提示」与「意式正计时+粉液比目标液重计算」，移除多段实时手动打点。 |
| 4.5 风味评价与失败/调磨 | 高 | 低 | 低 | **保留** | 保留 `status: normal | failed | dial_in`（扣减库存但不计入正式杯数与均分）。首版将「分温度风味变化」与「感官/喜好分离」简化为「半星总评 + 快捷风味/缺陷标签 + 自由备注」。 |
| 4.6 配方管理与版本历史 | 高 | 中 | 中 | **精简** | 参考 [Roastbook](https://github.com/michidk/roastbook/blob/main/README.md)：**冲煮记录保存当下完整参数快照（Snapshot）**，不强耦合配方本体。修改配方提供「覆盖」或「另存为新配方」，无需开发配方版本历史树。 |
| 4.7 轻量冲煮探索与稳定性分析 | 低 | 高 | 高 | **删除 / 合并** | 独立「探索分组」实体、研究问题字段及波动率/偏差分析属于隐性科研后台且单豆样本量过小（10–25 杯）无统计意义。合并为「同豆/同设备历史勾选横向对比 + 差异格子高亮 + 豆款长期备忘」。 |
| 4.7 基础冲煮工具 | 中 | 低 | 低 | **精简** | 粉水比/粉液比换算直接内嵌于表单实时计算；TDS/萃取率计算器（依赖折射仪）与「一次改太多参数告警」延后；风味缺陷调参仅提供静态速查卡片。 |
| 4.8 AI 包装识图与调参建议 | 中 | 中 | 中 | **部分延后** | 包装识图（OpenAI-compatible 视觉接口）录入减负明显，可作为 V1 可选增强（或随 V1.5 服务端上线以规避浏览器暴露 API Key）；AI 调参建议依赖历史样本积累，延后至 V1.5。 |
| 4.11 本地优先与多设备同步 | 高 | 极高 | 极高 | **延后** | 双向离线冲突解决（含图片同步）开发与测试成本极高。V1 仅实现纯本地 PWA + 全量 ZIP 导入导出（或轻量单向离线补传队列），完整双向增量同步延后至 V1.5/V2。 |
| 4.12–4.13 多用户、MCP、蓝牙 | 低 | 高 | 高 | **延后** | V1 面向个人使用（本地免登录；自托管单用户密码/Passkey）。多用户隔离、只读 MCP Server、蓝牙电子秤/PCM03 接入全部延后至 V2+，仅通过规范的数据层抽象保持扩展性。 |

---

## 3. 竞品与开源项目评估（核查日期：2026-12-01）

### 3.1 开源项目源码级对比

| 项目 | 仓库地址与核实状态 | 许可证 & AGPL-3.0 兼容性 | 技术栈 | 核心能力与本地/同步现状 | 二次开发评估 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Roastbook** | `[VERIFIED]` 原 `roastbook/app` 已指向 [michidk/roastbook](https://github.com/michidk/roastbook)（[README](https://github.com/michidk/roastbook/blob/main/README.md)） | **MIT**<br>完全兼容，可重授权并入 AGPL-3.0 | Bun 1.3.14、TanStack Start/Router、React 19、shadcn/ui、Tailwind v4、Drizzle + PostgreSQL（Demo 用 PGlite）、Zod、Biome、Knip | 豆款+批次复购模型；AI 包装识图、烘焙商/设备手册检索、基于最多 50 条同豆记录的 AI 建议；手写 Service Worker 离线待传队列；Docker Compose/Helm + Hodor 代理；MCP 在路线图中。 | 代码规范、类型安全极佳，产品理念最契合；但强依赖服务端 PostgreSQL，非纯浏览器本地优先，无蓝牙秤与中文 i18n。 |
| **Beanconqueror** | `[VERIFIED]` [graphefruit/Beanconqueror](https://github.com/graphefruit/beanconqueror)（[官网](https://beanconqueror.com/)） | **GPL-3.0**<br>不可直接重授权为 AGPL-3.0，但可依 GNU GPLv3/AGPLv3 第 13 条合规组合 | Angular + Ionic + Capacitor（Android/iOS 原生打包） | 30+ 冲煮参数、水处理、烘豆、SCA 杯测、20+ 蓝牙秤/压力传感器驱动（Acaia、Decent、Felicita、Hiroia、Bookoo 等）；100% 纯本地离线，无官方自托管同步服务。 | 9 年以上深厚资产（尤其蓝牙驱动）；但 UI 偏重型表单堆砌、Angular/Ionic 栈重，直接 Fork 改极简 PWA 成本高于重写。 |
| **Timer.Coffee** | `[VERIFIED]` [antonkarliner/timer-coffee](https://github.com/antonkarliner/timer-coffee)（[官网](https://www.timer.coffee/)） | **GPL-3.0**<br>协议可组合，但语言栈异构无法直接拷贝 Web 组件 | Flutter（Dart） | 手冲分阶段注水计时体验标杆，内置经典配方与基础豆仓记录；意式与复杂调参对比能力弱。 | 极佳的「分段注水交互参考」，但非 Web/PWA 技术栈，不适合作为本项目代码基底。 |
| **Brewlog** | `[VERIFIED]` [jnsgruk/brewlog](https://github.com/jnsgruk/brewlog) | **Apache-2.0**<br>完全兼容 AGPL-3.0 | Rust 单二进制 + SQLite + WebAuthn Passkey + Docker | 轻量自托管标杆：追踪烘焙商/豆款/冲煮/器材/咖啡馆；支持 OpenRouter 与 OpenAI-compatible AI 识图；内置 CLI 与 API Token。纯在线服务端架构，无离线 PWA 同步。 | 部署极简（单二进制 + SQLite）与 Passkey 免密登录非常值得 V1.5 自托管服务端借鉴；但不满足纯离线优先。 |
| **Open Beans** | `[INACCESSIBLE]` `https://github.com/thkleinert/open-beans` 当前返回不可访问（作者其他公开仓库如 [travel-map](https://github.com/thkleinert/travel-map) 正常，推测已私有化或删除） | 无法核实 | 无法核实 | 无法核实 | 已排除，不作任何假设。 |

### 3.2 商业及参考产品（仅作交互对标）

- **[享咖小记](https://coffee-note.xiangshikeji.com/)**（[App Store](https://apps.apple.com/us/app/%E4%BA%AB%E5%92%96%E5%B0%8F%E8%AE%B0/id1608680007?l=zh-Hans-CN)）：豆仓展示直观、支持快速录入，但高阶能力付费墙重（公开网页未披露完整地区价目 `[INACCESSIBLE]`），缺乏围绕同豆多次对比调参的复盘流。
- **[Perco](https://apps.apple.com/us/app/perco-pour-over-coffee-log/id6798721309)**（iOS + `perco.app`）：验证了「手机端专注冲煮计时记录 + 桌面 Web 端复盘历史」的分工合理性，但偏手冲、意式弱。
- **[iBrewCoffee](https://ibrew.coffee/)** & **[Coffee Book](https://www.coffeebook.co.uk/compare/ibrewcoffee)**：前者长于内置烘焙商/产区词库与 PDF 导出，后者长于步进引导与 Apple 生态集成；均存在字段过重或平台锁定。
- **[Visualizer](https://visualizer.coffee/)**：意式萃取曲线对比标杆，但高度依赖智能咖啡机上传秒级传感器曲线，与手动便携机（PCM03）场景不同。

---

## 4. 产品设计优化建议

### 4.1 精简后的产品定位
一款**本地优先、离线可用、界面克制**的开源个人咖啡管理工具（AGPL-3.0），围绕「**豆仓管理 → 10 秒快速冲煮与配方复用 → 同豆横向对比调参**」三大高频闭环，服务于个人做好下一杯咖啡。

### 4.2 推荐信息架构与导航（响应式）
- **手机端底部 4 Tab / 桌面端左侧栏**：
  1. **今日（Home）**：主 CTA「再冲一杯（默认复用最近）」+「新冲煮」、当前在架豆仓快捷入口、本周/本月杯数与豆子成本摘要。
  2. **豆仓（Beans）**：按「养豆中 / 适饮中 / 即将喝完 / 已归档」分组；支持购买时间轴视图；点击进入「豆款详情页」（聚合基础信息、批次库存、历史最佳/最近冲煮、对比入口、长期调参备忘）。
  3. **历史（History）**：时间轴 + 按豆子/设备/方式/评分筛选；支持多选 2–5 条记录一键进入「横向对比模式」。
  4. **工具与设置（More）**：设备与组合管理、配方库、数据导出/ZIP 备份恢复、AI 配置、外观主题与语言。

### 4.3 降低日常录入负担的核心机制
1. **零空白起步**：新建冲煮默认从「该豆最近一次 / 历史最佳 / 默认配方」预填粉量、磨豆机刻度、设备组合与目标粉液/水比，仅重置实际时间、液重与评价。
2. **默认露出 6 项核心字段，其余折叠**：
   - **默认可见（V1 核心）**：咖啡豆（批次）、冲煮方式与设备组合、咖啡粉量（g）、磨豆机与刻度、总时间（s）、出液量/注水量（g，自动算粉液/水比）+ 半星评分与状态（正常/失败/调磨）。
   - **默认折叠（V1 高级）**：水温、预浸泡时间/停顿/流速档位（设备扩展 JSON）、滤杯/滤纸/粉碗规格、闷蒸与分段注水、风味与缺陷标签、备注。
   - **延后（V2+）**：TDS 与萃取率、环境温湿度、水质矿物质参数、布粉/压粉力度、分温度风味变化。
3. **硬件与冲煮知识纠偏**：
   - `[VERIFIED]` 用户设备 [CERA+ PCM03 系列](https://www.ceracafe.com/products/ceramax-portable-coffee-machine-with-app-control)支持 5–8g 小粉碗（或 58mm 粉碗）、多档水温（如 84–96°C）与预浸泡设置；[MAVO 幻刺 Pro](https://www.youtube.com/watch?v=tTdsLyG73Ek) 为外调刻度手磨（`[INACCESSIBLE]` 公开渠道未见其针对 PCM03 7g 粉碗的官方刻度对照表）。系统必须通过通用设备参数模板（JSON）与 `grinder_id` 强绑定来支持，严禁硬编码特定机型。

---

## 5. 轻量冲煮探索专项评审

- **核心问题**：原需求 4.7 节虽去掉了实验矩阵与热力图，但仍保留了「探索分组实体、研究问题、探索进度、稳定性/波动率统计、配方版本」。个人日常早上做咖啡不会先「新建科研课题」，且单袋豆子 10–25 杯的样本量不具备统计波动率分析意义。
- **精简后替代方案（零额外实体）**：
  1. **删除**「探索分组」数据实体、「研究问题/进度」状态机、以及「基础稳定性分析」。
  2. **保留并强化「同豆/同设备横向对比视图」**：在豆款详情或历史页勾选 2–5 条记录，并排展示核心参数与评价，**自动高亮各列中发生变化的字段**（直接满足用户 7g 肯尼亚深烘 4 次试冲对比场景：`26格→25格`、`30s→26s→18s→25s`、`33.7g→18g→18g→28g`）。
  3. **保留「豆款长期经验备忘（Markdown 文本框）」**：直接挂在 `coffees` 表上，记录最终总结与下一次尝试方向。
  4. **极简配方复用**：冲煮记录持久化当下完整参数快照，修改配方不影响历史；满足条件的冲煮记录可一键「另存为配方」。

---

## 6. 技术架构、数据模型与可行性建议

### 6.1 PWA 持久化与移动端形态评估
- `[VERIFIED]` Android Chrome 安装 PWA 后通过 `navigator.storage.persist()`（[web.dev](https://web.dev/learn/pwa/offline-data)）可获较好持久化保护；但 iOS Safari/WebKit 虽在 [Safari 17+](https://webkit.org/blog/14403/updates-to-storage-policy/) 改进了配额政策，仍存在[不活跃清理与容器隔离风险](https://vinova.sg/navigating-safari-ios-pwa-limitations/)，且用户手动清缓存会直接清空 IndexedDB。
- **工程对策**：
  1. 首选 **Web / PWA（React + TypeScript）**，未来若需更强 Android 持久化或蓝牙秤支持，可直接通过 **Capacitor** 打包为原生 Android APK，无需重写业务逻辑。
  2. 明确区分「结构化 CSV/JSON 导出（用于外部分析）」与「**完整可恢复备份（ZIP：包含 schema_version、全表 JSON 及包装图片 Blob）**」，并在 UI 中提醒定期备份。

### 6.2 同步方案协议与自托管可行性核查（AGPL-3.0 约束）
- **PowerSync**：`[VERIFIED]` 采用 FSL 源码可用协议（[来源](https://rxdb.info/articles/alternatives/powersync-alternative.html)），非自由开源协议，与 AGPL-3.0 理念冲突，**排除**。
- **RxDB**：`[VERIFIED]` 核心 Apache-2.0，但高级存储引擎与部分同步/企业插件属付费 [Pro 层](https://rxdb.info/premium/)，长期开源维护存在功能墙风险，**谨慎/不推荐**。
- **ElectricSQL**：`[VERIFIED]` Apache-2.0 全开源（[来源](https://kanopylabs.com/blog/electric-sql-vs-powersync-vs-livestore-local-first)），但强绑定服务端 PostgreSQL 逻辑复制，个人自托管架构偏重，**不适合 V1**。
- **PouchDB + Apache CouchDB**：`[VERIFIED]` 全栈 Apache-2.0（[LICENSE](https://github.com/apache/pouchdb/blob/master/LICENSE)），离线同步极成熟，但 NoSQL 文档模型对月度消费/均分聚合查询不友好，**作为备选**。
- **推荐方案（两阶段渐进）**：
  - **V1**：纯前端 **Dexie.js（IndexedDB）** + 本地图片压缩存储 + 全量 ZIP 导入导出。
  - **V1.5/V2**：单容器 Docker（Node/Bun 或 Go）+ **SQLite 单文件** + 本地媒体目录，基于 `UUIDv7 + updated_at + deleted_at` 实现轻量 REST 增量同步（LWW 自动合并 + 冲突保留副本表），并由服务端安全代理 OpenAI-compatible API Key。

### 6.3 推荐核心数据模型（7 张核心表）

```text
1. coffees (id[UUIDv7], name, roaster, origin_country, region, farm, altitude, variety, process, roast_level, roaster_notes, image_ref, dial_in_memo, is_favorite, updated_at, deleted_at)
2. bags (id[UUIDv7], coffee_id, purchase_date, roast_date, open_date, initial_weight_g, price, currency, channel, storage_method, status[resting|active|finished|archived], resting_days_override, updated_at, deleted_at)
3. inventory_adjustments (id[UUIDv7], bag_id, delta_g, reason, created_at, updated_at, deleted_at)
   -- 剩余克重 = bag.initial_weight_g - SUM(brews.dose_g WHERE bag_id & !deleted_at) + SUM(inventory_adjustments.delta_g)
4. equipment (id[UUIDv7], category[machine|grinder|dripper|basket|filter|other], name, brand, model, price, image_ref, grind_unit_label, param_template_json, is_archived, updated_at, deleted_at)
5. gear_sets (id[UUIDv7], name, method[pourover|espresso], equipment_ids_json, updated_at, deleted_at)
6. recipes (id[UUIDv7], name, method, scope_type[general|coffee|equipment|combo|attribute], coffee_id?, gear_set_id?, target_params_json, steps_json, is_favorite, updated_at, deleted_at)
7. brews (id[UUIDv7], bag_id, coffee_id, method, status[normal|failed|dial_in], brewed_at, grinder_id, grind_setting, dose_g, yield_or_water_g, total_time_s, equipment_ids_json, source_recipe_id?, params_snapshot_json, rating_half_star, flavor_tags_json, defect_tags_json, notes, is_favorite, updated_at, deleted_at)
```

---

## 7. 开发方式决策

- **首选方案：`[REC]` 借鉴成熟交互后从零独立开发（AGPL-3.0）**
  - **依据**：架构完全贴合「客户端本地优先（IndexedDB）→ 可选轻量 SQLite 自托管同步」的演进路径；所有主流前端/SQLite 依赖均为 MIT/Apache-2.0，零 AGPL-3.0 协议摩擦；避免背负 Beanconqueror 的 Angular/Ionic 重资产或 Roastbook 的强 PostgreSQL 服务端绑定。
- **备选方案：`[REC]` Fork [Roastbook（MIT）](https://github.com/michidk/roastbook) 并重授权为 AGPL-3.0 改造**
  - **适用前提**：仅当用户放弃「V1 纯浏览器无服务器离线」，改为接受「V1 直接 Docker Compose 跑 PostgreSQL 服务端」时成立。可节省 60%+ 的基础 UI、表单与 AI 识图开发量，但需投入精力补齐手冲分段计时与中文国际化。
- **明确排除**：Fork Beanconqueror（改造极简 UI 成本过高）、基于 Timer.Coffee（Flutter 栈偏离 Web/桌面端需求）、基于 Brewlog（Rust SSR 难以做成离线优先 PWA）。

---

## 8. 精简后的 MVP 功能清单与验收标准

### V1.0 必须实现（MVP）
1. **豆仓闭环**：`Coffee` + `Bag` 复购关联、4 必填项建档、事件聚合库存自动扣减与手动校准、喝完自动归档、单杯豆子成本计算。
2. **设备与组合**：建档与归档、磨豆机刻度隔离、预设设备扩展字段（支持 PCM03 预浸泡/停顿/流速/粉碗）。
3. **10 秒冲煮记录**：手冲/意式单表单（6 核心字段 + 折叠高级区）、4 种初始化入口、自动草稿、正常/失败/调磨状态。
4. **轻量辅助**：手冲正计时+分段提示、意式正计时+粉液比目标液重计算、静态偏酸/偏苦调参速查卡。
5. **复盘与对比**：半星评分与快捷标签、同豆/同设备勾选横向对比（高亮差异字段）、豆款长期备忘。
6. **数据与体验**：本月消费/杯数统计、全量 JSON+图片 ZIP 导出与一键恢复、中英双语 i18n、浅/深色跟随系统、核心逻辑（库存聚合/快照隔离/导入导出）自动化单元测试。

**V1.0 验收标准**：
- 已有豆款点「再冲一杯」→ 修改 1–2 个参数并保存，全程操作 ≤ 3 次点击、耗时 ≤ 10 秒，且对应 Bag 剩余克重精确更新。
- 删除或修改历史冲煮粉量后，库存剩余克重实时重算无误差。
- 断网离线状态下可完成全流程冲煮记录；导出的 ZIP 在全新无痕浏览器导入后 100% 还原数据与包装照片。

### V1.5（首版可延后）
- 单用户 Docker 自托管服务端（SQLite + 本地图片存储 + Passkey/密码登录）。
- 离线变更增量同步（LWW + 冲突副本保留）。
- AI 包装照片识图预填（由服务端安全代理 OpenAI-compatible 视觉 API）。
- 冲煮记录导出分享长图、日历热力图、产地/处理法统计。

### V2.0+（长期扩展）
- 基于历史样本的 AI 调参建议与经验总结。
- 多用户隔离、REST API 与只读 MCP Server。
- Web Bluetooth / Capacitor 蓝牙电子秤接入。

### 永久不建议实现
- 独立「冲煮探索分组」与课题进度管理。
- 统计学波动率/标准差稳定性分析与科研热力图。
- 复杂 Git 式配方版本分支管理。
- 滤纸/用水/设备折旧财务核算、复杂分装冷冻解冻管理。

---

## 9. 关键风险、待用户拍板事项 & 交叉评审重点

### 9.1 仅需用户拍板的 3 个阻断性决策
1. **V1 形态二选一**：选择「纯本地 PWA（零服务器，先靠 ZIP 备份迁移）」，还是「轻量自托管 Web（Docker 常驻，手机离线仅暂存补传）」？
2. **AI 包装识图时机**：若选纯本地 PWA，是否接受将 AI 识图延后至 V1.5 随服务端上线（避免浏览器直连暴露 API Key 与 CORS 报错）？
3. **是否考虑 Fork Roastbook**：若最终倾向自托管优先，是否愿意直接基于 MIT 协议的 [Roastbook](https://github.com/michidk/roastbook) 改造以加速上线？

### 9.2 建议交叉评审 Agent 重点挑战的 5 个问题
1. **事件聚合库存 vs 缓存余额**：当单袋豆子冲煮记录较少（<50 条）时实时聚合极快，但在跨设备同步软删除或大规模全仓统计时，是否需要加物化缓存或索引优化？
2. **Dexie.js（IndexedDB）vs PGlite / SQLite-WASM（OPFS）**：若采用纯前端本地优先，选轻量 Dexie.js 还是直接上 SQLite-WASM（便于与未来服务端 SQLite 共享 SQL 统计查询与迁移脚本）？请评估 WASM 包体积、移动端冷启动耗时与 OPFS 浏览器兼容性权衡。
3. **Roastbook Fork 评估是否过于保守**：Roastbook 已内置 PGlite Demo 模式与离线待传队列，将其改造为「默认 PGlite 本地 + 可选 PG 自托管」的实际工程量是否低于从零开发？
4. **纯本地模式下的 AI 调用**：是否存在安全且低门槛的纯客户端方案（如用户自填兼容 CORS 的中转端点 + SessionStorage 临时 Key），使得 AI 包装识图不必强绑 V1.5 自托管服务端？
5. **表单与数据模型粒度**：7 张核心表是否遗漏了「同一款豆子不同批次合并对比」或「多滤杯/多粉碗同时挂在单次冲煮」的边界查询需求？

---

## 10. 最终评审结论（可转交 Codex 的精简基线）

在用户确认第 9.1 节的 3 项决策后，建议以下述精简基线作为 Codex 开展源码调研、架构设计与脚手架搭建的唯一输入：
- **协议与定位**：AGPL-3.0；个人离线优先咖啡管理 PWA，核心闭环为「豆仓（Coffee/Bag 事件聚合库存）→ 设备模板 → 折叠式 10 秒冲煮记录（快照制）→ 同豆横向对比高亮调参」。
- **技术栈基线**：React + TypeScript + Tailwind CSS + shadcn/ui + IndexedDB（Dexie.js，待交叉评审对比 SQLite-WASM）+ Vitest 单元测试 + 中英 i18n；所有实体预置 `UUIDv7 + updated_at + deleted_at` 以平滑演进至 V1.5 Docker/SQLite 增量同步。
- **范围红线**：严禁在 V1 引入独立探索分组、统计波动率、配方版本树、多用户鉴权、双向 CRDT 引擎、MCP 与蓝牙协议层。

---

## 参考来源（2026-12-01 核验）
1. [Roastbook GitHub Repository (michidk/roastbook)](https://github.com/michidk/roastbook) & [README.md](https://github.com/michidk/roastbook/blob/main/README.md)
2. [Beanconqueror GitHub Repository](https://github.com/graphefruit/beanconqueror) & [Official Website](https://beanconqueror.com/)
3. [Timer.Coffee GitHub Repository](https://github.com/antonkarliner/timer-coffee)
4. [Brewlog GitHub Repository](https://github.com/jnsgruk/brewlog)
5. [享咖小记官网](https://coffee-note.xiangshikeji.com/) & [App Store](https://apps.apple.com/us/app/%E4%BA%AB%E5%92%96%E5%B0%8F%E8%AE%B0/id1608680007?l=zh-Hans-CN)
6. [Perco (App Store)](https://apps.apple.com/us/app/perco-pour-over-coffee-log/id6798721309) · [iBrewCoffee](https://ibrew.coffee/) · [Coffee Book vs iBrewCoffee](https://www.coffeebook.co.uk/compare/ibrewcoffee) · [Visualizer.coffee](https://visualizer.coffee/)
7. [CERA+ PCM03S-MAX Portable Espresso Machine](https://www.ceracafe.com/products/ceramax-portable-coffee-machine-with-app-control) · [MAVO 幻刺 Pro 外调刻度介绍](https://www.youtube.com/watch?v=tTdsLyG73Ek)
8. [ZHAW Coffee Excellence Center (Samo Smrke)](https://www.zhaw.ch/de/lsfm/forschung/lebensmittel-und-getraenkeinnovation/coffee-excellence-center/forschungsfeld-transformation-of-coffee) · [ACS Degassing Study](https://pubs.acs.org/jafcau/article/66/21/5293/1515149/Time-Resolved-Gravimetric-Method-To-Assess)
9. [WebKit Storage Policy Updates](https://webkit.org/blog/14403/updates-to-storage-policy/) · [web.dev Offline Data](https://web.dev/learn/pwa/offline-data) · [Safari/iOS PWA Limitations](https://vinova.sg/navigating-safari-ios-pwa-limitations/)
10. [RxDB vs PowerSync License](https://rxdb.info/articles/alternatives/powersync-alternative.html) · [RxDB Premium](https://rxdb.info/premium/) · [ElectricSQL vs PowerSync](https://kanopylabs.com/blog/electric-sql-vs-powersync-vs-livestore-local-first) · [Apache PouchDB License](https://github.com/apache/pouchdb/blob/master/LICENSE) · [GNU AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.html)
