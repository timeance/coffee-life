# Phase 0 技术验证记录

日期：2026-12-01，Asia/Hong_Kong。**没有任何 S/X/U 完整应用场景因原型或静态阅读而被标为 PASS。** 当前仅两项隔离轻量原型，未增加第三个原型、正式业务应用、服务器部署或浏览器会话。

## 1. 环境、命令和证据约定

工作目录 `H:\Codex\coffee life`；会话证据根目录：

```text
H:\Codex\coffee life\docs\phase0\01a231f9-674b-7490-b636-7db104f7bac0
```

下文 `Q/` 指该目录，`E/` 指其 `evidence/`，`R/` 指其 `roastbook/`。所有命令日志及结果 JSON 都保留，命令耗时仅表示本机本次进程墙钟时间，不能用作手机冷启动或部署性能。

| 环境项 | 实际观察 |
|---|---|
| OS | Python platform 返回 `Windows-10-10.0.26200-SP0` |
| shell / Python | PowerShell；Python 3.11.4，UTF-8 显式读写。shell 有 InitializeDefaultDrives 提示，但文件/进程操作可正常完成 |
| Node / SQLite | Node v24.13.0；P01 内置 SQLite 3.50.4；node:sqlite 显示实验警告 |
| Bun | 初始不存在；在 Q/tools/bun.exe 隔离准备 1.4.5，匹配源码 packageManager；官方 npm 包 SHA-512 integrity 核对后解压，见 bun_bootstrap.json / bun_registry.json |
| Git | `d:\Program Files\Git\cmd\git.exe`；固定 Roastbook HEAD，未 fetch 更新到漂移版本 |
| 未提供工具 | Docker、adb、Rust/Go 等未在初始 PATH 找到；没有 Android 真机连接或授权浏览器 |
| 网络 / AI | 网络读取公开源码/registry 可用；未使用用户 Key、库存、包装照片或真实模型端点；P02 只监听回环随机端口并已关闭 |

`Q/run_evidence.py` 记录 command/cwd/exit_code/elapsed_seconds/log。运行子进程时排除既有数据库、AI、认证等相关环境变量，避免接入用户资源；cache/temp 与 Bun 安装隔离在 Q 下。没有全局安装、权限/ACL 修复、生产服务、推送、PR 或发布。

统一状态：PASS=实际范围已通过；PARTIAL=有部分实现或证据；NOT_IMPLEMENTED=所选/候选实现缺能力；FAIL=已执行检查失败；BLOCKED=环境/权限阻塞；NOT_APPLICABLE=与明确未开放能力无关。每个微测试的 PASS 只对所述断言成立。

## 2. Roastbook 安装、构建与既有测试

源码 SHA：`b2acf7a21836607070201bac9e0b80ab6723318b`。脚本已先审阅；没有运行 dev/start、DB migration、seed、Docker 或浏览器。以下从 Q 用 recorder 执行；表中省略共同前缀 `python run_evidence.py <记录名> roastbook tools/bun.exe`。

| 记录名 / 参数 | 实际结果 | 证据边界 |
|---|---|---|
| roastbook-install / install2 / install3：`install --frozen-lockfile --ignore-scripts` 等隔离 temp/backend 尝试 | FAIL，exit 1，临时目录 EBADF | 保留原始错误，没有归为源码业务缺陷；受限环境问题 |
| roastbook-install-isolated：`install --frozen-lockfile --ignore-scripts`，获工具执行守卫允许的隔离提权运行 | PASS，exit 0；851 packages；356.828秒 | 仅网络/文件安装，禁用安装脚本；未修改全局工具；这是源码验证依赖，不是第三个原型 |
| upstream-sw-tests：`test scripts/service-worker.test.ts` | PASS，18 pass /0 fail /44 expects，进程0.187秒 | 测试 VM/mock caches/fetch，不是浏览器离线安装；预期的 precache failure console 来自故障注入 |
| roastbook-verify：`run verify` | FAIL，exit 1，Biome 885 errors/2 warnings/1 info | Windows checkout 的 CRLF 导致大量格式差异，未进入后续步骤 |
| roastbook-lf-checkout：Git `-c core.autocrlf=false checkout-index --force --all`；roastbook-verify-lf 再跑 verify | checkout exit0，但未实际改写既有 CRLF；verify仍 FAIL | 不把 exit0 当换行已修复，不隐去无效尝试 |
| `python inspect_checkout.py` 中的换行核对 | 后续只把确认等于 HEAD 的 CRLF 文本换成 canonical HEAD 字节；全部1168个普通 tracked 文件精确核对 HEAD，git diff为空 | 未改业务逻辑/锁文件内容。Git status/update-index仍有 stat/换行标记，不能称 working-tree status完全干净；详情 checkout_normalization.json。依赖与构建输出为 ignored文件 |
| roastbook-verify-canonical：`run verify` | **FAIL**，exit1；49.547秒。check、boundary/docs、typecheck走过；test为623 pass/124 skip/**1 fail**，748 tests/147files | 失败为 `scripts/vite-demo-services.test.ts` 的 Windows relative path；verify在test停止，不能声称整条verify通过或执行了其后所有步骤 |
| roastbook-typecheck：`run typecheck` | PASS，exit0，4.750秒 | `tsc --noEmit`，独立记录 |
| roastbook-build：`run build` | PASS，exit0，21.797秒；生成SSR/客户端、offline-shell、sw.js | 未启动服务器；有动态/静态import、未来Vite native loader提示，不是构建失败。不能据构建推断登录/同步/运行资源通过 |
| roastbook-deadcode：`run lint:deadcode` | PASS，exit0，5.422秒；7项配置提示 | 不是运行功能测试 |
| roastbook-assets-check：`run check:client-assets` | **FAIL**，exit1，0.266秒；两个WASM路径被判非预期 | `scripts/check-client-assets.ts` whitelist只接受 `assets/`，Windows递归readdir返回 `assets\`；未修改源码或将该门槛报PASS |
| roastbook-pwa-check：`run check:pwa` | PASS，exit0，0.344秒，4 icons /1 build output | 静态构建文件检查，不证明安装/离线/Android体验 |

所有记录均为 `E/<记录名>.json` 和 `.log`。许可证元数据检查另见 [SOURCE_AUDIT.md](SOURCE_AUDIT.md)，不是“所有851个包已法律清关”。

### 本地 journal 的 Windows 测试适配

原命令 `run test:browser-runtime` 实际 FAIL：4 pass、16 fail、1 error，20项/1文件，主要提示 DATABASE_URL required。静态追踪到 `R/scripts/bun-preload.ts` 使用 `/src/journal/platform/` POSIX路径过滤，在Windows反斜杠路径没有替换浏览器平台模块，意外加载服务端配置；没有为此提供真实DB地址。

只在 clone 外增加 [windows-browser-preload.ts](01a231f9-674b-7490-b636-7db104f7bac0/windows-browser-preload.ts)，兼容两种路径分隔符，原测试文件及业务源码不改。正确的聚焦命令是：

```powershell
python run_evidence.py roastbook-browser-runtime-focused roastbook tools/bun.exe test --preload ../windows-browser-preload.ts .browser.test.ts
```

结果：**PASS，20 pass/0 fail，60 expects，20 tests/1file，9.250秒**。`R/src/journal/local/runtime.browser.test.ts` 实际覆盖共享SQL本地事务/outbox、回滚、非同步本地ID、重放保留ID、离线请求不阻塞下次、顺序重试、冲突等待、两次事务、图片重开、增量替换/删除、预留ID等。它使用进程内 PGlite/平台替身，不运行浏览器的 IndexedDB/SharedWorker/Web Locks，不能当 S02/X04 PASS。

另外保留两次范围更大的尝试，不能用有利子集替代原结果：

- `E/roastbook-browser-runtime-windows.*`：把 preload 放在 `test` 前，Bun实际选择 package的test脚本，621 pass/124 skip/3fail；其中两个文本断言受CRLF影响，一个是Demo路径问题。
- `E/roastbook-tests-canonical.*`：对全部文件全局注入 browser preload，641 pass/124 skip/3fail，768tests/148files；除Demo路径外，两项 stored-image 测试因该全局browser平台上下文发生失败。此命令混合了server/browser测试上下文，不能作为未修改上游标准套件通过结论。
- 针对新增图片失败，按server默认上下文单独重跑 `test src/journal/domain/stored-image.test.ts`，`E/roastbook-image-tests-server.*`：**3 pass/0fail，0.922秒**。所以记录适配隔离问题，不把全局browser替身造成的两失败当成已证实的生产图片bug。

PG/S3/账户隔离等124 skip没有变成PASS。Docker不可用，未执行Compose和真实部署；启动耗时、RSS/CPU、容器体积、真机冷启动及同步吞吐**未测**。要保留Fork时须在适合平台完整跑标准verify、PG/S3集成与实际私有部署，不能用这组Windows测试替代。

## 3. P01：SQLite 协议原语与盘点因果核

目标：以最少代码检查SQLite能否承载原子回执/CAS/墓碑/媒体引用，以及盘点不能按差值或时间戳猜测的关键反例。位置 [probe_sqlite.mjs](01a231f9-674b-7490-b636-7db104f7bac0/probe_sqlite.mjs)。一个约160行脚本，通用 entity/receipt/changes/conflict 与 media/ref 表；不是咖啡业务模型、HTTP服务、Dexie app、备份或生产同步框架。

执行记录：`E/sqlite-probe.json/log`；结果 [sqlite_probe_result.json](01a231f9-674b-7490-b636-7db104f7bac0/evidence/sqlite_probe_result.json)。环境Node24.13.0 / SQLite3.50.4，命令可从Q重现：

```powershell
python run_evidence.py sqlite-probe-repeat . node probe_sqlite.mjs
```

每次在Q下生成新的 sqlite-data-*，不覆盖现有证据；结果JSON会指向最新一次，原始本次目录为 sqlite-data-CE4MTl。以下均为本次实际微测试 PASS：

| 编号 / 映射 | 数据、步骤与预期 | 实际与限制 |
|---|---|---|
| P01-01 / S05 | 单操作7g，假设已提交响应丢失，原op重试；同ID改9g应拒绝 | 只有1条change，原回执复用，改载荷抛错；没有真实HTTP断包/500或重启丢响应 |
| P01-02 / S03/S04 | 从同基准提交4.0，然后4.5或新备注的陈旧写 | 两候选进入conflict，当前值保留；通用对象CAS，未测试评分UI/业务三方合并 |
| P01-03 / S06 | 删除后用旧revision修改 | 保留删除，返回冲突；未测试跨实体引用删除策略/反向顺序全矩阵 |
| P01-04 / S16 | 2099与1900客户端时间竞争同基准 | 时钟不决定修订，陈旧写冲突；不代表所有同步/时间故障已测 |
| P01-05 / X02/S09 | 5个bag ID、10个brew ID通用实体，关闭/重开SQLite，重复同15操作 | 数目仍5/10；没有账户归属、真实Coffee/Bag字段、尾部编辑或客户端库迁入 |
| P01-06 / S08 | 包装/设备用途的两个1pxPNG BLOB引用，非法引用回滚，重开库核字节 | FK/事务/字节保留；引用用通用entity，不是完整Equipment实体；无网络、实际照片、压缩、部分上传或完整备份 |
| P01-07 / X03 | 两个连接，首个BEGIN IMMEDIATE持锁，第二个尝试写 | 第二连接报告locked，释放后正常关闭；未测生产driver、重试退避、吞吐/断电恢复 |
| P01-08 / S07 | 同一base，75g/75g，再75g/72g | 简化纯函数输出75与冲突；不把同基准两-5相加。只测相同空覆盖上下文，未测不同覆盖集合/多个盘点 |
| P01-09 / S14 | checkpoint75g，15g included/excluded/unknown；创建晚但因果未知；历史版本变动 | 分别75、60、待确认、待确认；分类是输入，不是已经实现证据采集/归因算法 |
| P01-10 / S14 | 通用解决命令重复，再用旧base竞争解决 | 原回执幂等、陈旧解决冲突；未实现完整库存冲突解决事务/界面 |

hash 使用固定对象 JSON.stringify，不是跨语言规范化协议证明。未实现outbox分页、账户鉴权、server_epoch、真正双端网络、恶意恢复包、BLOB规模控制等。**10 PASS不能合并成S03–S16或SQLite方案整体PASS。**

## 4. P02：标准 AI 直连消息与失败边界

位置 [probe_ai.mjs](01a231f9-674b-7490-b636-7db104f7bac0/probe_ai.mjs)，约110行；一个仅回环随机端口的mock、Node fetch、synthetic Key及1pxPNG，无实际推理。结束时关闭全部连接与服务。

记录 `E/ai-probe.json/log`；结果 [ai_probe_result.json](01a231f9-674b-7490-b636-7db104f7bac0/evidence/ai_probe_result.json)。可从Q重现：

```powershell
python run_evidence.py ai-probe-repeat . node probe_ai.mjs
```

| 编号 / X05、A11、C02子场景 | 实际断言与结果 |
|---|---|
| P02-01 Base URL | PASS：根、/v1、/custom、/custom/v1、尾slash保留前缀并生成chat/completions；含userinfo或query拒绝 |
| P02-02 文本/视觉 | PASS：text-mock /vision-mock独立发送，视觉包含text+image_url data URL，mock返回缺失烘焙日null；未识别真实文字/包装 |
| P02-03 预检头 | PASS：手工OPTIONS分别观察允许Origin/method/Authorization头与拒绝时缺头；**Node fetch不执行浏览器CORS，真实CORS仍BLOCKED** |
| P02-04/05 401、403 | PASS：mock状态被受控错误捕获；不是完整用户界面脱敏验证 |
| P02-06 视觉不支持 | PASS：mock400被捕获；没有测试真实模型能力发现 |
| P02-07 畸形返回 | PASS：非JSON内容解析失败可捕获；没有完整长度/schema/提示注入UI测试 |
| P02-08 超时 | PASS：AbortSignal在短超时中止请求并捕获 |
| P02-09 网络失败 | PASS：关闭端口后fetch失败，保持通用错误；没有武断认定CORS |

结果文件只存path/model/vision标记，不含synthetic Key；这只证明这个结果文件的排除断言。真实凭据存储/清除/重置/退出、导出/同步/worker日志排除没有正式实现，不能宣称已全部通过。生产 HTTPS、mixed content、浏览器预检+实际POST、真实端点文本与图片兼容、识别质量均未测。

## 5. S01–S16 全部映射

共同环境为§1。Roastbook路径详见 [SOURCE_AUDIT.md](SOURCE_AUDIT.md)；C是待批准架构，正式业务实现均未开始。最后一列给完整场景状态，原型子断言的PASS不替代它。

| ID | Roastbook已见证据 | C原型/计划及未验证原因 | 完整场景状态 / 后续成本 |
|---|---|---|---|
| S01 | 本地事务/outbox/回滚上游测试；正式bootstrap需服务器 | 尚无C本地应用，不能测试断网真实增删改/库存 | PARTIAL（Roastbook实现证据）；C NOT_IMPLEMENTED；本地事务与表单工作 |
| S02 | in-process图片重开测试，不是实际IndexedDB冷启 | 没有浏览器授权/Android，Dexie未跑 | BLOCKED；需真机正常配置持久化/重启/存储状态 |
| S03 | brews有revision CAS；没有本项目4.5评分UI | P01-02只测generic旧写冲突 | PARTIAL；完整两端评分冲突NOT_IMPLEMENTED |
| S04 | rebase/失败等待、CAS路径已有 | P01-02保守留双方；未实现跨端冲突UX | PARTIAL；需真实不同字段/同字段回归 |
| S05 | command receipt在PG服务端；PG集成skip | P01-01测先回执后CAS、同载荷重试 | PARTIAL；跨网络丢响应/重启/500仍需实现并测 |
| S06 | brews删除可带revision、增量删除 | P01-03墓碑原语；引用与反顺序未测 | PARTIAL；正式删除/恢复/关联边界未实现 |
| S07 | 无所需盘点领域协议 | P01-08最小同值/异值核 | NOT_IMPLEMENTED；生产覆盖集合/CAS/冲突UX工作 |
| S08 | 本地media/outbox，上游图片测试通过；服务端媒体集成skip | P01-06只测同库字节/FK，无传播/恢复 | PARTIAL；真实包装/设备照片跨端及中断需完整验证 |
| S09 | 正式ID预留与Demo差异，无本项目生产本地迁入 | P01-05只测15个稳定通用ID重复/重开 | NOT_IMPLEMENTED；账户绑定、依赖、图、尾部队列均需实现 |
| S10 | 服务端ZIP导出存在，所需客户端安全恢复未见 | P01不做完整备份；新库原子恢复/同步中恢复尚无实现 | NOT_IMPLEMENTED（完整场景）；恢复/恶意包/旧队列隔离为硬门槛 |
| S11 | 参数/机器设置存在，但不证明任意字段label/unit/type快照 | 本契约提案；四类字段Beta | PARTIAL（上游历史机制）；C NOT_IMPLEMENTED |
| S12 | 保存部分配方/设备参数，存在修订机制 | 未做本项目配方/设备修改后的历史实际比较 | PARTIAL；Alpha快照正式验收 |
| S13 | 账户/RLS/媒体/API/MCP源码；PG/S3隔离测试skip | C单用户认证未实现；多用户/公开API/MCP按D09不开放 | BLOCKED（上游集成）；C认证NOT_IMPLEMENTED；仅未开放子项NOT_APPLICABLE，不能豁免私有读写鉴权 |
| S14 | 未见绝对盘点因果覆盖/补录归属实现 | P01-09/10含创建晚但物理早、历史修改、解决重试的简化核 | NOT_IMPLEMENTED；完整库存与跨端矩阵必须Beta过关，Alpha先保证本地不猜余额 |
| S15 | 现有signout要求sync/discard并删除副本 | C解绑保护、保留本地及凭据范围只是提案 | PARTIAL（上游退出）；C NOT_IMPLEMENTED；不能照搬清库路径 |
| S16 | revision/顺序队列/owner源码证据 | P01-04/07部分时钟与锁；无真实服务器重启/图片失败/账户隔离 | PARTIAL；全链路NOT_IMPLEMENTED，不能整体PASS |

## 6. X01–X06 与 U01–U05

| ID | 本次结果、路径/未测原因 | 判定与改造 |
|---|---|---|
| X01 | 固定SHA/许可清点、安装、build/typecheck及部分测试PASS；完整verify/assets检查FAIL；替代候选仅静态审计 | PARTIAL；明确保留失败和依赖/素材许可缺口 |
| X02 | R/edition、demo、device-copy、sign-out/ID预留链已核；P01-05部分迁入原语 | PARTIAL；正式免登录及安全绑定迁入NOT_IMPLEMENTED，不能把Demo转名当交付 |
| X03 | PG连接/RLS/序列/89迁移耦合已核；SQLite3.50.4原语PASS；Brewlog服务器SQLite源码参考 | PARTIAL；Docker/运行资源BLOCKED，better-sqlite3/实际服务器未测，无PG必要性结论 |
| X04 | PGlite进程内与SW mock不覆盖真机；计时源码有baseline | BLOCKED：无Android/浏览器授权，冷启动/重启/配额/后台/多标签未测 |
| X05 | P02九项局部PASS；AI现有上游主要server-only | PARTIAL；真实浏览器CORS/HTTPS与端点BLOCKED，包装识别和凭据全路径NOT_IMPLEMENTED |
| X06 | R/shot-form、shot-parameters、sensory、layout、主题、timer/硬编码审计 | PARTIAL；完整中文资源、半星六维、预设模板等有缺口，真实布局体验BLOCKED |
| U01 | 快速复用入口/表单源码，未记录真实操作步骤/耗时 | BLOCKED；Android常见路径实录，10–15秒只作目标 |
| U02 | responsive/form/timer源码存在，未触控或输入 | BLOCKED；单手/大字/错误保输入/横向溢出实测 |
| U03 | 详情/比较组件可参考，未实际桌面使用 | BLOCKED；宽屏筛选、差异、缺值/单位、非颜色提示 |
| U04 | 主题/labels源码存在，英文硬编码需改 | BLOCKED；双语布局、系统主题/切换、对比度/焦点/键盘 |
| U05 | 同步/AI反馈有上游实现，不等于本项目库存/解绑提示 | BLOCKED；空态/加载/错误/离线/待传/冲突可操作反馈 |

PARTIAL包含审计与局部实测证据，不代表缺少设备项通过；C当前全部正式UI/业务仍NOT_IMPLEMENTED。不能以PASS总数对候选排名。

## 7. 最小补测清单与发布门槛

这些是获批后正式阶段验收，不是继续Phase0的第三个原型。执行浏览器/真机操作前仍遵循宿主授权；本报告没有自动获得该权限。

1. **Alpha / S01/S02/X04/U01–U05**：记录Android型号、系统/Chrome版本、普通新配置和持久化状态；初始化→5袋/10次/包装与设备图→飞行模式下增删改、草稿/失败/调磨→关闭重开→核字节、库存、快照。测存储不足/浏览器清理提示与独立备份。记录冷启动、常见复用流程步骤/耗时及桌面中英主题截图；无痕测试不代替正常配置。
2. **Alpha / A03/A04/S07/S12/S14**：100g−7−14−3=76g、正常饮用1杯；编辑/删除/重复保存；75g盘点的included/excluded/unknown、创建晚但物理早补录及旧记录改删；配方设备变更不改旧快照。出现因果未知要可继续记录但明确余额待确认。
3. **Alpha / A11/X05/C02**：获授权浏览器及测试端点后分别测文本/真实包装视觉，Base URL四种路径；允许/拒绝CORS预检及实际POST、HTTPS/mixed content、401/403、超时/断网/畸形/不支持视觉；凭据清除/退出范围/重置，并搜导出/同步/日志/缓存均不含合成Key。记录真实识别错误，不用mock替代识别效果。
4. **Alpha / S08/S10/S11/S12**：正常新配置完整含图备份恢复及重启；损坏hash、未知版本、Zip Slip/绝对路径、过大展开/缺图/孤儿引用、空间不足/中断均不破坏原库；字段/设备/配方快照可解释。Beta再测用户四类型字段改名/单位/删除。
5. **Beta / S03–S09/S14–S16**：Android+桌面真实两端，变更评分/不同字段/删改交换顺序；服务端已提交后断响应、500、客户端重启/服务器重启；时钟±偏差；75/75和75/72及同值不同覆盖；包装/设备图部分失败；5袋10次含图首次迁入、重复/中断/迁入时本地新增；未同步退出/解绑后恢复网络。每项验证双方版本、原子性、回执及余额，不仅看最后页面。
6. **Beta / S10/B04**：另一端有新数据、本端有待传时恢复旧备份；先暂停并保护待传、暂存校验/二次确认，**仅成功提交时解绑与切换数据集**；取消、坏包或导入/提交中断须完整保留原数据、原绑定/游标/队列及可恢复的同步状态。测generation隔离、旧在途响应不得写回；成功后重启/联网仍是独立本地，重连必须明确选择安全迁入。服务器完整快照恢复后epoch变更，旧客户端不能自动回放。
7. **Beta / S13/X03/B04**：干净机器按Compose部署、记录驱动/镜像/SQLite版本、启动/RSS/CPU/文件增长和有图备份体积；所有未授权数据/图片/同步/备份读写拒绝；登录限流/Origin/CSRF；实际定期备份、新卷恢复与升级回退。当前Docker缺失不豁免该验收。
8. **V1 / C01–C05**：A/B全回归、AI调参草稿不改历史库存、完整统计口径/跨币种、配方简单导出分享、指南/换算、许可/源码提供/使用部署恢复文档。未解决静默丢数、库存错误、密钥泄露、无图恢复或账户越权均No-Go。

## 8. 证据定位与重现注意

E下所有同名`.json`列精确命令及退出码，`.log`是原始输出；不要把断言数当用例数、skip当通过、文档所称包体当本机测量。初始/规范换行和全局preload试验均保留，正确聚焦方式见§2。完整源码路径及许可证在SOURCE_AUDIT，建议协议在ARCHITECTURE_PROPOSAL。

未把原型直接移成生产代码；没有在Phase0补齐候选缺少的盘点、界面、备份、AI或同步。报告完成后停在用户路线批准门槛。
