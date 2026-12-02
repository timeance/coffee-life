# Phase 0 子任务执行记录

日期：2026-12-01。工作目录为本文件所在的 `alternatives`，仅四个授权候选。没有新增原型，没有运行候选应用或安装依赖。

## 已执行与结果

1. 只读阅读主项目 AGENTS、PHASE_0、DECISIONS、PRD、ACCEPTANCE、DATA_CONTRACT、ROADMAP、TRACEABILITY；检查目标目录后建立本次交付目录及 `执行 Phase 0 技术调研.txt`。
2. GitHub 官方连接器读取四仓 repo、默认分支提交、递归 tree 和 release；保存 `metadata/*-connector.json` 与 `*-releases.json`。直接匿名 API 曾遇 403 / rate limit，Open Beans 曾遇连接关闭；连接器及后续 clone 成功，未将失败视为仓库不存在。web 搜索/打开未提供可用补充结果，报告事实以官方 API 和固定 SHA 源码为准。
3. `python collect_sources.py --snapshot --clone`：四仓隔离浅 clone，固定到元数据 SHA；先读取安装/构建入口，未执行这些入口。具体 Git 命令、退出状态、top level、状态、remotes、hooks/SSH/submodule 核对保存在 `metadata/{candidate}.json`。大仓使用 sparse checkout，按需 `git show` 读取文件。未更改全局 Git 配置。
4. `python read_source.py <candidate> <path> [first] [last]` 与 `rg`、`git show`：读取关键源码与上游测试。初期少数路径/PowerShell glob 不匹配、UTF-8 控制台输出错误已通过 tree 定位和显式 UTF-8 修正；未据这些错误作功能判断。
5. `python collect_dependency_licenses.py`：命令完成，结果在 `metadata/dependency_licenses.json`。仅读取注册表元数据及有大小上限的许可文本，不安装软件包。各条目的网络错误、缺失许可文本及超过下载上限均保留，整体退出成功不等于全部依赖已清权。未完成完整传递依赖、原生 SDK、模型权重及素材许可审计。
6. `python evidence_catalog.py`：最终退出码 0，输出 `Verified 86 pinned source ranges across 4 clean snapshot candidates`。逐个核对固定 HEAD、路径和行号范围，生成证据索引与文件 SHA-256；终检元数据中四仓状态均仅 `## HEAD (no branch)`，remotes 均为官方 HTTPS 地址。早期编制索引时个别行号越界曾触发断言，已据实际文件长度修正并重新通过。
7. 完成 `ALTERNATIVES_AUDIT.md`、固定 SHA 引用定义与交付文件完整性检查。此处 PASS 仅指来源/路径/行号与文件完整性，不代表业务运行验收。

## 可重复读取

```powershell
python read_source.py brewlog src/infrastructure/repositories/coffee/brews.rs 395 408
python read_source.py timer-coffee lib/utils/version_vector.dart 70 75
python evidence_catalog.py
```

`collect_sources.py` 默认可能重新请求官方 API；`--snapshot` 使用已保存快照。已有 checkout 不做 reset、fetch 或覆盖。稀疏/过滤 clone 的未缓存 blob 在 `git show` 时可能联网只读下载。

## 未执行及原因

- 未执行 npm/pnpm/pub/cargo 安装、构建、应用测试、Docker、安装脚本或工作流：本子任务按用户要求优先静态证据收敛，不增加大依赖与原型。
- 未执行浏览器、Android 真机、后台计时、真实 AI、端到端备份/同步：没有对应运行证据；相关候选验收记录为未验证/BLOCKED，不冒记为 FAIL。
- 未创建提交、推送、PR、部署、远程数据库迁移，也未研究 Roastbook。
- 主代理已有两个原型属于其他交付证据；本报告没有把它们算作这些候选的运行结果。
- 用户指定 `gpt-6.1-sol` / `high`；当前工具无法读取或切换模型/推理档位，未宣称已核实。
