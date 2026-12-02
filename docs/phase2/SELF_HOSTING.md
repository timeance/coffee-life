# Beta 单用户自托管服务

本服务基于 Node 24、`better-sqlite3 13.2.0`、SQLite WAL 模式与 `sharp 0.35.6` 实现，依赖版本来自 npm registry 并锁定于 `server/package-lock.json`。服务同源托管静态前端 `dist/` 与私有同步 API，不提供注册、多用户、公开附件链接或 AI 代理。`data.datasetId` 仅作为设备本地命名空间，不作为授权依据；所有业务 API 均受单用户会话认证保护，服务端恢复后通过更换 `epoch` 隔离旧客户端队列。

## 本机启动

在仓库根目录使用 Node 24 执行：

```powershell
npm ci --prefix server --ignore-scripts --registry=https://registry.npmjs.org --no-audit --no-fund
npm run build
$env:COFFEE_ORIGIN = 'http://127.0.0.1:3000'
$env:COFFEE_INSECURE_LOCAL = '1'
$env:COFFEE_DB = 'H:\your-private-data\coffee.sqlite'
$env:COFFEE_PASSWORD_FILE = 'H:\your-private-secrets\coffee-password.txt'
node server/index.mjs
```

- **密码初始化**：请先使用可信本地编辑器在仓库外创建密码文件，仅包含一个至少 12 字符的强密码（允许末尾换行），权限限制为仅服务账户可读，切勿提交到仓库或放入 `dist/`，也不要通过命令行参数、普通环境变量或日志传递明文密码。库内尚无认证哈希时，首次初始化会读取该文件并计算、保存 `scrypt` 哈希；已有认证哈希时，应用跳过文件读取。直接运行 Node 时，后续启动可不再提供密码文件；下文 Compose 配置仍要求宿主提供存在的 secret 源文件，这一挂载条件不会因应用跳过读取而消失。也可提前通过 `COFFEE_PASSWORD_FILE` 运行 `node server/cli.mjs init <database>` 完成初始化。未初始化且缺少密码文件时服务拒绝启动，不生成默认密码。
- **本地开发与生产 Cookie / CSP 边界**：`COFFEE_INSECURE_LOCAL=1` 仅限显式 loopback Origin 本机测试（不加 `Secure` Cookie 标志），在 `NODE_ENV=production` 下强制禁用。生产环境必须使用 HTTPS，配合带 `Secure`、`HttpOnly`、`SameSite=Strict` 属性的 `__Host-coffee-session` Cookie。开发模式 CSP 允许 `http://127.0.0.1:*`、`http://localhost:*`、`http://[::1]:*` 以便本机模型测试；生产模式仅允许同源与 HTTPS。上述命令仅说明启动方式，不代表已完成浏览器、手机、TLS 或生产验收。
- **监听与 Origin 配置**：默认监听 `127.0.0.1:3000`；反向代理转发至容器时可设为 `HOST=0.0.0.0`。`COFFEE_ORIGIN` 须填写浏览器实际访问的完整 Origin（协议、域名、端口，不含路径与末尾斜杠），多个显式允许值用英文逗号分隔。API 不反射 `Origin`、不开放 CORS，建议前端与 API 同源部署。切勿将源码目录、数据库或备份目录设为静态根目录；更换 Origin 会切换浏览器本地存储空间，迁移前请先备份。

## 工厂函数与同步协议

```js
import { createApp } from './server/app.mjs';
const app = await createApp({
  dbPath: '/private/coffee.sqlite',
  distDir: '/app/dist',
  allowedOrigins: ['https://coffee.example'],
  secureCookies: true,
  passwordFile: '/run/secrets/coffee_password',
});
app.server.listen(3000, '127.0.0.1');
// await app.close();
```

测试环境可显式传入合成 `password`、loopback `allowedOrigins` 与 `secureCookies: false`；生产入口仅读取密码文件或库内已初始化哈希。工厂函数返回 `{ server, store, close }`：`store.get(table, id)` 返回 `{ table, id, serverRevision, data }` 或 `null`；`close()` 会等待在途 HTTP 请求完成、关闭数据库并释放服务锁。

HTTP 端点严格遵循 `SYNC_PROTOCOL.md`：

| 请求 | 响应 |
|---|---|
| `POST /api/login`，JSON `{password}` | JSON `{ok:true}` 与 HttpOnly cookie |
| `POST /api/logout`，JSON `{}` | JSON `{ok:true}` 与失效 cookie |
| `GET /api/session` | `{protocol:1,epoch,datasetId}` |
| `POST /api/sync` | `{status,opId,epoch,changes,conflict?}` |
| `GET /api/changes?cursor=0&limit=100&watermark=N` | `{epoch,watermark,cursor,hasMore,changes}` |

- **认证、CSRF 与限流**：所有写请求必须携带允许列表内的 `Origin` 且 `Content-Type` 为 JSON。登录按直接连接 IP 限制 15 分钟内最多 5 次尝试，并设每分钟 30 次全局上限；服务不信任 `X-Forwarded-For`，在反向代理后该 IP 限额会保守共用，进程重启会重置内存限流窗口。会话有效期 12 小时，数据库仅保存随机令牌的 SHA-256 摘要，不存明文令牌。API 统一返回脱敏错误，不记录请求体、密码、cookie、AI Key 或原始数据库异常。
- **规范化 JSON 与协议校验**：共享模块 `shared/protocol.mjs` 为纯浏览器兼容模块，导出 `SYNC_TABLES`、`canonicalJSON(value)`、`validateEnvelope(value)` 并附 `.d.mts` 类型声明；校验通过返回原信封，失败抛错。规范化遵循 ECMAScript JSON 数字序列化，键按 UTF-16 码元排序，数组保序，`-0` 归一为 `0`，保留 Unicode 不做正规化，区分字段缺失与 `null`；拒绝 `undefined`、非有限数、孤立代理项、稀疏数组、非普通 JSON 对象与循环引用。幂等摘要覆盖整个信封（含完整领域行与前驱字段）。
- **批量与分页上限**：单次同步允许 1–20,000 个不同实体，HTTP JSON 请求体上限 128 MiB；单张附件上限 10 MiB，单组附件总计上限 64 MiB。超限将整体拒绝，不会将部分迁入当作成功；首版不作为大图库分片上传平台，超出上限的数据需后续采用明确分批迁入方案。拉取每页 1–200 条，首页固定 `watermark` 并由后续分页原样回传，期间新增变更留待下一轮拉取；游标超出当前序列时拒绝并要求重新基线。
- **附件与媒体校验**：传输层将附件 `blob` 编码为标准带 padding 的 base64。服务端在写事务之外完成长度、SHA-256、PNG / JPEG / WebP 文件头签名与实际解码校验（上限 40MP、单边不超过 12,000 px、单页静态图），不接受 SVG / HTML。客户端负责重编码去元数据；服务端不重编码已提交字节，以保持摘要与 ID 一致。图片实体与双向宿主引用须同组原子提交，原始字节存为 SQLite BLOB，图片元数据不会单独获得成功回执。注意：变更日志与回执同时保存完整 wire 快照，会相应增加磁盘占用。
- **幂等、前驱与冲突**：同 `epoch` 与 `opId` 重试返回原持久回执，更改载荷则返回 409。`baseOpId` 仅能引用已成功回执中同一实体的服务端版本；前驱缺失或冲突时保守返回冲突，不静默重设基准。CAS、引用检查、默认配方唯一性、实体与 BLOB 写入、变更序号及回执均在同一短写事务内完成。冲突回执的 `changes` 返回当前规范行，`conflict.candidates` 保留原提交意图（默认配方冲突亦附带当前默认配方）。终态冲突不改写规范实体，解决后须以新 `opId` 和当前服务端修订提交。
- **墓碑、盘点与唯一约束**：删除通过修订墓碑表达，旧编辑不能复活已删记录。仍被活跃对象引用的记录限制删除，设备与配方建议归档；自定义字段的历史快照不要求原定义存活，已删除冲煮仍可作为盘点历史证据。盘点保留 `coverage` / `relations` / `factId`，不按设备时钟或本地 revision 猜测因果，也不自动合并并发盘点。默认配方唯一性沿用客户端条件语义（`scope`、`method`、对应 `coffeeId`、排序后设备集合及 `attributes` 字符串），由 SQLite 唯一索引与事务检查双重保障。

## Docker / Compose

`Dockerfile` 采用 `Node 24.13.0` Debian slim 多阶段构建（客户端构建、服务端依赖安装、非 root 运行层），服务端独立按锁文件安装，生产镜像不含编译工具。运行阶段使用 UID/GID 1000、只读根文件系统、数据库与备份分离数据卷，并移除额外 Linux capabilities。

在宿主环境配置以下两个变量后执行：

```powershell
$env:COFFEE_ORIGIN = 'https://coffee.example'
$env:COFFEE_PASSWORD_FILE = 'H:\your-private-secrets\coffee-password.txt'
docker compose build
docker compose up -d
```

- Compose 仅定义单一服务，端口默认只绑定宿主 loopback；请自行前置可信 HTTPS 反向代理，同源转发前端与 `/api/`。
- 密码文件不进入构建上下文，以只读 secret 挂载至容器内 `/run/secrets/coffee_password`；切勿为规避权限报错而将宿主文件设为全局可读。命名卷首次挂载会继承镜像目录的 `node` 属主；若改为绑定宿主目录，请提前核对 UID/GID 权限。
- **首次初始化的 secret 权限**：新库首次读取时，挂载文件须对容器 UID/GID 1000 实际可读；宿主其他属主的 `0600` 文件可能不可读。请核对目标环境的挂载后属主、组和 mode，仅赋予服务所需权限，不能仅凭宿主路径存在判定可读。已有认证哈希时应用不再读取 secret；Compose 仍需源文件存在。Linux `EACCES`、权限映射与新卷首次初始化尚待目标容器实测。
- **历史与后续验证分开记录**：下方 Windows 阶段记录中 `docker --version` 不存在，Docker / Compose 未在该本机执行。后续提交 `22a1bcf` 的 Windows / Ubuntu 宿主 CI 自动化及 Linux 镜像 build-only 已通过，见 [仓库验证记录](../PUBLICATION.md)；提交 `3a8d029` 的后续 CI 亦有成功记录，见 [CI run 46791347035](https://github.com/timeance/coffee-life/actions/runs/46791347035)。这些历史结果不验证本地修订；Compose 启动、目标容器原生模块 / 卷 / secret 权限、重启与恢复仍待实测，不构成部署或镜像发布记录。

## 自动与手动数据库备份

- **自动在线备份**：服务默认每 `86,400,000` ms（24 小时）调用 `better-sqlite3` 在线备份 API，输出至 `COFFEE_BACKUP_DIR`（默认 `./data/backups`）。`COFFEE_BACKUP_INTERVAL_MS` 允许配置为 `60,000`–`2,147,483,647` ms；备份串行执行，失败输出脱敏告警且不删旧备份。进程须持续运行满一个间隔才会触发，且本版本不自动清理旧快照，请自行监控磁盘空间与保留策略。
- **手动在线一致快照**：

```powershell
node server/cli.mjs backup H:\your-private-data\coffee.sqlite H:\independent-backups\coffee-2026-12-02.sqlite
```

- **备份内容与安全**：快照包含业务行、附件 BLOB、墓碑、修订及必要冲突事实；经 SQLite online backup 与 `integrity_check` 校验后，在副本中清除 `auth` 与 `sessions` 表并执行 `VACUUM`，避免认证哈希或会话令牌进入普通备份。输出路径必须尚不存在，失败不覆盖已有快照。切勿在活跃 WAL 模式下仅复制主数据库文件；服务端 SQLite 运维快照与客户端可移植 ZIP 备份互不等价。
- **异地保管提示**：Compose 的备份卷与数据库卷虽逻辑分离，仍可能位于同一物理磁盘，请将校验通过的快照复制到独立受保护位置。备份含个人业务数据与冲突候选，应按私密数据妥善保管。重新初始化账号不影响业务 ID，历史回执、墓碑与变更证据亦不会随普通清理移除。

## 离线恢复与升级

1. **停服与锁检查**：先停止服务并等待 SQLite 连接完全关闭（Compose 环境执行 `docker compose stop`），同时保留当前数据库与各设备未同步数据。恢复 CLI 与服务共用 `<db>.lock` 互斥锁，正常运行禁止绕过；仅在进程异常崩溃并确认无任何进程占用数据库后，方可人工移除陈旧锁文件。
2. **执行离线恢复**：源快照与目标路径必须不同。默认拒绝覆盖已有目标；确需替换时须显式附加 `--replace`，原库会保留在同目录的 `.before-restore-<uuid>` 文件中。若目标位置仍残留 `-wal` / `-shm` 旁路文件，CLI 会拒绝恢复，请先确认服务已停并用 SQLite 正常 checkpoint，切勿盲目删除旁路文件：

```powershell
node server/cli.mjs restore H:\independent-backups\coffee-2026-12-02.sqlite H:\your-private-data\coffee.sqlite --replace
```

3. **先校验后切换**：恢复流程先在独立暂存库中校验 schema 版本、SQLite 完整性、全部领域行、全部附件实际字节以及引用与默认配方不变量；校验失败不替换原库。校验通过后，在暂存库中清理旧回执与会话、生成全新 `epoch`、重建变更基线；若目标已存在，先保留旧库副本，再切换暂存库为目标，切换失败时尝试恢复旧目标。两次重命名不是一次不可分割的原子替换，进程在切换间异常退出的恢复仍需人工核对；源快照保持不变。
4. **重新认证与客户端重连**：使用密码文件重新初始化认证（或在首次启动时初始化）；新登录不会沿用旧会话。旧 `epoch` 下的客户端排队操作将被拒绝，不会自动回放到恢复后的服务端——请先在各客户端备份未同步更改，再明确解绑 / 重新迁入并核对冲突。
5. **复核与升级**：重启服务后核对记录数、图片可读性、墓碑、库存与配方，确认无误后再清理旧库副本。升级前务必完成独立备份并核对 schema 版本；当前仅支持 schema 1，遇到更高版本会拒绝启动，不做自动降级。

## 许可证与阶段验证记录

- **许可与对应源码**：应用采用 `AGPL-3.0-only`。普通构建与 Docker 构建均通过现有构建脚本输出 `/source.zip`（设置页提供下载），内含客户端与服务端对应源码、构建清单及许可通知；不再额外生成 tar 归档。修改后对外提供服务时应同步更新对应源码。服务端第三方许可声明见 `server/notices/`：`better-sqlite3` 为 MIT（保留 Joshua Wise 原版权），`sharp` 为 Apache-2.0，其附带的 `libvips` 及原生组件包含 LGPL-3.0-or-later 及各组件许可。锁文件记录了各平台依赖许可，镜像保留依赖包自带通知；在正式分发二进制镜像前，仍须在实际目标环境核查平台原生二进制的完整通知、可重链接或对应源码义务，不能以 Windows 本机结果代替 Linux 分发许可验收。

以下为 2026-12-02 在 Windows、Node `24.13.0` / npm `11.8.0` 环境下的历史阶段验证记录（归档于提交 `3a8d029`，不是本地修订后的重跑结果）：

- `npm view better-sqlite3 version engines license dist.integrity --registry=https://registry.npmjs.org`：`13.2.0` / MIT / `Node >=22`。
- `npm view sharp version engines license --registry=https://registry.npmjs.org`：`0.35.6` / Apache-2.0。
- `npm install --registry=https://registry.npmjs.org --no-audit --no-fund`（`server/`）：安装成功并写入锁文件；真实 `better-sqlite3` 查询 SQLite `3.54.1`。
- `npx vitest run tests/server.test.ts`：29/29 通过（最终全套回归的服务端部分），覆盖规范化 JSON、持久回执 / 重启 / 载荷变更、CAS / 前驱 / 跨连接竞争、固定 `watermark`、`epoch`、墓碑与引用、默认配方与自定义 key 唯一性、20,000 行迁入、媒体 BLOB 与损坏拒绝、异步解码期关联删除、SQL 中途失败回滚、日期 / 范围 / 未知剂量、历史自定义快照、真实 HTTP 认证 / Origin / JSON / 限流 / 路径穿越、WAL 备份、BLOB 恢复与真实 CLI。
- `node --check` 检查全部 `server/*.mjs` 与 `shared/protocol.mjs`：通过。
- 隔离启动 `node server/index.mjs` 子进程（`node --input-type=module`），配置显式合成密码文件与 `COFFEE_BACKUP_INTERVAL_MS=60000`：密码文件初始化、HTTP 登录与写入成功，等待实际 60 秒后自动生成快照，校验 SQLite `integrity_check=ok`、1 条业务实体、0 条 `auth` / `sessions`；子进程及合成数据随后清理。
- `docker --version`：命令不存在。Docker / Compose 未执行；浏览器、真机、真实 TLS、资源容量及 24 小时间隔等待未由本组单测覆盖。

自动化测试通过仅证明对应测试边界，不代表整个 Beta 阶段已获用户验收。
