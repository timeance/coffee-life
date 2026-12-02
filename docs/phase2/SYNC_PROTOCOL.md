# Beta 同步实现契约

用户已授权连续开发 Phase 2/3，暂不等待 Alpha 人工验收；未测目标环境继续保留未测状态。沿用方案 C 的有限领域同步、IndexedDB 和单用户 SQLite 服务。

协议版本1。服务使用 HttpOnly 会话 cookie、显式允许的 Origin 与 JSON 写请求；UI 同源部署。开发可显式允许 loopback origin，不能任意反射 Origin。业务数据绝不含 AI 配置或登录凭据。

- `POST /api/login` `{password}`；`POST /api/logout`；`GET /api/session` 返回 `{protocol:1,epoch,datasetId}`。
- `POST /api/sync` 接收 `{protocol:1,epoch,opId,changes:[{table,id,baseRevision,baseOpId?,data}]}`，一组变动原子提交。`baseRevision` 为最后确认的服务端实体版本（新建0）；若同实体已有未回执操作，绑定前驱 `baseOpId`，不可在发送重试时重新解释基准。
- 回应 `{status:'applied'|'conflict',opId,epoch,changes:[{table,id,serverRevision,data}],conflict?}`。同epoch/opId规范化JSON摘要相同返回原回执，载荷不同拒绝。冲突不改规范实体，保留候选和回执；后继操作在前驱冲突时不能继续应用。
- `GET /api/changes?cursor=N&limit=N&watermark=N` 返回 `{epoch,watermark,cursor,hasMore,changes:[{seq,table,id,serverRevision,data}]}`。首批固定上界，分页完整应用与本地游标同事务；不跳过尚未应用页。`GET /api/session` 只向已认证客户端透露数据集身份。
- 领域表：`coffees,bags,equipment,gearSets,recipes,brews,adjustments,stocktakes,attachments,fieldDefinitions`。全部实体稳定ID、修订、墓碑；服务端版本与本地编辑修订分开。`data` 为完整领域行，附件将 `blob` 转为 `base64`；字节/hash/类型及归属须验证，图和引用同组提交，不接受SVG/HTML。未知表与敏感settings不传。
- 每个实体变动保留唯一 `factId`（兼容旧行缺省）；盘点覆盖和确认另存事件factId，避免两个设备的相同本地数字修订被误认为相同消耗事实。不同字段可保守保留双方，不能静默覆盖。
- 本地启用同步后，领域行和不可变outbox原子落库。初次迁入保留ID及本地数据，先拉远端、无相同ID则保留两集合；重复ID有不同内容则保留冲突，禁止覆盖全库。图片可读和清单核对完成前不能显示迁入成功。
- 冲突候选、本地事实、基准和远端事实保留；用户选择后以新opId与当前服务端版本提交。删除/修改冲突不自动复活；并发同值盘点只有完整覆盖与上下文相同时才可合并，否则保守待确认。
- 恢复/解绑更新本地generation，迟到请求不得写入；恢复成功原子解绑并清理运输状态，失败/取消保持数据、绑定和队列。服务端恢复必须更换epoch，旧队列只能停下等待用户重新迁入。

这是具体实施协调契约，不代表实现或验收已经通过。自动化与浏览器结果另记。
