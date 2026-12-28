# THEME-03 后端实现与接入

状态：用户本轮明确授权主题后端实施，覆盖原规则的卡序前置限制；仅领取 THEME-03，不代签 THEME-01/05、原里程碑或正式发布。最新状态：THEME-03已完成主题后端接口验收（2026-12-26，用户授权的Codex自动化独立用例验收）；45/45通过。THEME-05全端验收、产品收口及正式发布不在此结论内。允许范围是主题目录、偏好、历史、幂等、下架修复、生命周期及相关测试文档；未改动已有投递字段/结果状态工作。

依据：`docx/主题切换需求与开发设计.md`、既有 `openapi.m0-02.yaml`/`openapi.cloud-02.yaml` 及对应数据字典。增量契约见 [OpenAPI](openapi.theme-03.yaml)，版本 `0.1.0-theme.1`，待前端/产品/测试共同确认；没有改写既有冻结文件。

## 接口与兼容决定

所有路径前缀 `/v1`。除目录外均须 `Authorization: Bearer <服务端会话>`，身份只来自 AuthService。成功体直接返回 JSON，错误为 `{code,message}`，版本冲突另带 `current_preference`。无需新增 API 版本头，路径版本仍为 v1；写入必须带 `Operation-Id: <UUID>`、`If-Match: "0"`（包括双引号，后续为当前 revision）。没有 ETag 响应头，前端从 JSON revision 构造 If-Match。敏感响应设 `Cache-Control: private, no-store`。

- `GET /themes?platform=mp-weixin&capabilities=...`：`{default:{theme_id:"default",theme_version:1},items:[...]}`，仅 active，排序 `sort_order,theme_id,version`。不带 platform 获取全部 active 元数据；指定 platform 时同时按声明能力筛选。客户端仍须与静态内置注册表取交集。
- `GET /me/theme`：云端偏好，不检查设备资源，不触发修复。无行返回默认、revision=0、updated_at=null；selectable 只表示目录 active，needs_repair 表示下架。
- `PUT /me/theme`：请求及响应例见下文。reason 默认 user_apply；显式恢复只允许 default/v1 + user_restore_default；system、theme_retired 不接受客户端写入。
- `GET /me/theme/events?limit=20&cursor=...`：limit 1～50，`{items,next_cursor}`。签名游标绑定账号及首屏 revision 上界，按精确微秒时间与 UUID 倒序锚点翻页。允许改变页大小，不能跨账号复用。新增历史不进入已开始的分页；同时间戳按 ID 排序。
- `GET /me/theme/data-copy`：`{preference,events}`，包含本人所有仍保留历史；独立 JSON，保持业务 Excel 契约。当前无主题历史清理策略，未来大数据量需另增流式副本或异步导出，不无声截断。

正式目录仅 default/v1。迁移不注册其他视觉主题；测试的 test_* 目录项仅由显式授权的数据库测试创建并清除。兼容性采用 platforms + required_capabilities，不引入未冻结的语义版本范围比较：布局/资源发布新 theme_version，能力标识由新客户端声明。client_version 仅作限长诊断字段，不能证明客户端能力或授权身份。无上传、CSS/JS、远程布局或任意资源执行接口。

示例：

```http
PUT /v1/me/theme
Authorization: Bearer <session>
Operation-Id: 11111111-1111-4111-8111-111111111111
If-Match: "0"
Content-Type: application/json

{"theme_id":"default","theme_version":1,"client_platform":"mp-weixin","client_version":"1.0.2","capabilities":[],"reason":"user_apply"}
```

无变化成功响应（示例 user UUID 与服务端时间仅为虚构）：

```json
{"preference":{"theme_id":"default","theme_version":1,"name":"默认主题","revision":0,"updated_at":null,"selectable":true,"needs_repair":false},"changed":false,"event_id":null,"operation":{"id":"11111111-1111-4111-8111-111111111111","status":"completed","resource_type":"theme_preference","resource_id":"22222222-2222-4222-8222-222222222222","business_effective_at":"2026-12-26T01:00:00.000000Z","message":"Theme unchanged"}}
```

实际切换返回 changed=true、事件 UUID、递增 revision、服务端 updated_at。事件包含 from/to ID、版本、名称快照、preference_revision、operation_id、reason、client_platform、client_version、created_at；不返回 user_id。历史为空为 `{"items":[],"next_cursor":null}`。

错误及重试：401 UNAUTHENTICATED 重新登录；422 VALIDATION_FAILED（包括缺失并发头、未知字段、游标篡改或账号不符）修正请求；409 THEME_REVISION_CONFLICT 刷新当前值并请用户重新选择；409 THEME_NOT_AVAILABLE 刷新目录；409 OPERATION_ID_CONFLICT 禁止换内容复用 ID；503 CURSOR_UNAVAILABLE 由运维修复 CURSOR_SIGNING_SECRET。全局 RecoveryGate 保持已有 503 RECOVERY_NOT_VERIFIED 语义。

网络超时/5xx：保存原 ID、原请求内容、原 If-Match，使用相同请求重放；沿用 operations 至少 45×24 小时的设计重试窗口，过期后停止自动重放、先读取当前值并由用户决定。请求摘要包含规范化后六字段（能力排序去重、默认 reason）及单独保存的 condition_version；相同 ID 换目标、reason、平台、版本或条件 revision 返回冲突。返回的 operation 是原操作事实，确认后必须再 GET /me/theme，不能把历史操作结果覆盖成当前偏好。本设备不认识主题或资源出错仅默认显示，不自动 PUT；GET 不会创建虚假切换历史。

## 数据字典与事务

迁移为 `037_themes`，已接入 `scripts/migrate.cjs` 实际固定升级/倒序回滚清单。

- theme_releases：主键 `(theme_id varchar(64),version int>0)`；ID 正则 `[a-z0-9_-]{1,64}`，name 1～80、description ≤500、active/retired、platforms、required_capabilities、sort_order、created_at/retired_at。default/v1 永久 active、支持三平台且不要求额外能力，禁止删除及主键变更。引用版本不物理删除，名称可变但历史保留快照。
- user_theme_preferences：user_id 主键/用户外键，一人一行；复合外键指向主题版本；revision 非负 int，updated_at 服务端时间。实际首次变化 revision=1；默认无变化不插入偏好。
- user_theme_switch_events：UUID 主键、用户外键；实际前后 ID/版本及名称快照；preference_revision>0；operation_id；受控原因/平台、client_version≤64、created_at。`(user_id,revision)` 与 `(user_id,operation_id)` 唯一；前后版本均有外键，无级联删事件。分页索引 `(user_id,created_at DESC,id DESC)`；修复扫描有目录引用索引。
- operations：沿用原表，method PUT 或 SYSTEM、path `/me/theme`、request_hash、condition_version、completed 与完整结果；不创建新的幂等机制。

应用锁序为本人 operation → 本人 users 行（FOR NO KEY UPDATE） → 目录 advisory 共享锁 7100137；用户行锁覆盖偏好尚不存在的首次竞争，也与账号注销协调。完成的幂等结果先重放，再检查 live revision/status。无变化仍保存操作，不提 revision、不写事件。变化时偏好/事件/操作结果同一 Database.transaction；任一步抛错全部回滚。历史 GET/副本只锁本人用户，读取快照与应用串行，不写业务数据。

下架事务只持目录排他锁并提交状态，不在该锁下逐用户修复。应用在共享锁下检查 active，因此下架提交后不再接受新选择。修复按候选 user_id 顺序逐个用户事务，锁用户、目录共享锁后复核候选 ID/版本/revision 及 retired；已变化直接跳过。系统事件独立 UUID，原因 theme_retired、platform system，结果与偏好同事务；重入及并行运行不会重复写真实变化。目录状态变更必须通过此服务入口；直接 SQL 绕过锁协议不受支持，数据库管理员需遵守此运维约束。无公开管理接口。

## 迁移与运行

本轮未读取 .env 凭证、连接数据库、创建数据库或执行迁移。操作前由环境维护者确认目标连接、备份、迁移范围及写入授权。`npm run db:up` 会执行全部待迁移（包括他人 035/036），不能将其误用作“只执行037”。迁移脚本整体事务运行，失败整体回滚。

回滚优先旧客户端/旧服务端，保留主题表与操作。037 down 在存在偏好、历史、主题操作时主动失败，避免静默丢失；只有空数据演练才能直接降级。新增表已使用后，须先取得明确数据处置授权并导出/归档及验证恢复，再另行安排物理移除；不要运行会回滚全部迁移的 db:down 到生产。旧默认客户端保持兼容，不猜测云端新主题。

批准目标后运维命令（本轮未运行）：

```powershell
npm run build
$env:THEME_MAINTENANCE_ENABLED='true'
npm run theme:maintenance -- retire <theme_id> <version>
npm run theme:maintenance -- repair
```

不自动加载 .env，需已配置 DATABASE_URL；默认开关关闭，RECOVERY_MODE=true 时拒绝运行。repair 每次最多100个候选，重复执行直至返回0；失败事务回滚、再次运行收敛。未新增常驻调度。发布先兼容后端，再客户端；恢复审计未放行时保持全局 RecoveryGate 关闭。

## 注销、保留和清理

AuthService.cancelAccount 在 users 行锁下写 deleted_at、失效会话；所有主题私有接口先鉴权，事务内再次检查 deleted_at，注销后立即退出正常读写、副本及修复路径。若主题事务先获得锁则提交后注销；若注销先获得锁则主题写拒绝。没有新增绕过注销会话的重放接口。

本项目当前没有账号级主题物理清理/正式保留策略，本期不擅自接入卡片30天清理，也不启用180天历史删除。偏好、事件及含主题结果的 operations 随现有账号数据保留/备份制度治理；生产期限由产品/隐私/运维责任人在 THEME-01/M4-02 收口。未来账号物理清理须在同一已授权清理事务依次处理主题事件、偏好、本人 operations，再处理 users；先完成副本清单、冻结/恢复重放与备份到期核验，禁止因外键阻挡就级联删历史。恢复备份必须保留注销状态且先经过已有恢复放行门禁，不能仅恢复会话/偏好即对外开放。

## 验证记录

实际命令与最终结果在本节后续更新。数据库集成测试提供11个场景，必须显式 `THEME_DB_TEST_ALLOWED=true` 且 DATABASE_URL 指向获准已有测试库（037已升级），再运行 `npm test -- --runTestsByPath test/themes.integration.spec.ts`。还须配置 CURSOR_SIGNING_SECRET。测试创建自有随机用户/测试目录项，修复扫描限定测试用户；finally 清理自有行，不创建隔离库、不修改其他账号。不得用 test:isolated 替代当前“不新建数据库”授权边界。

场景：默认零事件/无变化、首次与同revision竞争、重复操作/异内容/跨方法、后续改动与下架后重放、双账号与绑定游标、事件失败事务回滚、微秒同时间戳稳定分页及新增隔离、下架竞争/修复重入/并发用户选择、注销不可访问及个人副本、带数据down拒绝。测试代码存在不等于运行通过；真实会话 HTTP 联调、迁移空库升降级/重复升级与数据库故障行为仍需在授权环境复验。

THEME-03 尚未独立测试验收；THEME-04 前端需接入四接口及可选副本入口，并覆盖超时确认、账号切换、旧客户端本设备降级。THEME-05 测试主责独立验收。原卡31/32、里程碑4/5已验收，M4未通过，保持原台账结论；新增主题卡不计原32卡。数据库验证解阻责任人为环境维护者（确认可达现有目标及写入/迁移范围），保留期限收口责任人为产品/隐私/运维。

### 本轮实际检查

- `npm run typecheck`：退出0；`npm run build`：退出0。
- 主题相关 `npx eslint src/themes.ts src/theme-maintenance.ts src/module.ts test/themes.spec.ts test/themes.integration.spec.ts --max-warnings 0`：退出0。
- `npm run lint`：退出1；既有 cloud-05.integration.spec.ts:87、cloud-10.integration.spec.ts:109、exports.integration.spec.ts:36 共3处未使用变量，本轮未改这些文件。
- 主题与既有投递字段/结果单测合跑：3套件通过、39项通过；数据库套件当时8项跳过。最终主题定向复跑19项通过、10项数据库测试跳过；跳过不等于通过。
- `node --check scripts/migrate.cjs`、`git diff --check`、Python `openapi_spec_validator.validate` 校验增量 OpenAPI 3.1：退出0。
- 未运行迁移、数据库接口验收、真实会话HTTP联调、独立QA、前端/真机或生产检查；没有连接生产/测试库、创建隔离数据库、提交Git、部署或发布。

实际文件清单：`src/themes.ts`、`src/theme-maintenance.ts`、`src/module.ts`；`migrations/037_themes.up.sql`、`migrations/037_themes.down.sql`；`scripts/migrate.cjs`、`package.json`；`test/themes.spec.ts`、`test/themes.integration.spec.ts`；`docs/openapi.theme-03.yaml`、本文、`README.md`，以及 `docx/开发任务执行台账.md` 增量记录。其余工作区改动是本轮开始前已有成果。

既有 `GET /operations/{id}` 的嵌套 operation 通用读取分支可读取本主题结果，无需修改该实现；增量 operation.resource_type 为 theme_preference，result 包含 preference/changed/event_id。该查询同样返回操作事实，查询确认后仍需读取最新偏好。

### 本次续做：外键锁升级修复

重新读取规则、需求、台账与冻结契约后，确认开始时主题文件及035/036等其他业务改动已存在，保留全部已有成果。本次修改 src/themes.ts、test/themes.spec.ts、test/themes.integration.spec.ts 及本记录/台账。

发现 operations.user_id 外键插入持有 users 的 KEY SHARE 锁；两个不同操作同时插入后再 FOR UPDATE 会发生锁升级死锁。主题用户锁统一改为 FOR NO KEY UPDATE，与外键 KEY SHARE 兼容，同时同一用户的主题事务仍互斥，并与注销的 FOR UPDATE 互斥；锁序及先幂等后当前状态校验保持一致。新增数据库回归用例用屏障确保两个 operation 插入完成后才获取用户锁，预期一成功、一 THEME_REVISION_CONFLICT，不能接受数据库死锁错误。单测补锁模式断言。该并发结论仍需真实 PostgreSQL 回归验证，不能用静态分析代替实测。

本次实际检查：npm run typecheck、npm run build、主题相关 ESLint、node --check scripts/migrate.cjs、git diff --check 及 OpenAPI 3.1 validate 通过。定向 Jest 合跑3套件/39项通过、1套件/11项数据库测试跳过（含新增锁升级竞争用例）。npm run lint 退出1，仍为 cloud-05:87、cloud-10:109、exports:36 三处既有未使用变量。未连接数据库、读取连接凭证、执行迁移、启动维护任务、提交或部署。数据库及会话HTTP验收未验证；THEME-03继续开发中，等待环境维护者明确现有目标及迁移/测试写入授权，之后后端执行、THEME-05独立验收。原32卡31/32、里程碑4/5已验收及M4未通过保持台账原记录；主题卡不计入原计数。

### 2026-12-26 数据库与 HTTP 实测（本次最新状态）

THEME-03 后端自测完成，状态转为**待测试**；不代签 THEME-05 独立验收、THEME-01 产品收口或 M4 发布。此前“数据库未验证”段落保留为历史记录，本节为最新结果。

授权与环境：用户先授权现有本地测试库迁移及自有数据写入，随后明确追加“如果你没有找到就在docker中新建一个吧”。检查发现原 `.env.test` 的5432已被其他项目占用且认证失败（28P01），该实例没有gap开头的数据库；未找到本项目原测试容器，55442/55443不监听。按追加授权建立唯一持久化本项目测试实例 `gap_local_test`，使用卷 `gap_local_test_data`、回环端口 `127.0.0.1:55432`、库 `gap_test`，最终 PostgreSQL **16.16 Debian**。未连接生产库、未写其他项目业务数据、未创建独立事件库。`.env.test` 仅更新 DATABASE_URL 端口，保留凭证及其他配置；该文件受git忽略，不输出秘密。Compose见 `docker-compose.local-test.yml`，现有实例可用 `docker start gap_local_test` 重启；不要使用带 `-v` 的删除命令移除测试数据卷。

验证对象：基线Git HEAD `56bc51838146f9b0f08c70078e12c33023cd409d` 加未提交工作区；未改动其他人的投递字段/结果状态成果。主题实现SHA256 `FFEEC5FC28A9704B1CEF16F2D857E26D95E4A45D026893FD27A3425016807D37`，037升级SQL SHA256 `D67912550F0718D251CB353362237E3AC202EC7FBF90BD28D9940AF0C58F89DC`。真实会话 HTTP 测试启动最小Nest模块，注册实际 ThemeController、AuthController、AuthService、RecoveryGate及其依赖，使用本人随机测试用户及HMAC会话；未替换鉴权逻辑，不启动无关导出清理或外部微信/OSS调用。

实际运行：

```powershell
# 本次新建的空库按项目实际固定清单初始化，001～037成功提交。
node --env-file=.env.test scripts/migrate.cjs up
# 已有目标只执行主题037及主题测试；不补跑其他待迁移，也不创建库。
$env:THEME_DB_TEST_ALLOWED='true'
npm run theme:verify:local
```

`theme:verify:local` 从 `.env.test` 加载配置，只接受回环地址上的 `gap_test`，检查已有001/002基线及会话/游标签名配置。首次仅应用037；已登记037且只有默认目录、无偏好/历史/主题操作时，在保存点内验证down/up再回退保存点，保留原表及默认目录数据。已有主题数据时跳过空表回滚演练，不破坏历史。正常升级/回滚固定清单仍由 `scripts/migrate.cjs` 管理；不要在已有库为本任务批量执行全项目down。

最终 `npm run theme:verify:local` **退出0，2套件33/33通过，零跳过**：19项契约单测，14项真实PostgreSQL/HTTP用例。覆盖默认零历史与无变化、非法/不适配主题、首次竞争及同revision冲突、两个操作都已插入后再竞争用户锁的确定性回归、同ID并发重放/异内容/条件冲突、后续选择和下架后重放、事件故障事务回滚、绑定本人游标/微秒同时间戳/新记录追加稳定分页、下架与应用竞争、修复并发重入和过期候选跳过、个人副本、注销门禁及带历史down拒绝。

HTTP覆盖：公开目录筛选、无会话401、缺失条件头及伪造user_id返回422、过期会话401、本人读取及no-store、同操作双请求200且结果一致、同revision并发200/409、跨账号历史为空及游标拒绝、下架后原操作重放和新操作拒绝、修复后默认偏好、独立JSON副本。实际 `DELETE /v1/me/account` 返回200/cancelled，随后偏好/历史/副本及旧操作重放均401；另一账号仍200，注销用户的偏好与事件物理保留，符合未启用清理的策略。测试最后恢复/清理仅自有账号，未改变正式保留承诺。

测试数据核对：前后 users/cards/sessions/operations 均为0；releases均为1（default/v1）、preferences/events均为0。所有随机测试目录、用户、会话和操作均清理；库与037迁移保留供后续前端/QA使用。

首轮异常与复测：新加HTTP测试初次编译发现Response.json返回unknown，已补类型声明；修复后通过编译。第一次数据库执行被启动阶段残留Compose进程完成镜像拉取后重建同名容器打断，报57P01，不能算通过。已确认残留进程结束、统一最终镜像配置、清理该次自有残留行，并修复验证入口持有空闲连接时未处理error事件的问题（迁移后归还连接，pool记录脱敏错误）。最终完整复跑33项通过，容器running/healthy、RestartCount=0。此前默认主题锁模式修复已获真实并发回归验证，无新增主题业务实现缺陷。

后续 UI：THEME-04 前端按现有增量OpenAPI联调五个接口，确认操作后读取最新偏好，覆盖超时/切号/本设备降级；THEME-05测试主责独立验收。后端数据库验证阻塞已解除；保留期限及生产清理仍由产品/隐私/运维在THEME-01/M4-02收口。原卡31/32、已验收里程碑4/5、M4未通过不变，主题卡不计原32卡；未自动领取下一卡、提交Git、部署或发布。

本次最终静态检查：`npm run typecheck`、主题相关ESLint、`npm run build`、`node --check scripts/verify-themes-local.cjs`、`git diff --check`均退出0。完整套件通过后再次执行实际迁移入口 `node --env-file=.env.test scripts/migrate.cjs up` 退出0，001～037均已登记、没有重复应用SQL；验证重复升级入口正常。新增/修改文件为 `test/themes.integration.spec.ts`（真实会话HTTP及注销用例）、`scripts/verify-themes-local.cjs`、`docker-compose.local-test.yml`、`package.json`验证脚本、README、本文和任务台账；本地被忽略的`.env.test`仅改端口。主题业务源码、037 SQL和增量OpenAPI未因本次验证改写。

最终全仓 `npm run lint` 再次退出1，仍仅 cloud-05.integration.spec.ts:87、cloud-10.integration.spec.ts:109、exports.integration.spec.ts:36 三处既有未使用变量，未改动这些无关测试。主题相关ESLint通过。最终增量OpenAPI 3.1校验通过；本轮不代表全项目回归或独立QA验收。

### 2026-12-26 独立接口验收续做

用户明确委派继续主题后端独立测试、修复与验收。本轮仅处理THEME-03后端接口分项，不领取THEME-04或签收THEME-05整体。执行者为本次Codex自动化测试；新增用例和判据从需求第5～8节、增量OpenAPI及原身份/操作契约独立推导，未伪造其他测试人员、产品或运维签字。

验收范围：真实AppModule注册、鉴权、五个主题接口、既有operations查询、真实注销竞争、维护CLI、事务异常及分页边界。使用现有gap_local_test/127.0.0.1:55432/gap_test（37条迁移、测试前用户0/正式目录1/历史0），不创建库、不部署发布。新增 `test/themes.acceptance.spec.ts`；仅抑制与本任务无关的ExportService定时清理启动，保留真实控制器、服务、会话与RecoveryGate。测试用户及目录均随机qa_*，在finally/afterAll仅清理自有数据。维护CLI执行前检查没有其他账号的下架偏好，防止修复无关账号。

独立测试发现并实际复现5个校验缺陷，THEME-03验收失败后回到开发中：reason数组返回500；reason=null返回200；capabilities=null返回200；client_platform数组返回409；limit[]=20返回200。按已有OpenAPI，这些请求均应422/VALIDATION_FAILED。修复src/themes.ts：枚举先检查字符串类型；只有字段省略时应用默认值，显式null拒绝；分页大小先检查单个字符串，禁止数组隐式转换。同步补充OpenAPI说明，不改变有效请求、错误码或迁移。首轮负向执行为5失败/7未选中，失败码见上述；不能将未选中计为通过。

验收套件还补充：目录版本排序/平台能力交集及无可执行资源；同theme_id版本变化；名称快照与改名；已有operations查询返回历史结果且跨账号404；同操作UUID大小写与规范化请求重放；不同账号可复用同UUID；显式恢复默认且无变化不提revision；操作结果保存步骤注入真实PostgreSQL除零错误后的整体回滚和同ID重试；51条同微秒历史50+1及默认20分页、分页中新增隔离；恢复验证存储不可用时所有主题路由503且无写入；编译产物CLI下架/修复与重入；真实注销和应用在两个operation插入完成后竞争用户锁。

测试入口 `scripts/verify-themes-local.cjs` 已纳入独立验收套件，需先 `npm run build` 以保证维护CLI编译产物新鲜，再设置THEME_DB_TEST_ALLOWED=true并执行npm run theme:verify:local。此前一次测试初始化超时，未运行到业务断言；另有新增测试UUID类型推断编译错误，已修复。已清理初始化中断产生的两个自有用户；后续实际负向复现正常执行，不把环境/编译失败当作接口缺陷或通过。

#### 独立验收最终结论（2026-12-26 07:37 UTC）

**主题后端接口验收通过。THEME-03在修复后由开发中→待测试→已完成（仅后端接口范围）。** 本结论由用户本轮明确授权的Codex自动化验收执行产生，用例/判据独立于原自测套件；执行仍在同一Codex会话，不声称第三方人员审查或人工签字。THEME-05的前端端到端、主题视觉隔离、开发者工具及真机部分未签收。

实际最终命令：先 `npm run build` 退出0；然后设置 `THEME_DB_TEST_ALLOWED=true` 执行 `npm run theme:verify:local`，**退出0、3/3套件、45/45项、零跳过，耗时89.242秒**。其中新增独立AppModule验收12项全部通过，原数据库/HTTP14项和契约单测19项全部通过。五个错误形状均复测为422且无操作/偏好/历史写入；注入的操作结果持久化错误返回预期500并整体回滚，同操作ID随后可正常重试。注销/应用的确定性竞争没有500、死锁或多余事实；既有33项回归无新增失败。真实微信登录和前端UI不在通过范围。

迁移检查本轮由验证入口再次执行037空主题表down/up并回退保存点，通过；原数据库套件的有历史down拒绝及数据保留也通过。此次没有新增/修改SQL迁移，保留001～037登记与业务表。修复后的源码SHA256：`src/themes.ts`=`AFAC12AB64152B758685A371AB3327D28E9A24B9B63F86DB514D997D76925CE3`；独立套件=`42932EB631DAE3B4D4F278F44A2EA0F2BA3C3119BFCB66B29D0AB208A21A61BC`；037升级SQL仍为`D67912550F0718D251CB353362237E3AC202EC7FBF90BD28D9940AF0C58F89DC`。

数据核对的最终真实输出：before/after的users、cards、sessions、operations均为0；themesBefore/themesAfter的releases均为1，preferences和events均为0，验证入口输出“Fixture cleanup counts match baseline”。无测试目录或会话遗留；仅保留default/v1。现有持久化测试库继续保留，未新建数据库或重建容器。

其他检查：`npm run typecheck`、主题源码/新验收用例ESLint、`npm run build`、增量OpenAPI3.1 validate、验证脚本语法和`git diff --check`均退出0。`npm run lint`退出1，仍是cloud-05.integration.spec.ts:87、cloud-10.integration.spec.ts:109、exports.integration.spec.ts:36三处已有未使用变量；它们未改动、不影响主题定向验收，不宣称全仓lint通过。

实际增量文件：src/themes.ts（严格字段类型/省略与null区分/页大小形状）；test/themes.acceptance.spec.ts（新增独立用例）；scripts/verify-themes-local.cjs（纳入该套件）；docs/openapi.theme-03.yaml（澄清既有校验规则）；README、本交付记录及项目任务台账。已检查工作区状态，保留此前所有其他业务改动，未自动提交Git。

当前后端接口验收阻塞：**无**。后续前端须在THEME-04完成确认操作后刷新偏好、超时保留原ID、切号慢响应隔离、旧客户端本设备降级不回写、资源失败恢复默认，以及UI/视觉/真机联调。THEME-05测试主责负责全端验收；THEME-01/M4-02产品/隐私/运维负责保留期限、对外文本及生产门禁，180天清理仍未启用。主题扩展不占原32卡；原M4仍为3/4已验收、里程碑未通过，总体31/32、已验收里程碑4/5，未据本次重核或改写原历史证据。下一步应由THEME-04前端主责承接（先核对THEME-02前置）及THEME-05测试主责完成全端验收，未自动领取新卡。未部署、未发布。
