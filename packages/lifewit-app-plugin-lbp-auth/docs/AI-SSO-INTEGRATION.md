# NocoBase 子应用 SSO 接入提示词

把下面代码块中的 `<...>` 占位符替换成真实值后，整段直接交给可以访问子应用仓库的 AI。插件通过 npm 包安装，提示词中提供 Nexus npm registry 和安装命令；提示词也包含配置、代码修改、迁移和验证步骤，不要求 AI 再访问本插件仓库。插件版本不是固定值：AI 必须先查询 registry，选择最新可用且与当前 NocoBase 兼容的版本，再固定精确版本；如果 registry 无法访问，保留项目已有版本并明确报告，不要猜版本或使用浮动范围。

```text
请在当前 NocoBase 3 子应用中接入 @lifewit/app-plugin-lbp-auth，只允许通过主应用 SSO 登录，并删除子应用原有登录方式。

先阅读 AGENTS.md、README、现有认证、路由、插件、配置和测试代码，先简要说明实际项目结构、准备修改的文件和关键假设，再直接实施。不要猜文件路径或框架 API。

应用信息：
- 插件：@lifewit/app-plugin-lbp-auth
- 文档：https://hub.eastwestec.cn/nocobase/app-plugin-lbp-auth
- registry：https://nexus.lifewit.cn/repository/lnp-plugin/
- authorityUrl：<主应用完整地址，包含 base path，例如 http://127.0.0.1:13000/main>
- appUrl：<子应用完整地址，包含 base path，例如 http://127.0.0.1:13001/main>
- 子应用 base path：/main
- callback URI：<appUrl>/auth/sso，由插件自动生成
- 中央会话：使用插件内置检查；主应用退出后，子应用后续标准会话读取和受保护请求应拒绝访问。

1. 安装插件

- 如果项目根目录 `.npmrc` 没有该 scope，追加：
  `@lifewit:registry=https://nexus.lifewit.cn/repository/lnp-plugin/`
- 使用当前机器已有的 npm/Nexus 登录凭据；不要打印、复制或提交 registry 凭据。若 registry 返回未授权，明确报告需要先完成 npm 登录。
- 运行 `npm view @lifewit/app-plugin-lbp-auth version --registry=https://nexus.lifewit.cn/repository/lnp-plugin/` 查询当前最新版本。
- 检查该版本是否提供本文使用的 `appUrl`、`SsoCallbackPage` 和 `sync-users` 接口，然后执行 `pnpm add --save-exact @lifewit/app-plugin-lbp-auth@<resolved-version>`，保留正确的 `pnpm-lock.yaml`。
- 不要使用 `latest`、`^`、`~`，不要无关升级，也不要发布插件。
- 如果 registry 查询失败或实际安装包仍是旧实现，明确报告，不要假装已完成新接口接入。

2. 注册服务端插件和 SSO consumer

- 在子应用现有服务端插件列表注册 `lbpAuthServerPlugin`。
- 按项目现有流程执行 `pnpm nocobase db apply`，确认迁移结果，不新增重复迁移。
- 在现有 Better Auth plugins 中加入：
  `ssoAuth({ role: 'consumer', authorityUrl, appUrl })`
- 已装旧版的子应用先确认已用的回调协议。1.0.8 可保留现有地址和回调直接升级到 1.0.9；原来配置过 `serviceId` 的，升级时必须继续使用原值。更早的登记式 SSO 按 README 的升级章节处理，不自动合并用户。
- 子应用不打开 `enforceBpmSession`，不配置 Redis；严格模式由主应用统一开启。应用 1.0.9 新增迁移、重启后，用原账号验证用户 ID 和角色仍相同。
- 插件自动声明 `lbpUserId`、`lbpBpmToken`、`ssoSessionHandle`，不要重复添加 `user.additionalFields`。
- `authorityUrl` 和 `appUrl` 必须是实际浏览器访问的 HTTP(S) 地址，包含正确 base path，不带账号密码、query 或 hash。

3. 挂载 SSO callback

- 在匿名可访问的 `/auth/sso` 路由挂载：
  `export { SsoCallbackPage as default } from '@lifewit/app-plugin-lbp-auth/client';`
- 按项目路由结构配置 `auth: 'optional'`、`authz: 'skip'`，确保匿名和已登录用户均可进入，且不受父级登录或业务授权限制。
- 复用插件的 state、PKCE、code 兑换、地址栏清理和错误处理，不手写回调协议。
- 使用 `next` 或 `redirect` 保留原站内目标；拒绝外部 URL、其他 base path 和登录/回调页循环。
- code 有效期 60 秒且只能兑换一次。

4. 删除旧登录

- 删除旧账号密码登录页面、入口、专属路由、配置和服务端登录方式，确认其他路由和接口不能继续绕过 SSO 登录。
- 将原 `/login` 改为进入 SSO，未登录访问受保护页面时进入 SSO，并保留原站内目标路径。
- 只删除旧登录专属代码；保留 Better Auth、本地 session 创建/查询/刷新、get-session、SSO callback、退出和业务共用认证基础设施。
- 不改变业务页面权限、业务接口授权规则或业务数据模型。

5. SSO 退出和中央会话

- 退出使用 `useSsoLogout().submit()`；成功后清理应用本地状态并进入 SSO 登录入口，返回 false 或抛错时显示可诊断错误，不假装成功。
- 使用插件内置中央会话检查，不新增重复 middleware、API key 或轮询。
- 业务请求沿用 NocoBase 标准认证服务，例如 `auth.required()` / `auth.optional()`；检查自定义认证路径是否绕过会话检查。
- 中央会话失效时，插件删除对应本地 session 并返回 `401 / SSO_SESSION_INACTIVE`。前端收到该明确错误后清理 token 和认证缓存并重新进入 SSO，不要再次调用中央退出接口。
- 主应用不可用时返回 `503 / SSO_AUTHORITY_UNAVAILABLE`，保留本地 session 并提示服务异常；不要把普通业务 401 一律当成中央会话失效。
- 若主应用启用了 BPM 校验，再验证 Redis 或 LBP 暂时不可用时子应用保留会话，恢复后可继续使用；确认中央会话失效才重新登录。

6. 主应用批量同步用户

子应用插件提供统一接口，主应用管理端负责调用。主应用 issuer 不需要为子应用登记 clients、redirectUris 或 SSO API key；主应用管理配置保存每个子应用的接口地址和该子应用签发的 NocoBase API Key。

- 接口：`POST <appUrl>/api/auth/sso/sync-users`，请求头使用 `Content-Type: application/json` 和 `x-api-key: <目标子应用签发的 NocoBase API Key>`，无需浏览器登录 session。
- 仅此同步接口接入 API Key。复用子应用现有 NocoBase API Keys 能力；未启用时，按项目流程注册其服务端插件、执行所需迁移，并在 Better Auth plugins 注册从 `@nocobase/app-plugin-api-keys/server` 导入的 `apiKey()`（默认启用 `enableSessionForAPIKeys`）。不要重复注册。使用有效、未停用的普通用户 key；NocoBase 当前拒绝 scoped key 和服务账号 key 访问此认证端点。
- 该 key 可批量创建和覆盖用户资料及业务字段，只保存在主应用服务端，不进入前端、URL、日志或 Git。删除旧 `SSO_USER_SYNC_KEY` 和 `x-sso-sync-key`；不要修改原有 SSO 登录、退出和中央会话协议。
- 请求体：`{ "users": [ ... ] }`，每批最多 1000 条，每条至少包含主应用 `id` 和 `name`。
- 主应用用户是唯一数据源：用户不存在则创建，存在则以主应用资料和业务字段覆盖子应用对应字段。
- 所有资料/业务字段都同步；密码字段、名称包含 `token` 的字段、`ssoSessionHandle` 以及本地 session 字段不同步。子应用没有对应字段时不要擅自改表结构，应报告字段缺失。
- 用户 `id` 以主应用为准。历史随机 ID 如果能通过 `lbpUserId` 或历史合成身份确认是同一用户，则更新为主应用 ID。
- 目标 ID 已被其他用户占用、同一 `lbpUserId` 或邮箱对应多个用户时，返回该条冲突并继续处理其他用户，不覆盖冲突账号。
- 该同步只更新 users 表，不迁移 session、account、角色关系或业务表外键；不要额外实现关联数据迁移。

7. 主应用前置条件

确认主应用已启用：
`ssoAuth({ role: 'issuer' })`

主应用原有登录成功后必须继续执行经过站内校验的完整 redirect，并保留查询参数。本轮只修改子应用；主应用若未启用 issuer 或 redirect 不完整，明确报告缺项。

8. 范围和验证

- 仅做 SSO，不添加 `lbpAuth`、LBP 网关、Redis、`LbpAuthProvider` 或定时保活。
- 运行适用的 typecheck、lint、相关测试和 build，检查完整 diff、锁文件和密钥泄漏。
- 至少验证：旧登录不可用；SSO callback、state/PKCE、登录和退出；中央会话失效；主应用不可用；批量同步拒绝无 key/无效/过期/停用 key、有效 key 调用、创建、更新、主键同步、冲突和敏感字段过滤。
- 报告实际执行的命令和结果；未进行的真实主子应用联调、数据库验证或发布操作必须明确说明。
- 不要只输出实施方案：必须实际修改文件、安装依赖、执行迁移和验证。只有缺少真实主应用或子应用地址时才询问，不要留下未配置的占位符。
```
