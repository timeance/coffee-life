# 应用及开发基线修订记录

应用版本与文档包分别编号。以下预览版本描述应用开发；后半部分保留文档包 v1.0.0 原始修订记录。

## 应用 1.0.0 · 自用收口 — 2026-12-02

- 用户批准以主要单设备自用为范围收口，不追加新业务功能；版本从 `1.0.0-preview.1` 更新为 `1.0.0`。自用状态不代表正式发布或原始全部平台目标已验收。
- NV-1～NV-4 全部暂缓，暂缓不等于通过。NV-3 重叠维护暂停策略竞争仍未修复，本轮不做跨标签互斥；恢复/重置只保留一个同源页面。
- 保留现有 SQLite 同步能力；不新增双端草稿盘点因果合并，相关冲突仍须人工核对。Linux Docker 后续部署时边测边修。
- 本轮最终完整测试 15 个文件、504 项全部通过；下述历史 413 项完整回归及 [回收修订](docs/phase3/REVIEW_FIXES.md)中的定向结果不替代最终结果。最终收口记录见 [V1_CLOSEOUT.md](docs/phase3/V1_CLOSEOUT.md)。
- 本轮授权项目收口及更新既有 PR #1/#2，未授权合并、Release 或生产部署；此处不声称 PR 已更新。

## 应用 1.0.0-preview.1 — 2026-12-02

- Phase 2：实时手冲/意式计时与打点、同一草稿恢复、四类型自定义字段及历史语义快照。
- 可选单用户 Node/SQLite 自托管：认证、媒体实际字节、持久幂等同步、修订冲突、墓碑、并发绝对盘点、备存与含图恢复、在线备份及恢复 epoch 隔离。提供 Docker/Compose 文件，实际容器环境未测。
- Phase 3：首页和日常统计、客户端基础 AI 调参及人工确认新配方、手动指南、配方文本/JSON 分享、移动端更多菜单和对应源码下载。
- 修复浏览器 fetch 接收者、选填批次名同步、恢复后的旧网络回调、墓碑误回传、日志条数误限、删除图片冲突、计时打点排序等实际发现的问题。
- 完整回归 413/413；实际结果、浏览器流程及未测项见 [Phase 3 报告](docs/phase3/V1_REPORT.md)。用户阶段验收、目标真机和正式发布门槛仍保留；没有对外发布或推送。

## 应用 0.1.0-alpha.1 — 2026-12-01

方案 C 的本地 Alpha。详见 [Alpha 应用变更](docs/phase1/CHANGELOG.md) 和 [当时验证报告](docs/phase1/ALPHA_REPORT.md)。后续用户明确允许暂不验收，继续 Phase 2/3 开发；不把开发授权等同于验收。
## 1.0.0 — 2026-12-01

依据 Gemini 开发就绪度审查（原文见 `references/development_readiness_review.md`）。报告结论为 READY WITH FIXES，0 P0、6 P1、3 P2。以下修订已应用并由 ChatGPT 复核，未再次提交 Gemini 验证；文档可以交给 Codex 启动 Phase 0，不代表技术路线已批准或应用已经实现。

| 问题 | 处理 | 涉及文件 |
|---|---|---|
| P1-1 | 统一 Phase 1 预设及快照机制、Phase 2 轻量自定义交付 | DECISIONS、ROADMAP |
| P1-2 | 明确已知包含/未包含/因果未知；盘点后补录不自动视为新消耗；补充幂等验收 | DATA_CONTRACT、ACCEPTANCE S14 |
| P1-3 | 首版采用最小安全恢复策略：保护未同步数据、二次确认、暂停并解绑同步、隔离旧游标与队列、重新迁入须确认；不强制实现客户端全量覆盖服务器。服务端运维恢复仍保留 | DATA_CONTRACT、PRD、ACCEPTANCE S10/B06 |
| P1-4 | Chat Completions + image_url 最小兼容基线，Base URL 拼接、CORS/HTTPS 受限降级；不强制代理或双协议 | PRD、DECISIONS、PHASE_0、ACCEPTANCE A11/C02/X05、CODEX_PROMPT |
| P1-5 | 原型合计最多 1–2 个，缺失能力不提前开发，报告统一 docs/phase0/；加入 U 类及授权/真机阻塞规则 | PHASE_0、CODEX_PROMPT |
| P1-6 | 配方导出分享统一 Phase 3，已有能力可提前保留 | ROADMAP、PRD |
| P2-1 | AGENTS 必读 TRACEABILITY | AGENTS |
| P2-2 | 包装与设备图片共同测试 | ACCEPTANCE S08 |
| P2-3 | 显式清除本地 AI 凭据；退出/重置确认范围，重置默认清除 | PRD、DATA_CONTRACT、ACCEPTANCE A11/C02 |

五项用户裁定不变：客户端 AI 直连、SQLite 优先（PG 例外须批准）、Alpha/Beta/V1 阶段及 Alpha 识图、接口与多用户按基底决定、接受功能精简。仍未进行候选项目构建、源码审计或设备测试。所有候选功能、兼容性及路线假设由 Phase 0 实证。

## 0.1.0-review

六轮需求、三轮评审与五项裁定整合稿，原始两份评审留档。
