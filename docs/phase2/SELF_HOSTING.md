# Beta 单用户自托管服务

本实现使用 Node 24、better-sqlite3 13.2.0、SQLite WAL 和 sharp 0.35.6。安装版本来自 npm registry，并锁在 `server/package-lock.json`。服务提供同源静态 `dist/` 与私有同步 API；没有注册、多用户、公开附件地址或 AI 代理。`data.datasetId` 是设备本地命名空间，不作为授权依据。所有业务 API 都经过单用户会话认证，恢复后通过 epoch 隔离旧队列。

## 本机启动

从仓库根目录执行，使用 Node 24：

```powershell
npm ci --prefix server --ignore-scripts --registry=https://registry.npmjs.org --no-audit --no-fund
npm run build
$env:COFFEE_ORIGIN = 'http://127.0.0.1:3000'
$env:COFFEE_INSECURE_LOCAL = '1'
$env:COFFEE_DB = 'H:\your-private-data\coffee.sqlite'
$env:COFFEE_PASSWORD_FILE = 'H:\your-private-secrets\coffee-password.txt'
node server/index.mjs
```

先使用可信本地编辑器在仓库外创建密码文件，只含一个至少 12 字符的强密码和可选末尾换行，限制为服务账户可读；不要将其提交或放入 `dist/`。不通过命令行、普通环境变量或日志传递真实密码。第一次启动从文件初始化 scrypt 哈希；以后已初始化的数据库可不再提供密码文件。也可以先执行 `node server/cli.mjs init <database>`，同样通过 `COFFEE_PASSWORD_FILE` 取值。没有密码文件且库未初始化时启动失败，不生成默认密码。

`COFFEE_INSECURE_LOCAL=1` 仅用于显式 loopback Origin，本地测试 cookie 不带 Secure。`NODE_ENV=production` 禁止该选项。正常生产使用 HTTPS、Secure/HttpOnly/SameSite=Strict 的 `__Host-coffee-session` cookie。开发模式 CSP 允许 `http://127.0.0.1:*`、`http://localhost:*`、`http://[::1]:*` 的显式本机模型测试；生产仅同源与 HTTPS。此处只提供服务启动命令，不代表已进行浏览器、手机、TLS 或生产验收。

默认监听 `127.0.0.1:3000`。反向代理转发至容器时设置 `HOST=0.0.0.0`。`COFFEE_ORIGIN` 是浏览器使用的完整 Origin（协议、域名、端口，无路径/末尾斜杠），多个显式允许值以逗号分隔。API 不反射 Origin、不开放 CORS；建议将前端和 API 放同一 Origin。不要把源文件、数据库或备份目录配置成静态根目录。更改 Origin 会改变浏览器本地数据空间，迁移地址前先备份。

## 工厂和协议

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

测试可显式传合成 `password`、loopback `allowedOrigins` 和 `secureCookies:false`；生产入口只读取文件或已初始化哈希。工厂返回 `{server,store,close}`，`store.get(table,id)` 返回 `{table,id,serverRevision,data}` 或 null。`close()` 等待 HTTP 请求结束、关闭数据库、释放服务锁。

端点严格沿用 `SYNC_PROTOCOL.md`：

| 请求 | 响应 |
|---|---|
| `POST /api/login`，JSON `{password}` | JSON `{ok:true}` 与 HttpOnly cookie |
| `POST /api/logout`，JSON `{}` | JSON `{ok:true}` 与失效 cookie |
| `GET /api/session` | `{protocol:1,epoch,datasetId}` |
| `POST /api/sync` | `{status,opId,epoch,changes,conflict?}` |
| `GET /api/changes?cursor=0&limit=100&watermark=N` | `{epoch,watermark,cursor,hasMore,changes}` |

写请求必须具有允许列表内的 Origin 和 JSON Content-Type。登录按直接连接 IP 限制 15 分钟内 5 次尝试，并有每分钟 30 次总额限制；不相信 `X-Forwarded-For`。反向代理下该 IP 限额会保守地共用。进程重启会重置内存限速窗口。会话有效期 12 小时，数据库只存随机令牌的 SHA-256，不存明文令牌。API 返回通用错误，不记录请求、密码、cookie、AI Key 或原始数据库错误。

共享入口 `shared/protocol.mjs` 为纯浏览器模块，导出 `SYNC_TABLES`、`canonicalJSON(value)`、`validateEnvelope(value)`，并有 `.d.mts` 声明。校验成功返回原信封，失败抛错。规范化遵循 ECMAScript JSON 数字序列化，键按 UTF-16 序排序；数组保持顺序，`-0` 变成 `0`，Unicode 保留且不做正规化，missing 与 null 不同；拒绝 undefined、非有限数、孤立代理项、稀疏数组、非 JSON 对象和循环。摘要覆盖整个信封，包括完整领域行与前驱字段。

一次同步允许 1–20,000 个不同实体，HTTP JSON 最大 128 MiB；单附件最大 10 MiB，整组附件合计最大 64 MiB。超过限制明确失败，不能把部分迁入当成功。首版不是大图库分片上传平台；大于这些上限的数据需要后续明确分批迁入方案。拉取每页 1–200 条，第一次请求选定 watermark，后续分页必须回传；后来的更改留给下一轮。游标超出现有序列时拒绝并要求重新基线。

附件将 blob 替换为标准带 padding 的 base64。服务器在写事务外检查长度、SHA-256、PNG/JPEG/WebP 签名、实际解码、最多 40MP、边长不超过 12,000、单页图片。客户端负责重编码去元数据；服务器不重编码已提交字节，以保持摘要和 ID 不变。SVG/HTML 不接受。图片实体和双向 owner 引用必须同时完整；字节保存在 SQLite BLOB，图片元数据不能单独获得成功回执。变更日志与回执还保留完整 wire 快照，会增加磁盘占用。

同 epoch/opId 重试返回原持久回执，改 payload 返回 409。`baseOpId` 只能引用已成功回执里同实体的版本；前驱缺失或冲突会保守冲突，不能静默重设基准。CAS、引用、默认配方唯一性、实体、BLOB、变更序号与回执在同一短写事务完成。冲突回执 `changes` 含当前存在的规范行，`conflict.candidates` 含完整原提交意图；默认配方冲突还返回已有默认配方。终态冲突不改规范实体；解决使用新 opId 和当前服务端修订。

删除是修订墓碑，旧编辑不能复活。仍被活跃对象引用的对象限制删除，设备/配方建议归档；自定义字段历史快照不要求原定义仍存活。已删除 Brew 仍可作为盘点历史证据。盘点保留 coverage/relations/factId，不按设备时间或本地 revision 猜测因果，不自动合并并发盘点。默认配方条件使用现有客户端语义：scope、method、相应 Coffee、排序设备集合及 attributes 字符串；SQLite 唯一索引与事务检查共同保护。

## Docker / Compose

Dockerfile 使用 Node 24.13.0 Debian slim 多阶段构建：客户端构建、服务端依赖、非 root 运行层。独立安装服务端 lock，生产镜像不带编译工具。运行 UID/GID 1000，根文件系统只读，数据库与备份分卷，关闭额外 capabilities。

将下面两个变量配置到宿主环境，再执行：

```powershell
$env:COFFEE_ORIGIN = 'https://coffee.example'
$env:COFFEE_PASSWORD_FILE = 'H:\your-private-secrets\coffee-password.txt'
docker compose build
docker compose up -d
```

Compose 只含一个服务，端口默认只映射宿主 loopback；需要自行配置可信 HTTPS 反向代理，同源转发 UI 与 `/api/`。secret file 不放入构建上下文，容器只读挂载 `/run/secrets/coffee_password`。不要为解决读权限而开放所有人的文件权限。命名卷首次挂载继承镜像目录的 node 账户归属；绑定宿主目录时预先核对 UID/GID。

本机没有 Docker 命令，**Docker build、Compose、Linux native 驱动和 secret 权限实际运行均未测**；上述命令是部署说明，不是已部署记录。没有对外部署或发布。

## 自动和手动数据库备份

默认每 86,400,000ms（24 小时）调用 better-sqlite3 在线备份 API，目标 `COFFEE_BACKUP_DIR`（默认 `./data/backups`）。`COFFEE_BACKUP_INTERVAL_MS` 可配置为 60,000–2,147,483,647ms；备份串行运行，失败写脱敏告警，不删除旧备份。进程应持续运行满间隔才触发自动备份。需要自行监测磁盘空间和保留策略，本版本不自动回收。

手动在线一致快照：

```powershell
node server/cli.mjs backup H:\your-private-data\coffee.sqlite H:\independent-backups\coffee-2026-12-02.sqlite
```

备份包含业务行、附件 BLOB、墓碑、修订及必要冲突事实，使用 SQLite online backup，进行 integrity_check，并在副本中删除 auth/sessions 后 VACUUM，避免将哈希或会话带入普通备份。输出目标必须不存在；失败不会覆盖已有快照。不能在活跃 WAL 时只复制主数据库文件。服务端维护快照是 SQLite 文件，区别于客户端的可移植完整备份包。

Compose 的备份卷与数据库卷逻辑分离，但仍可能位于同一物理磁盘；应把验证过的快照复制到独立受保护位置。备份包含个人业务数据与冲突候选，按私密数据保管。账号重新初始化不影响业务 ID。历史回执、墓碑和变更证据不会随普通清理删除。

## 离线恢复与升级

1. 停止服务，等待关闭 SQLite 连接；在 Compose 使用 `docker compose stop`。保留当前数据库及待同步设备数据。恢复 CLI 和服务器共用 `<db>.lock`，正常启动不允许绕过。异常退出后只有确认没有服务或恢复进程使用该库，才人工移除陈旧锁。
2. 使用恢复 CLI，源快照与目标文件必须不同。默认拒绝已存在目标；`--replace` 是显式替换选项，旧库会保存在旁边的 `.before-restore-<uuid>`。目标残留 WAL/SHM 时拒绝恢复，先查清服务是否已关闭并用 SQLite 正常 checkpoint，不能凭猜测删除 sidecar。

```powershell
node server/cli.mjs restore H:\independent-backups\coffee-2026-12-02.sqlite H:\your-private-data\coffee.sqlite --replace
```

3. 恢复先在独立暂存库检查版本、SQLite 完整性、每个领域行、全部媒体实际字节及引用/默认配方不变量；失败不替换原库。验证通过后清理旧运输回执/会话、生成新的 epoch、重建变更基线，再替换目标。源快照保持不动。
4. 使用密码文件重新初始化认证或首次启动时初始化。新登录不会恢复旧会话。客户端必须重新握手；旧 epoch 的排队操作被拒绝，不自动回放到恢复后的服务器。客户端先备份未同步更改，再明确解绑/重新迁入并处理冲突。
5. 重启后验证业务数量、图片可读、墓碑/库存/配方，保留旧库至验收通过。升级先完成独立备份，并核对应用 schema 版本；当前仅支持 schema 1，未来版本拒绝启动，不自动降级。

## 许可证与验证记录

应用目标 `AGPL-3.0-only`。普通构建输出 `/source.zip`，Docker 构建另输出 `/source.tar.gz`，含对应客户端/服务端源码、构建清单及许可通知；修改后对外提供时应同时更新对应源码。服务端第三方许可见 `server/notices/`：better-sqlite3 MIT（保留 Joshua Wise 原版权），sharp Apache-2.0，其分发的 libvips 及组件包含 LGPL-3.0-or-later 和各组件许可。锁文件记录各平台依赖许可证，镜像保留依赖包自带通知；平台原生二进制的完整通知/可重链接或对应源码义务仍需在实际分发环境核查，不能将 Windows 本机通过当成 Linux 发布许可验收。

2026-12-02 在 Windows、Node 24.13.0 / npm 11.8.0 执行：

- `npm view better-sqlite3 version engines license dist.integrity --registry=https://registry.npmjs.org`：13.2.0 / MIT / Node >=22。
- `npm view sharp version engines license --registry=https://registry.npmjs.org`：0.35.6 / Apache-2.0。
- `npm install --registry=https://registry.npmjs.org --no-audit --no-fund`（`server/`）：成功，lock 落盘；真实 better-sqlite3 查询 SQLite 3.54.1。
- `npx vitest run tests/server.test.ts`：29/29 通过（最终全套回归中的服务端部分）。覆盖 canonical JSON、持久回执/重启/载荷变更、CAS/前驱/跨连接竞争、固定 watermark、epoch、墓碑/关联、默认配方及自定义 key 唯一性、20,000 行迁入、媒体 BLOB 与损坏拒绝、异步解码期间关联删除、SQL 中途失败完整回滚、日期/范围/未知剂量、历史自定义快照、真实 HTTP 认证/Origin/JSON/限速/路径穿越、WAL 备份、BLOB 恢复与实际 CLI。
- `node --check` 检查全部 `server/*.mjs` 和 `shared/protocol.mjs`：通过。
- 额外通过 `node --input-type=module` 启动隔离的 `node server/index.mjs` 子进程，配置显式合成密码文件和 `COFFEE_BACKUP_INTERVAL_MS=60000`：真实密码文件初始化、HTTP 登录与写入成功；等待实际 60 秒定时器后生成快照，SQLite `integrity_check=ok`、1 条业务实体、0 条 auth/session。子进程及合成数据已清理。
- `docker --version`：命令不存在。Docker/Compose 未执行；浏览器、真机、真实 TLS、资源容量、定时器等待 24 小时等未由此单测覆盖。

自动化通过只证明对应测试边界，不代表整个 Beta 阶段已由用户验收。
