> 历史开发基线存档。下文完整保留原 README 中的开发文档包 v1.0.0；其中“尚未开发”“首次执行 Phase 0”等措辞描述当时状态，不代表当前应用状态。文中的文件路径均以仓库根目录为基准。
>
> 当前应用版本为 `1.0.0-preview.1`，请从 [项目首页](../README.md)、[使用指南](phase3/APP_GUIDE.md) 和 [Phase 3 验证报告](phase3/V1_REPORT.md) 查看现状与待测项。

# 个人咖啡管理应用 · 开发文档包

- 文档版本：1.0.0（开发基线，不是应用版本）
- 日期：2026-12-01
- 状态：用户需求与产品取舍已确认；Gemini 开发就绪度审查为 READY WITH FIXES，6 项 P1 与 3 项 P2 已处理；文档复核后可启动 Codex Phase 0。开发基底及技术架构尚未实证，不代表应用开发获批。
- 目标协议：AGPL-3.0（实际第三方代码及素材授权待 Phase 0 核查）。
- 本包是需求与工程执行基线，不含应用源码，也不代表已完成技术验证。

## 1. 使用顺序

1. 将本包解压至目标项目工作区（保留目录结构；若已有同名文件先人工检查），使用 `prompts/CODEX_PROMPT.md` 启动 Codex。无需再发起产品需求评审。
2. Codex 首次任务仅执行 Phase 0 源码调研与最小技术验证，在 `docs/phase0/` 提交五份报告及必要证据；未经用户批准不得进入 Phase 1。
3. 批准路线后分阶段开发：Alpha（Phase 1）、Beta（Phase 2）、正式 V1（Phase 3）；Phase 4 按需增强。任何改变用户裁定的建议须另行批准。

## 2. 文件索引

| 文件 | 职责 |
|---|---|
| `AGENTS.md` | 长期有效的 Agent 工作约束；不代替详细需求 |
| `docs/PRD.md` | 最终产品范围、核心流程、功能细节及边界 |
| `docs/DECISIONS.md` | 用户裁定、评审收敛结果、未决技术事项、变更规则 |
| `docs/ROADMAP.md` | 阶段顺序、交付物、批准门槛 |
| `docs/PHASE_0.md` | 候选项目、源码调研、技术原型、路线选择及输出要求 |
| `docs/ACCEPTANCE.md` | 按阶段的可追踪验收场景；尤其是库存、同步、AI、UI |
| `docs/DATA_CONTRACT.md` | 数据与行为不变量，非固定数据库 Schema |
| `docs/TRACEABILITY.md` | 六轮需求及最终裁定的追踪索引、取舍和来源说明 |
| `prompts/CODEX_PROMPT.md` | Codex 首次执行 Phase 0 的启动提示词 |
| `prompts/REVIEW_PROMPT.md` | Gemini 独立审查提示词（历史留档，已完成本轮审查） |
| `references/review_round_1.md` | 用户提供的第一轮原始评审报告（原样保留） |
| `references/review_round_3.txt` | 用户提供的第三轮原始评审报告（原样保留） |
| `references/development_readiness_review.md` | Gemini 开发就绪度原始报告（原样保留） |
| `CHANGELOG.md` | 九项审查问题的处理记录及修订边界 |

## 3. 文档权威顺序

最新用户明确裁定 > `docs/DECISIONS.md`（裁定记录） > `docs/PRD.md`（功能边界） > `docs/DATA_CONTRACT.md`（数据不变量）与 `docs/ACCEPTANCE.md`（验收） > `docs/ROADMAP.md`、`docs/PHASE_0.md`（执行）。`AGENTS.md` 是工作规则，不得扩大功能范围。若任何规范冲突，先报告冲突，不得静默覆盖。`references/` 仅用于审查溯源，含已被后续裁定取代的建议；不是并行需求来源。

## 4. 产品一句话

一款 Android 手机记录、电脑复盘分析的本地优先个人咖啡工具。以豆仓、手冲/意式记录、配方复用为核心，通过简单的历史对比和 AI 辅助做好下一杯咖啡，而不是建设科研平台。

## 5. 尚未验证的事项

Roastbook 的实际代码质量、正式纯本地模式改造成本、同步边界、SQLite 优先路线可行性及客户端 OpenAI-compatible 调用均需要 Phase 0 实证。本包没有重新克隆、运行或审计任何候选仓库；评审报告的外部事实只用于定位研究线索，不视作已通过验收。当前没有锁定项目名、技术栈、数据库 Schema、部署拓扑或工期。
