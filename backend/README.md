# M1-01 本地后端骨架

基线：`D:\project\gap\docx\openapi.m0-02.yaml`，版本 `0.2.0-local.1`。M1-01 提供 `GET /v1/health`（数据库可连接时 `200 {"status":"ok"}`；失败时 `503 DATABASE_UNAVAILABLE`）。M1-03 已提供受控测试会话与本人资料接口，见 [接口说明](docs/M1-03接口与运行说明.md)。卡片业务接口从 M1-05 开始，不能据此认为已验收。

## 本地运行

需要 Node 24、PostgreSQL 16。本机分别创建 `gap_dev`、`gap_test` 数据库及对应最小权限账号；不要共用数据库。复制 `.env.example` 和 `.env.test.example` 为本地环境文件，设置各自 `DATABASE_URL`；环境文件不提交。`TEST_SESSION_SECRET` 和 `CURSOR_SIGNING_SECRET` 均由环境变量注入且至少 32 字节，不写入文件或日志；测试会话只在 development/test 启用。运行方法及筛选密钥见 [M2-05 接口说明](docs/M2-05接口与运行说明.md)。

PowerShell 示例（按本地账号填写，不把凭证提交）：

```powershell
$env:NODE_ENV='development'
$env:DATABASE_URL='postgresql://gap_dev:<password>@127.0.0.1:5432/gap_dev'
$env:CURSOR_SIGNING_SECRET='<set-a-random-secret-of-at-least-32-bytes>'
$env:EXPORT_DOWNLOAD_SECRET='<set-another-random-secret-of-at-least-32-bytes>'
npm ci
npm run db:up
npm run lint
npm run typecheck
npm run test:isolated
npm run build
npm run dev
Invoke-RestMethod http://127.0.0.1:3000/v1/health
npm run db:down
```

迁移脚本在单事务和数据库 advisory lock 内执行，重复 `up` 或 `down` 幂等。回滚删除本卡创建的数据表，仅用于空库或隔离测试库。`schema_migrations` 留作后续迁移追踪。日志只输出 Nest 固定信息和健康检查的稳定错误对象；数据库错误详情不返回客户端。

全套测试使用 `npm run test:isolated`：需 `NODE_ENV=test`、指向本机 PostgreSQL 的主库/事件库 URL、可创建数据库的测试角色，以及 `.env.test.example` 列出的进程环境测试密钥。入口为每个 Jest 套件新建独立主库和事件库、升级迁移、运行该套件并删除临时数据库；CLOUD-03 起含 `life.integration.spec.ts`，全量套件数随卡增加（单卡自测见各卡记录）。`npm test -- test/<name>.spec.ts` 保留用于单套件调试；直接让全部套件共用一个库会污染全库计数，不能作为全套验收命令。隔离运行只接受 loopback PostgreSQL 和 `NODE_ENV=test`，不触及传入 URL 指向的基准库数据。

## 后续联动

## 微信每日提醒额度

迁移 `033_daily_reminder_plan_binding` 将每日订阅额度绑定到本人生活计划。前端接受一次微信授权后先登记订阅，再保存计划，随后使用 `PUT /me/reminders/subscriptions/{id}/plan` 绑定新计划；同一条未完成计划最多有一份有效每日额度或一份开始前额度。授权取消时不登记额度。`GET /me/reminders` 返回可用、待分配次数和最多 20 条已分配计划。

候选任务每次运行先将已完成、删除、过期或改为其他提醒方式的计划释放其尚未使用的每日额度，再按计划日期、创建时间、ID 为未绑定计划分配剩余额度。新登记额度保留 2 分钟，供创建流程优先绑定。每日 08:00–09:00（上海时间）为每条仍有效且未完成的计划生成一条消息候选；已设置具体时间的事项也按事项日期参与每日提醒，且未绑定开始前提醒。发送前再次核对本人、计划、绑定额度和日期。一个 worker tick 最多发送一条，调度须在发送窗口内持续运行；发送开关默认关闭，真实送达和微信额度仍须真机验收。

微信消息测试：生产环境默认开放 `POST /me/reminders/test-send`；设置 `REMINDER_TEST_SEND_ENABLED=false` 可关闭。开发和测试环境仍须显式设置 `REMINDER_TEST_SEND_ENABLED=true`。`GET /me/reminders` 的 `test_send_enabled` 与接口使用同一规则。已用对应小程序微信登录的账号点击「我的」中的测试按钮后，先由微信确认一次订阅，再向本人 openid 发送一条测试消息。该接口只使用本次未绑定的每日提醒额度，提交前将其标为结果未知，避免超时或重复点击造成重复发送；微信接受后记为已消耗，拒收记为无效，结果未知时不自动重试。实际发送仍需配置模板、AppID/Secret、通知页面和 `WECHAT_REMINDER_STATE`。

M1-03 验证两个受控身份的会话签发、过期和资料隔离；M1-05 验证卡片版本、操作去重、日期、事务；M1 批次由 QA 做接口及 UI 联调验收。

## 投递记录字段调整（2026-12-15）

`POST /v1/cards` 的 `title`、`role` 必填（去首尾空白后 1～120 字符）。`source` 表示投递平台，选填，最多 80 字符，省略、空白、空字符串或 null 均保存为空字符串。`PATCH /v1/cards/{id}` 可省略不修改的字段；传入 `role` 时不可为空，`source` 可清空。历史缺少岗位的记录保留原值，不自动填充；表单编辑保存时需补齐岗位。导出列名改为“投递平台”。

部署顺序：先在已配置 `DATABASE_URL` 的后端环境执行 `npm run db:up`（新增 `035_card_application_fields`，放宽平台非空约束），再部署后端，最后发布小程序。旧小程序未传岗位的新建请求将返回 422，须协调版本更新。迁移不改写历史数据；如需回退，已有空平台记录会使旧约束恢复失败，事务回滚；应先显式补齐这些记录，不能用虚构平台覆盖数据。不要在生产直接运行批量 `db:down`（该命令会回滚所有迁移）。

## 求职结果状态调整（2026-12-15）

新增 hired（已入职）、rejected（未通过）、withdrawn（主动放弃）、position_closed（岗位关闭），替换当前状态中的“结束”。四种结果均为终态，进入后在原事务中结束待处理动作，不能新增或改期待处理动作；改回推进状态不会复活旧动作。Offer保留为非终态，可继续跟进，并计入推进中。

历史 closed 不改写、不猜测原因，读取/导出显示“历史结束（原因未填写）”，不出现在新建/修改状态的选项中。API不再接受写入closed；旧客户端需同步升级。编辑历史记录但未改状态时前端省略status，仍可修改其他字段；补记进展时需明确选择新的阶段。进展种类closed保留为历史兼容字段，界面文案为“结果记录”，并不表示当前状态的结束选项仍存在。

部署顺序：数据库先执行 npm run db:up（包含035和新增036），再部署后端，最后发布新版小程序。036扩充cards.status及progress.stage检查约束，保留历史closed，不改变用户记录。回滚若已有新状态将事务失败，应先显式处理相关记录，不能静默归并；db:down会回滚全部历史，生产不要直接执行。

## 主题切换增量（THEME-03）

新增主题目录、本人偏好/切换/历史及独立 JSON 数据副本，迁移 037 建表、038 注册内置主题、039 将海风候车室设为默认主题。接口、数据字典、并发/重试、下架修复命令和迁移回滚限制见 [THEME-03交付说明](docs/THEME-03后端交付.md) 及 [增量OpenAPI](docs/openapi.theme-03.yaml)。主题维护默认关闭，不自动安排清理；180天保留未冻结。本轮未执行数据库迁移或接口验收。保留已有投递字段/状态改动。

2026-12-26 续验：经用户追加授权建立持久化本地测试实例 `gap_local_test`（PostgreSQL 16、`127.0.0.1:55432/gap_test`，卷 `gap_local_test_data`），本地 `.env.test` 已更新端口。001～037升级、037空主题表降级/升级及33项主题单测/数据库/真实会话HTTP测试通过，自有测试行已清理；待独立QA。重复验证：设置 `THEME_DB_TEST_ALLOWED=true` 后执行 `npm run theme:verify:local`，仅接受本地 `gap_test`，不创建数据库。重启现有实例可执行 `docker start gap_local_test`；不要用全项目 `db:down` 清理测试数据。该实例不包含独立事件库，不能据此宣称其他业务或灾备套件通过。


主题后端历史验收：2026-12-26独立AppModule验收12项及原33项合跑 **45/45通过**，修复非法数组/null字段与数组分页的校验问题；THEME-03后端接口已完成，THEME-05全端/UI/真机仍待验收。重复执行时先 `npm run build`，再设置 `THEME_DB_TEST_ALLOWED=true` 并运行 `npm run theme:verify:local`。详见同目录THEME-03交付说明的最新结论；未部署发布。

### 2026-12-28 主题目录和云同步联调

从 backend 目录使用 PowerShell、Node 24、已有本地 gap_test 和 Edge。前端和后端依赖须已安装。仅在本地测试库执行。038 注册月亮修理铺、晴天邮局、海风候车室，039 将 default/v1 更名为轻绿日常，sea/v1 为新账号默认。已有选择保持原 ID。038 回退受历史和偏好外键保护，不删除用户数据。

```powershell
npm run build
$env:THEME_DB_TEST_ALLOWED='true'
npm run theme:verify:local
Push-Location ../uniapp/wxapp
node --test tests/theme-controller.test.mjs
$env:VITE_API_BASE_URL='/v1'
$env:UNI_OUTPUT_DIR="$PWD\dist\theme-sync-local"
node node_modules/@dcloudio/vite-plugin-uni/bin/uni.js build -p h5
Pop-Location
node --env-file=.env.test scripts/verify-theme-h5-local.cjs
```

请在独立终端执行，避免本地构建环境变量带入发布。最后一步使用本地 Nest 应用、临时账号与两个独立 Edge 会话。成功时依次输出 Synced moon、sunny、sea、default，核对四条历史与恢复默认原因后退出 0。同步由进入主题页、回到前台或重新加载触发。
