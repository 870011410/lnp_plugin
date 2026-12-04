# BPM 会话校验测试用例

适用版本：`@lifewit/app-plugin-lbp-auth@1.0.9`。执行记录：2026-11-25。配置及升级顺序见 [README](../README.md)。

## 测试准备

- 自动化使用隔离数据库和可控的 Redis、LBP 网关响应；不会改动 One 或子应用的实际会话和数据。
- 联调使用测试环境：One 开启 `enforceBpmSession`，子应用保留 consumer 配置。准备一个 LBP 测试账号、一个实际启用的 One 本地密码账号、一个对所选业务接口有权限的 API Key，以及两个独立浏览器会话 A、B。
- 联调时先确认 Redis 测试键是 `auth:userId:<lbpUserId>`；通过网关测试桩或测试日志观察 `GET /lbp/v1/api/auth/userDetail` 的调用次数。登录自身会读取资料，计数以登录完成后为起点。记录状态码和业务处理器是否执行，不记录 token、Cookie 或 API Key。

## BPM 判定

以下用例都在 LBP 登录后执行，默认请求按 NocoBase 标准认证保护的 `GET /api/portalApps`，并假定账号有业务权限。失败时还要确认业务处理器未执行。

| 编号   | 准备和操作                                                          | 预期结果                                                                               | 自动化证据                                     |
| ------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------- |
| BPM-01 | Redis 返回 A 登录时绑定的 token；A 发请求                           | 放行，不调用 `userDetail`                                                              | 判定矩阵、NocoBase 中间件                      |
| BPM-02 | A、B 同账号分别登录，Redis 返回 B 的 token；A 发请求，再由 B 发请求 | A 返回 `401 / LBP_BPM_SESSION_INVALID` 并失效，B 可用；请求不触发回查，不删除 Redis 键 | 两个 LBP 会话与子应用兼容用例、NocoBase 中间件 |
| BPM-03 | Redis 键不存在，`userDetail` 返回 `200`；A 发请求                   | 使用 A 的原 token 回查一次，放行                                                       | 判定矩阵、NocoBase 中间件                      |
| BPM-04 | Redis 键不存在，`userDetail` 返回 `401`                             | 回查一次，返回 `401 / LBP_BPM_SESSION_INVALID`；只撤销 A                               | 判定矩阵                                       |
| BPM-05 | Redis 读失败，`userDetail` 返回 `200`；恢复 Redis 后用原会话重试    | 故障时仍回查，返回 `503 / LBP_BPM_VALIDATION_UNAVAILABLE`；恢复后原会话可用            | 判定矩阵、NocoBase 中间件                      |
| BPM-06 | Redis 读失败，`userDetail` 返回 `401`                               | 仍回查，返回 `401 / LBP_BPM_SESSION_INVALID`，只撤销 A                                 | 判定矩阵、双 LBP 会话用例                      |
| BPM-07 | 必须回查时，`userDetail` 返回 `5xx` 或其他不能确认结果的状态        | 返回 `503`，保留会话                                                                   | 判定矩阵                                       |
| BPM-08 | 分别模拟 Redis 读超时和网关请求超时                                 | Redis 超时后仍尝试回查；网关超时返回 `503`，保留会话                                   | 故障分支已自动化；真实超时待验收               |

## 主应用、子应用和浏览器

| 编号    | 操作                                                                               | 预期结果                                                                                                         | 自动化证据                                      |
| ------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| AUTH-01 | 分别以匿名、LBP Cookie、LBP Bearer 请求受保护接口                                  | 匿名 `401`；Cookie 和 Bearer 都经过校验，只有通过才执行处理器                                                    | NocoBase 中间件                                 |
| AUTH-02 | Redis 故障时，分别用有效和无效 API Key 调用允许 Key 的业务接口                     | 有效 Key 走原有认证与授权；无效 Key 被拒绝，不能跳过校验                                                         | 会话入口、NocoBase 中间件                       |
| AUTH-03 | One 本地密码登录后，访问业务接口并尝试进入子应用                                   | 业务接口不查 BPM；SSO 拒绝并提示使用 LBP 登录                                                                    | 本地密码会话用例                                |
| AUTH-04 | 用 LBP 密码和钉钉入口分别登录；检查同账号的两份会话及常规会话响应                  | 分别绑定登录返回的原 token；后一次登录不覆盖前一次的绑定，常规会话响应不带绑定内容                               | 双 LBP 会话用例                                 |
| AUTH-05 | Redis 故障时执行 LBP 登录和 One 退出                                               | 登录按 LBP 网关结果处理；退出成功并删除对应 One 会话                                                             | NocoBase 中间件                                 |
| AUTH-06 | 用已批准的本地账号完成 CLI 设备兑换；再用 LBP 账号分别验证正常兑换、失效和临时故障 | CLI 继承批准会话的来源和绑定；临时故障不签发新会话，恢复后按正常设备流程处理                                     | 本地 CLI 自动化通过；真实 LBP 设备流待验收      |
| AUTH-07 | 旧会话调用 `/api/auth/lbp-token`，并给 `/api/auth/lbp-profile` 传入另一份 token    | 接口只认当前会话。旧会话不能取回新会话的 token；资料接口不能使用传入的另一份 token 代替绑定                      | 判定与资料回归已有覆盖；严格接口组合待验收      |
| SSO-01  | 主应用签发授权码，子应用用正确 PKCE 兑换；重复兑换并使用错误 verifier              | 首次合法兑换成功，重复或错误兑换被拒；错误 verifier 不消耗合法授权码                                             | SSO 协议回归                                    |
| SSO-02  | 兑换前或子应用会话检查时让中央校验返回 `503`；恢复后重试原授权码或会话             | 故障时不放行；未兑换的授权码在有效期内仍可用，子会话恢复后可继续使用                                             | 新版和实际 1.0.8 consumer                       |
| SSO-03  | 中央会话失效后，子应用访问走标准认证的受保护接口                                   | 触发中央检查时收到 `active: false`，对应子会话失效并返回 `401`。独立凭据、公开接口和绕过标准认证的路径不在此范围 | 新版和实际 1.0.8 consumer；真实子应用路由待验收 |
| SSO-04  | 子应用沿用原配置升级；用原账号再次 SSO                                             | 保持原回调、`serviceId` 和用户 ID；业务角色与权限由实际子应用再验一次                                            | 兼容测试验证用户 ID；真实角色授权待验收         |
| WEB-01  | 并发返回明确失效码；再分别模拟普通 `401`、`503` 和旧请求迟到                       | 明确失效只清理一次并跳登录；普通 `401`、`503` 不退出；旧响应不影响已切换的新会话                                 | Provider 模拟浏览器回归                         |
| DB-01   | 有旧记录的 SQLite 应用迁移，再回滚迁移                                             | 新增可空绑定列，保留旧会话；回滚只删除新列，旧记录仍在                                                           | 真实 SQLite 迁移测试                            |

## 运行命令

在插件根目录执行。将下方两个路径替换为本机已安装的 One 目录和 NocoBase SQLite 驱动入口。未设置这两个路径时，对应宿主或迁移用例会显示跳过。

```bash
pnpm typecheck
pnpm build

LBP_ONE_ROOT=/path/to/lnp_one \
LBP_SQLITE_DRIVER=/path/to/db-sqlite/dist/src/index.js \
node --experimental-vm-modules --test tests/*.test.mjs

LBP_LEGACY_SSO_MODULE=/path/to/1.0.8/dist/server/sso.js \
node --test --test-name-pattern='existing consumer' tests/bpm-session.test.mjs
```

Redis 判定和登录、CLI、SSO 用例见源码仓库 `tests/bpm-session.test.mjs`；One 认证中间件见 `tests/one-auth-integration.test.mjs`；浏览器和迁移分别见 `tests/lbp-auth-provider.test.mjs` 与 `tests/bpm-migration.test.mjs`。

## 本次执行记录

| 检查                    | 结果                    | 验证范围                                                                                                      |
| ----------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| TypeScript 与构建       | 通过                    | 使用仓库脚本对应的 `tsc --noEmit`、`tsc`、`tsc-alias` 和迁移复制命令                                          |
| 插件全量测试            | 52 通过，0 失败，0 跳过 | Node 24.21.0；包含实际 SQLite 的升级与回滚                                                                    |
| One 认证集成            | 通过，计入上述 52 项    | 使用 One 已安装的 NocoBase `auth.required()` 和 API Keys 插件、SQLite、同路径 Hono 测试处理器；未启动完整 One |
| 已安装的 1.0.8 consumer | 另跑 1 项，通过         | 对接新版 issuer，验证 `503` 后恢复、中央失效及用户 ID 保留                                                    |

真实环境仍待跑：实际 Redis、LBP 网关和部分超时场景、真实浏览器跳转、One 完整业务权限链以及已部署子应用的受保护路由。以上自动化结果没有变更实际应用配置或数据库。
