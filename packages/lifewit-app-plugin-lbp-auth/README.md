# @lifewit/app-plugin-lbp-auth

面向 NocoBase 3 的 LBP 登录与应用间 SSO 插件。主应用启用一次 issuer，以后新增子应用只需在子应用配置主应用地址和自己的地址，不需要维护主应用的子应用清单。

插件地址：[app-plugin-lbp-auth](https://hub.eastwestec.cn/nocobase/app-plugin-lbp-auth)

**适用范围：受信内网。** issuer 接受任意合法 HTTP(S) callback，不登记、审核子应用身份。一次性 code、state 和 PKCE 仍自动执行，但不能阻止用户被引导至恶意应用进行授权；不要直接用于不受信任的网络。

## 接入需要做什么

| 位置 | 配置与代码 |
| --- | --- |
| 主应用（一次性） | 安装插件、注册迁移插件，在现有认证配置添加 `ssoAuth({ role: 'issuer' })` |
| 每个子应用 | 安装插件、注册迁移插件，配置 `authorityUrl`、`appUrl`，挂载插件回调页，调整登录和退出入口 |
| 需要 LBP 接口的应用 | 额外配置 `lbpAuth()`、LBP 网关与 Redis；普通 SSO 不需要 |

主子应用各自使用本地 session，不共享浏览器 cookie。子应用读取会话时自动检查中央会话，无需另写中央会话 middleware。

## 1. 安装（主应用、子应用都执行）

在项目根目录 `.npmrc` 中添加：

```ini
@lifewit:registry=https://nexus.lifewit.cn/repository/lnp-plugin/
```

在 `package.json` 的 `dependencies` 中添加：

```json
{
  "dependencies": {
    "@lifewit/app-plugin-lbp-auth": "1.0.10"
  }
}
```

执行 `pnpm install`，保留正确的 `pnpm-lock.yaml`。应用无需自行编译插件源码。

在应用**现有服务端插件列表**中添加迁移插件：

```ts
import { lbpAuthServerPlugin } from '@lifewit/app-plugin-lbp-auth/server';

// 添加到已有的 defineServerPlugins([...])，保留其他插件。
lbpAuthServerPlugin,
```

在每个应用执行：

```bash
pnpm nocobase db apply
```

迁移创建所需用户字段。1.0.9 新增可空的 `session.lbpSessionBinding`；主、子应用均执行迁移（纯 consumer 不读取此字段）。已经应用的历史迁移不重跑。consumer 的 `ssoAuth()` 自动声明 `lbpUserId`、`dingId`、`lbpBpmToken`、`ssoSessionHandle`，不重复配置 `user.additionalFields`。1.0.10 将 `dingId` 加入 schema，修复用户同步时钉钉 ID 被 Better Auth 字段白名单丢弃的问题。

## 2. 主应用：只启用一次 issuer

在主应用现有 Better Auth 插件列表中添加：

```ts
import { ssoAuth } from '@lifewit/app-plugin-lbp-auth/server';

// 现有认证配置的 plugins 数组中添加：
ssoAuth({ role: 'issuer' }),
```

保留原有登录、退出及 session 配置，使用数据库保存 session（`session.storeSessionInDatabase: true`）。不需要 `clients`、`redirectUris`、API key 或自动注册接口。

未登录用户会被送到主应用 `/login?redirect=...`。主应用登录成功后必须继续跳转经过站内校验的 `redirect`，保留完整查询参数；账号密码、钉钉等登录入口都要遵守。主应用已有登录方式不删除。

SSO issuer 本身不保存子应用配置清单。主应用管理端如启用批量用户同步，可独立保存子应用接口地址和各自的同步密钥。

### 可选：启用中央 BPM 会话校验

只在主应用开启。在已有认证配置中为两个插件启用同一个选项，不重复注册原插件：

```ts
import { lbpAuth, ssoAuth } from '@lifewit/app-plugin-lbp-auth/server';

// 插件选项只从服务端配置读取；使用同一套 LBP 网关和 Redis。
lbpAuth({ apiBaseUrl, redis, enforceBpmSession: true }),
ssoAuth({ role: 'issuer', enforceBpmSession: true }),
```

同时在主应用的现有 React Provider 配置中启用相同选项。若宿主的声明不能传入 props，用现有 Provider 槽挂载一个薄组件：

```tsx
import type { PropsWithChildren } from 'react';
import { LbpAuthProvider } from '@lifewit/app-plugin-lbp-auth/client';

function MainLbpAuthProvider({ children }: PropsWithChildren) {
  return <LbpAuthProvider enforceBpmSession>{children}</LbpAuthProvider>;
}
```

应用需要先完成迁移、显式配置 Redis 主机与网关，且使用数据库会话。插件只比较登录时的 token。Redis 值一致直接放行；值不同撤销对应会话；键不存在才用原 token 回查 `userDetail`，收到 `200` 放行。Redis 故障仍回查，但回查 `200` 时也返回 `503`；回查明确返回 `401` 时撤销会话。网关超时、5xx 或其他无法判定的响应返回 `503`，保留会话。Redis 不写入、不续期。

主应用标准 `auth.required()` / `auth.optional()` 认证路径、`get-session`、子应用 SSO 的签发、兑换和身份检查共享这些规则。有效 NocoBase API Key 沿用宿主的凭据解析及权限校验。本地邮箱或用户名密码登录保留其原有启用状态，其会话可使用主应用业务接口，不能用来进入子应用。新启用时无法可靠识别来源的旧会话需要重新登录一次；已有 CLI 会话和正在等待兑换的设备码需要重新授权。登录、退出始终可用。

失效的业务接口返回 `401` + `LBP_BPM_SESSION_INVALID`；临时故障返回 `503` + `LBP_BPM_VALIDATION_UNAVAILABLE`。SSO 检查使用原有 `active: false` 表示中央会话结束。严格模式的 `LbpAuthProvider` 只对明确的 BPM 失效代码清除浏览器 token 并跳到登录页。应用入口自行处理权限错误和临时不可用提示。

## 3. 子应用：配置两个完整地址

在子应用现有 Better Auth 插件列表中添加：

```ts
import { ssoAuth } from '@lifewit/app-plugin-lbp-auth/server';

ssoAuth({
  role: 'consumer',
  authorityUrl: 'http://127.0.0.1:13000/main', // 主应用地址，含 base path
  appUrl: 'http://127.0.0.1:13001/main',       // 子应用地址，含 base path
}),
```

生产环境填写浏览器实际访问的地址；本地开发填写本地运行地址。两个地址使用 HTTP(S)，不带账号密码、query 或 hash，可按宿主方式从服务端环境配置读取。不需要再向 `config.public` 放一份 SSO 配置。

callback 自动为 `<appUrl>/auth/sso`。上例是 `http://127.0.0.1:13001/main/auth/sso`，`appUrl` 不要再次包含 `/auth/sso`。反向代理、base path 和实际浏览器地址必须一致，否则可能跳错地址或丢失原标签页 state。

保留 Better Auth session 创建、查询、刷新和退出能力，使用数据库保存 session。业务 API 继续沿用原有认证和授权规则。

### 挂载回调页

插件提供 `SsoCallbackPage`，按宿主路由方式挂到 `/auth/sso`，允许匿名和已登录用户访问。页面模块只需：

```tsx
export { SsoCallbackPage as default } from '@lifewit/app-plugin-lbp-auth/client';
```

例如在现有 `defineAppRoutes([...])` 中添加，模块路径按仓库调整：

```ts
{
  name: 'sso-callback',
  path: '/auth/sso',
  auth: 'optional',
  authz: 'skip',
  componentLoader: () => import('./pages/auth/sso.js'),
},
```

回调不能放在要求先登录或业务授权的父路由下，也不要用会将已登录用户提前跳走的 `auth: 'guest'`。

页面自动发起授权、保存 state/PKCE、校验回调、移除地址栏 code，再兑换本地 session。随机参数由子应用服务端生成，内网 HTTP 页面不依赖浏览器 `crypto.subtle`。code 有效期 60 秒且只能兑换一次。

返回业务页面时，进入 `/auth/sso?next=<编码后的站内路径>`，例如 `next=%2Fmain%2Forders`；也兼容原登录页的 `redirect` 参数。插件只接受同源、子应用 base path 内的目标，外部地址和登录/回调页面会退回子应用首页。

### 只保留 SSO 登录

删除子应用旧账号密码表单、旧登录入口及其专属代码；将 `/login` 改为进入 SSO 回调页，也可直接复用该页组件。检查其他旧登录路由及只供旧登录使用的服务端认证入口，防止仍能绕过 SSO 登录。

只删除旧登录专属部分，保留 Better Auth、SSO consumer、本地 session/get-session、退出及被业务复用的代码，不改业务权限。未登录访问受保护页面时，沿用项目登录跳转机制进入 SSO，并保留原站内目标路径。

### 退出

退出按钮调用 `useSsoLogout().submit()`。返回 `true` 后跳子应用登录入口；返回 `false` 或抛错时显示错误，不假装成功。hook 默认可用，无需设置 `sso.enabled`；旧配置显式设为 `false` 时仍会禁用它。

插件先注销对应中央 session，再删除当前本地 session 并清理浏览器 `bpmToken`。若主应用仍有另一个有效登录会话，重新进入 SSO 时可能再次自动登录。

## 4. 中央会话行为

consumer 内置 `get-session` 检查，使用服务端保存的本地会话绑定调用 issuer introspect：

检查在实际会话解析完成后执行，同时支持 Cookie 和 Bearer 登录；不在 `before` hook 中提前读取会话，以免跳过尚未转换的 Bearer 凭据。

- 中央 session 有效：继续请求。
- 中央 session 已退出或过期：删除对应本地 session，返回 `401 / SSO_SESSION_INACTIVE`。
- 主应用不可用、超时或响应异常：返回 `503 / SSO_AUTHORITY_UNAVAILABLE`，保留本地 session。

同一用户在不同浏览器中的 session 分别绑定各自的中央 session。插件复用 verification 存储，不新增数据表。

### 主应用批量同步用户

主应用管理端保存各子应用接口地址及目标子应用签发的 NocoBase API Key；所有子应用使用相同的接口契约，无需专用同步密钥或浏览器登录 session：

```http
POST <子应用 appUrl>/api/auth/sso/sync-users
Content-Type: application/json
x-api-key: <目标子应用签发的 NocoBase API Key>
```

请求体中的 `users` 是主应用用户记录数组，每批最多 1000 条，至少包含 `id` 和 `name`。传入的资料和业务字段会覆盖子应用对应字段；不存在的用户会创建。子应用用户模型需要有对应字段，插件不会自动改子应用表结构。用户主键 `id` 也以主应用为准，历史随机 ID 会改成主应用 ID。插件保留子应用本地的 `ssoSessionHandle`，并排除密码、token 类字段（包括 `lbpBpmToken`）；`createdAt`、`updatedAt` 会转换为日期。接口不删除请求中未出现的用户。

主键更新只修改 users 表，不迁移关联的 session、account、角色关系或业务表外键；如子应用依赖这些关联，应在同步前自行确认处理方式。

同一 `lbpUserId` 已关联到不同的本地主键，或邮箱已属于其他用户时，该条记入 `conflicts`，不会改写冲突账号；其他条目继续处理。返回示例：

```json
{
  "total": 2,
  "created": 1,
  "updated": 0,
  "conflicts": [{ "id": "lbp-user-id", "code": "USER_ID_CONFLICT" }],
  "failed": []
}
```

目标 ID 已被其他用户占用、同一 `lbpUserId` 或邮箱匹配到多个用户时，该条会作为 `USER_ID_CONFLICT` 返回，避免覆盖不同账号。

仅此同步接口要求 `x-api-key`。子应用需按项目现有方式启用 NocoBase API Keys 服务端插件及其数据库迁移，并在 Better Auth plugins 中注册从 `@nocobase/app-plugin-api-keys/server` 导入的 `apiKey()`（默认启用 `enableSessionForAPIKeys`）。复用已注册的实例，不重复注册。使用目标子应用签发、有效且未停用的普通用户 API Key；仅有登录 cookie 或旧 `x-sso-sync-key` 不能调用。NocoBase 当前会拒绝 scoped key 和服务账号 key 访问此认证端点，不能用它们替代普通用户 key。

该 key 授权主应用按上述规则批量创建和覆盖用户资料及业务字段，应使用专用的普通用户 key，仅保存在主应用服务端，不进入浏览器、URL、日志或 Git。原有 `SSO_USER_SYNC_KEY` 和 `x-sso-sync-key` 可以删除；普通 SSO 登录、退出、中央会话检查仍不需要 API Key。

检查也覆盖通过 NocoBase 标准 `auth.required()` / `auth.optional()` 读取 session 的业务请求；不覆盖绕过认证服务的自定义接口、独立机器凭据、已建立的 WebSocket 或已在途请求。前端按宿主既有错误处理刷新会话并进入登录页，插件不跨应用推送浏览器页面跳转。不要添加定时轮询来维持中央会话或 LBP token。

## 从旧版 SSO 升级

### 已使用 1.0.8 的 issuer / consumer

1. 将应用中的插件版本固定到已发布的 `1.0.9`，执行 `pnpm install` 并更新锁文件；保留已注册的 `lbpAuthServerPlugin`，执行 `pnpm nocobase db apply`，重新构建并重启应用。
2. 子应用保留现有 `authorityUrl`、`appUrl`、回调和原来的 `serviceId`。不需要配置 Redis 或开启 `enforceBpmSession`。1.0.9 保留 1.0.8 的授权码、PKCE、handle 和检查响应协议。
3. 建议先升级并验证子应用，之后升级主应用，最后在主应用启用校验。旧 1.0.8 consumer 与新版 issuer 继续使用同一协议，仍应在测试环境验证实际部署的构建。启用校验后重新登录；子应用通过中央检查识别旧的无绑定会话失效。
4. 子应用用现有账号完成 SSO，确认用户 ID 和授权保持不变。验证中央会话失效时子应用拒绝请求，中央返回 `503` 时暂拒请求且保留本地会话，中央恢复后同一会话可继续使用。
5. 回滚时主应用同时关闭两个服务端校验选项和浏览器 Provider 选项，保留新增数据库字段；确需回退包时恢复原锁文件并重启。已撤销的会话无法恢复，需重新登录。切换期间建议让用户重新登录，避免混用旧会话语义。

### 仍使用登记式 SSO（旧 `clients` / `redirectUris`）

1. 主子应用一起更新到本实现。删除旧 `clients`、API key 和公开 SSO 配置，consumer 增加 `appUrl`；使用插件回调页，移除重复的中央会话 middleware。
2. **已有子应用保留原 `serviceId`**：consumer 继续传 `serviceId: '<原值>'`，仅用于维持本地账号身份，不发给主应用，也无需登记。否则默认以规范化 `appUrl` 生成本地身份命名空间，可能新建用户并丢失原账号权限关联。新子应用不必填写。
3. 没有固定 `serviceId` 的子应用，更换 `appUrl` 也会改变身份命名空间；更换前先处理本地账号及权限关联。
4. 新旧 code/会话协议不兼容，升级后重新登录。不按姓名或邮箱自动合并账号。

子应用接入时应先查询 registry 的最新可用版本并固定精确版本；源码和 `dist` 更新不等于 Nexus 已发布，已缓存的旧包不会因修改仓库自动更新。

## LBP 能力（可选）

普通 SSO 子应用跳过本节。仅使用 LBP 登录或业务接口的应用额外配置：

```ts
lbpAuth({ apiBaseUrl: '<LBP 网关地址>' })
```

服务端提供 `LBP_REDIS_HOST`、`LBP_REDIS_PORT`、`LBP_REDIS_PASSWORD`、`LBP_REDIS_DB`，也可通过 `lbpAuth({ apiBaseUrl, redis })` 传入。插件只读取 `auth:userId:{lbpUserId}`，不写 Redis、不延长 token、不定时调用 userDetail。

会调用 LBP 接口的客户端，在现有 `defineClientReactProviders([...])` 中添加：

```tsx
import { LbpAuthProvider } from '@lifewit/app-plugin-lbp-auth/client';

{ component: LbpAuthProvider, layer: 'root', name: 'lbp-auth' },
```

默认模式下，Provider 监控同源 fetch 中的 `/lbp/`、`/lbpOrg/`、`/lbp-profile` 请求，401 时保留现有的一次刷新重试。启用严格模式后不自动重放请求，也不能以 Redis 的新 token 替换旧会话绑定。

`useLbpApiClient()` 的 `request()`、`stream()` 自动添加 `X-Bpm-Token`，`repository()` 不添加。SSO 返回的 bpmToken 和 NocoBase session 是不同凭据。

## 常见问题

| 现象 | 优先检查 |
| --- | --- |
| 安装找不到包 | scope/group 地址、版本是否已发布、Nexus group 是否包含 hosted 仓库 |
| 类型仍要求 clients/API key，或没有 SsoCallbackPage | 安装包仍是旧实现；查询 registry 和真实产物，不只看版本号 |
| 地址错误或 state 校验失败 | appUrl 与浏览器 origin、端口、base path 是否一致，是否跨标签页/域名打开回调 |
| 反复回主应用登录页 | 主应用登录是否继续执行完整 redirect，session cookie 是否有效 |
| code 无效或重复兑换 | 两端实现是否一致、是否超过 60 秒、是否重复执行或丢失 state/verifier |
| 中央会话检查返回 503 | 子应用服务端能否访问 authorityUrl、主应用是否启用本实现的 issuer |
| 主应用退出后，子应用 Bearer 请求仍返回 200 | 是否安装了包含 Bearer 中央会话检查修复的新构建并重启；只更新插件仓库不会更新应用中已安装的包 |
| 出现新用户或权限丢失 | 升级是否遗漏原 serviceId，是否改变默认身份命名空间中的 appUrl |
| 字段缺失 | 是否注册迁移插件并执行 pnpm nocobase db apply |

## 端点速查

路径相对应用 base path，例如 `/main/api/auth/sso/authorize`。

| 角色 | 端点 | 用途 |
| --- | --- | --- |
| issuer | GET /api/auth/sso/authorize | 接收 redirectUri、state、codeChallenge，签发 code |
| issuer | POST /api/auth/sso/consume | 接收 redirectUri、code、codeVerifier，兑换身份与 handle |
| issuer | POST /api/auth/sso/introspect | 接收 redirectUri、handle，检查中央会话 |
| issuer | POST /api/auth/sso/logout | 接收 redirectUri、handle，注销中央会话 |
| consumer | POST /api/auth/sso/prepare | 生成授权地址、state、codeVerifier |
| consumer | POST /api/auth/sign-in/sso | 接收 code、codeVerifier，创建本地 session |
| consumer | POST /api/auth/sign-out/sso | 注销中央及本地 SSO session |
| consumer | POST /api/auth/sso/sync-users | 由主应用批量同步用户资料和业务字段 |

SSO 不使用 `x-sso-api-key`，身份和中央 session token 不放入授权 URL。

## 给 AI 的子应用接入提示词

将下面这段交给能访问子应用仓库的 AI。完整实施要求见 [docs/AI-SSO-INTEGRATION.md](docs/AI-SSO-INTEGRATION.md)：

```text
请在当前 NocoBase 子应用仓库安装并接入 @lifewit/app-plugin-lbp-auth。

插件 npm registry：
https://nexus.lifewit.cn/repository/lnp-plugin/

先按该 registry 配置 @lifewit scope，查询最新兼容版本并精确安装插件；然后读取安装包中的
`node_modules/@lifewit/app-plugin-lbp-auth/docs/AI-SSO-INTEGRATION.md` 并严格执行。文档主页：https://hub.eastwestec.cn/nocobase/app-plugin-lbp-auth

按文档直接完成配置、旧登录清理、迁移和验证，不要只给实施方案。报告实际执行结果和未完成项。
```

## 插件维护者：验证与发布

测试矩阵、执行记录与测试环境验收步骤见 [BPM 会话校验测试用例](docs/BPM-SESSION-TEST-CASES.md)。

```bash
pnpm typecheck
pnpm build
node --experimental-vm-modules --test tests/*.test.mjs
git diff --check
npm pack --ignore-scripts --pack-destination /tmp
```

升级回归使用宿主已安装的产物：设置 `LBP_LEGACY_SSO_MODULE` 为 1.0.8 的 `dist/server/sso.js` 绝对路径，运行 `node --test --test-name-pattern='existing consumer' tests/bpm-session.test.mjs`。设置 `LBP_SQLITE_DRIVER` 为宿主 NocoBase SQLite 驱动入口的绝对路径，运行 `node --test tests/bpm-migration.test.mjs`，在内存数据库验证迁移和回滚。

构建会将编译迁移复制到 `dist/database/migrations`。包内允许 `.js`、`.js.map`、`.d.ts`、`.d.ts.map`，不应含可执行源码 `.ts`；检查导出、回调组件与迁移后再发布。

发布由 `package.json` 的 `publishConfig.registry` 指向 hosted 仓库；安装使用上述 Nexus group。凭据留在用户或 CI 配置，不提交仓库。构建、提交不代表已完成主子应用联调或 npm 发布。
