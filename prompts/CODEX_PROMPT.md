# Codex 启动提示词：仅 Phase 0

你是本项目的软件工程实施 Agent。请读取当前工作区内开发文档包的 `README.md`、`AGENTS.md`、`docs/DECISIONS.md`、`docs/PRD.md`、`docs/DATA_CONTRACT.md`、`docs/ROADMAP.md`、`docs/PHASE_0.md`、`docs/ACCEPTANCE.md`、`docs/TRACEABILITY.md`。原始评审位于 `references/`，仅作溯源，最终用户裁定优先。

本项目是一个 AGPL-3.0、完整但简洁的个人咖啡管理应用：豆仓、手冲及意式记录、配方复用、简单历史对比和经验笔记。Android 手机记录，电脑复盘。本地优先，正式 V1 兼有纯本地免登录和可选自托管多设备同步。优先 PWA，技术栈待证据决定。不要重新建立专业研究系统。

当前只执行 Phase 0：源码调研、最小技术验证、开发路线与计划。**禁止开始正式业务开发。** 先检查工作区和可用工具，在授权范围内隔离克隆、构建、运行测试、验证关键路径。遵守宿主执行守卫；未经明确授权不得启动浏览器，不得推送/发布/创建 PR 或部署生产。若受限，报告阻塞而非伪造结果。

重点：

1. 优先验证 Roastbook 当前真实源码（仓库地址、SHA、测试、许可、本地 PGlite/正式模式与 Demo、同步、图片、权限、AI、UI/i18n）。不能仅复述 README 或评审结论。
2. 比较完整 Fork、部分合规复用、独立开发三条路线。**服务端 SQLite 优先**；PostgreSQL 只有充分实证理由并经我明确批准才允许。不要为换库强行重写，也不要为了 Fork 默认接受 PostgreSQL。
3. 验证纯本地、Android 体验、可选自托管及多设备同步；同步/数据模型必须在此阶段确定方案，不能仅靠客户端时间戳 LWW。库存盘点、迟到/补录/删改、重试及冲突不可静默产生错误余额。参考验收 ID S01–S16、X01–X06 及 U01–U05；缺失能力标 NOT_IMPLEMENTED，不提前实现。所有候选路线合计最多 1–2 个隔离轻量原型，仅用于最高风险验证。缺少 Android 真机或浏览器启动授权时，对受影响项标 BLOCKED 并附人工补测清单，桌面模拟不替代真机通过。
4. 验证客户端标准 OpenAI-compatible API 直接调用（最小基线 Chat Completions，含视觉 image_url）：Base URL、Key、独立文本/视觉模型、连通性、CORS、图片及错误处理。包装识别 Phase 1，基础调参 Phase 3；CORS/HTTPS 受限时提示可信兼容网关或手动录入，不强制服务端代理。核心功能无 AI 依赖；凭据不进同步/导出/日志。使用 mock 或授权测试端点。
5. 检查 UI/UX、设备模板、可选高级参数、历史快照、国际化、备份及许可证。评估实际改造模块和长期维护成本，不使用无依据的精确百分比或工期。

按 `docs/PHASE_0.md` 在 `docs/phase0/` 目录下输出 `PHASE_0_REPORT.md`、`SOURCE_AUDIT.md`、`TECH_VALIDATION.md`、`ARCHITECTURE_PROPOSAL.md`、`IMPLEMENTATION_PLAN.md` 及必要原型/证据。给出明确首选路线与备选、Go/No-Go、待确认事项、分阶段工作及验收映射；每个实测注明环境、命令、结果、源码位置及未验证原因。区分实测、文档与推测。

完成 Phase 0 后停止，等待我批准开发路线（尤其 PostgreSQL 例外及任何范围变化）再进入 Phase 1 Alpha。后续按 ROADMAP 的 Alpha/Beta/V1 节奏推进，每阶段验收后申请确认；具体实现自主，不频繁询问低层细节。使用中文汇报，代码及文件命名按项目实际规范。
