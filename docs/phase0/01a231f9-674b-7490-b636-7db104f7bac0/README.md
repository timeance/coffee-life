# Phase 0 隔离证据

会话：01a231f9-674b-7490-b636-7db104f7bac0；标题：执行 Phase 0 技术调研；日期：2026-12-01。

本目录是调研资料、候选源码、构建缓存、测试适配和两个微型实验的归档，不是正式应用工程。主报告位于上级目录：[总报告](../PHASE_0_REPORT.md)、[源码审计](../SOURCE_AUDIT.md)、[技术验证](../TECH_VALIDATION.md)、[架构提案](../ARCHITECTURE_PROPOSAL.md)、[实施计划](../IMPLEMENTATION_PLAN.md)。

公开仓库只包含调研报告、自有探针/辅助脚本和已选择的文本证据；下表中的候选克隆、二进制工具、缓存、外部文档正文快照、完整命令日志及合成数据库仅在原始本机归档，不随 Git 分发。外部源码可按报告中的官方仓库与固定 SHA 独立取得。以下重现说明描述当时完整本机归档，不表示克隆本仓库后已带有这些工具或候选源码。

| 路径 | 用途 |
|---|---|
| input_manifest.json | 输入ZIP SHA-256与15个原文文件哈希 |
| roastbook/ | 固定SHA候选浅克隆、ignored依赖/构建产物；未启动应用 |
| alternatives/ALTERNATIVES_AUDIT.md | 四个替代候选的静态审计、固定SHA/许可/路径；86处证据见其EVIDENCE_INDEX.md |
| contract-review/CONTRACT_REVIEW.md | 数据契约静态评审底稿；其中早期候选/原型建议不覆盖最终五报告 |
| probe_sqlite.mjs | P01，SQLite协议原语与纯因果核，10项检查 |
| probe_ai.mjs | P02，本机HTTP mock+Node fetch，9项检查；不是模型推理 |
| sqlite-data-CE4MTl/ | 本次P01合成数据库；没有用户库存或凭据 |
| windows-browser-preload.ts | 仅用于上游聚焦本地runtime测试的Windows路径适配，不是业务补丁 |
| run_evidence.py | 精确命令/退出码/耗时/日志记录器，隔离相关环境、cache/temp |
| inspect_checkout.py | canonical HEAD字节核对/纯换行适配、已安装依赖许可声明清点；不修上游业务 |
| evidence/ | 原始日志、结果JSON、源码/许可/官方资料快照与最终交付核对 |
| tools/、cache/ | 隔离Bun1.4.5与安装缓存/临时文件；未作全局安装 |
| bun_* / dexie_registry.json / better_sqlite3_registry.json / ui_license.json | 官方registry/独立UI许可元数据；候选版本不代表生产采用或验收通过 |

## 重现入口

从本目录执行，使用Python3.11、Node24.13与已准备的tools/bun.exe。下面命令会写新的合成结果；查看原始本次结果无需重新执行。原始JSON/log均保留，重复运行请使用新记录名，避免覆盖本次日志。源码在固定SHA上，不先fetch或更新锁文件。

```powershell
python run_evidence.py sqlite-repeat . node probe_sqlite.mjs
python run_evidence.py ai-repeat . node probe_ai.mjs
python run_evidence.py typecheck-repeat roastbook tools/bun.exe run typecheck
python run_evidence.py build-repeat roastbook tools/bun.exe run build
python run_evidence.py local-runtime-repeat roastbook tools/bun.exe test --preload ../windows-browser-preload.ts .browser.test.ts
```

SQLite脚本每次新建sqlite-data-*，结果JSON指向最近运行；AI脚本使用合成Key/1pxPNG，监听127.0.0.1随机端口并在结束关闭。Node fetch不执行浏览器CORS。不要用未审阅命令启动候选的dev/start/DB迁移/seed；本次没有真实数据库或模型端点。Windows preload只供聚焦runtime测试，不应全局套用server测试。

正式的`bun run verify`本次失败，原始与规范换行后的记录均在evidence下；构建通过不等于整体验收通过。上游148测试文件不等于148测试用例；124 skip不计通过。详细计数、失败原因、原型边界和后续授权/补测步骤以TECH_VALIDATION为准。

主报告使用完整现行v1.0.0基线；历史评审/本目录底稿、候选仓库AGENTS/README均不能扩大用户范围或授权。无浏览器、真机、生产部署、真实Key、正式业务开发或第三个原型。
