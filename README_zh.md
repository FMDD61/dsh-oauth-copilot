# dsh-oauth-copilot

[![npm](https://img.shields.io/npm/v/dsh-oauth-copilot)](https://www.npmjs.com/package/dsh-oauth-copilot) · [GitHub](https://github.com/FMDD61/dsh-oauth-copilot)

English | **[中文文档](README_zh.md)**

面向 [DeepSeek Harness](https://www.npmjs.com/package/@deepseek-ai/dsh) 的 GitHub Copilot 登录与模型路由插件。

在 dsh Web GUI 的 **设置 → 模型** 页面卡片中登录 GitHub（无界面/终端环境仍可用人工 CLI），把 Copilot 授权存入 harness 凭据记录，并注册基于 pi-ai Copilot 模型目录的 **github-copilot** LLM 路由——全部走官方 seam（`ctx.credentials` / `ctx.authorization` / `ctx.llm`），不依赖第三方 OAuth 基座。卡片还支持刷新账号可用模型清单、收窄模型选择器，以及按模型设置默认思考强度。

> **状态：0.5.0** —— 「设置 → 模型」卡片、Host 账号服务与路由、实时模型过滤、每模型默认思考强度，
> 以及基于设置的存储。已测试 dsh 0.4.0-rc.1、0.3.0-rc.5 与 0.3.0-rc.4；验证细节与版本历史见
> [CHANGELOG.md](CHANGELOG.md)。

## 安装

发布形态（无需 clone 与构建）：

```sh
dsh plugin --profile web add dsh-oauth-copilot
```

重启 `dsh web` 生效。插件的 `cordis.patch.yml`（`llm-github-copilot`）经 `dsh.bundle.patch` 自动加载；登录需要 `authorization` 服务，当前 `dsh-base` profile 已默认挂载（旧版或定制 profile 见 AGENTS.md）。

开发形态（仓库检出）：

```sh
npm install && npm run build
dsh plugin --profile web add /path/to/dsh-oauth-copilot
```

## 使用 —— 设置 → 模型卡片，或人工 CLI

### Web UI（人工路径）

打开 **设置 → 模型**。**GitHub Copilot** 卡片位于提供方列表下方：

1. **连接** 启动 GitHub 设备码流程；**重新连接** 会先确认，移除本机当前授权后再开始新登录。卡片显示
   官方 GitHub 验证链接与代码；在浏览器打开并完成授权。**取消登录** 中止等待中的尝试。仅支持
   **github.com**；GitHub Enterprise 不支持，流程里的企业域提示始终以空字符串回答。
2. **断开** 仅移除本机授权（不会在远端撤销）。
3. **刷新账号模型** 调用 GitHub `/models`，把 `policy=enabled` 的 chat 模型清单写入 grant（保留
   classifier 模型 ID）。卡片显示哪些目录模型对本账号可用；只有这些模型可以选择或配置。
4. 勾选/取消模型可收窄选择器。未勾选模型仍可显式请求，但不会出现在选择器中；选择结果会与账号
   可用清单取交集。**恢复为账号可用列表** 会恢复显示本账号全部可用模型。
5. 为每个模型选择**默认思考强度**（首项“模型默认（不设置）”不写入默认值）；可选 **设为默认模型**
   （沿用宿主已有的默认模型设置）。
6. 模型偏好保存在 Host 设置文档中的插件 volatile 配置（`models.mode`、`models.selected`、
   `models.defaultEfforts`），默认模型保存在 Host 的默认模型配置中；它们会出现在 profile/home 的
   `cordis.patch.yml`，而不是插件专用 JSON 文件。

浏览器绝不会收到 access 或 refresh token：Host 只返回连接状态、授权过期时间、账号模型 ID、目录
元数据与脱敏错误。只要 Host 暴露设置/模型客户端模块并提供本插件设置 namespace，卡片客户端就会加载；
其 Host 路由与可用控件需要 `connection` 服务（缺少时卡片显示加载错误）。登录还需要 `authorization`
服务与 pi-ai Copilot flow。旧版或无界面部署没有这些服务时仍可使用 CLI；可选工具还需要
`authorization`。若已有其他适配器占用 `github-copilot` 路由，本插件保留该适配器，并由卡片提示模型策略
控件不可用。

### 人工 CLI（无界面/终端/回退）

Web 卡片与人工 CLI 都由人工驱动。可选模型工具是独立的且默认关闭（见下文）；除非部署显式开启这些工具，
否则非官方模型即使被提示注入，也无法发起或撤销授权。

```sh
# CLI 随 npm 包提供。可全局安装……
npm install -g dsh-oauth-copilot
dsh-copilot-auth login          # 打印设备码 URL 与代码；浏览器完成授权
# ……或直接用 npx 免安装运行：
npx -y dsh-oauth-copilot login

dsh-copilot-auth status         # grant 过期时间与可用模型
dsh-copilot-auth refresh        # 重新拉取账号可用模型清单并写入 grant
dsh-copilot-auth logout         # 移除本地 grant
```

仅支持 github.com（GitHub Enterprise 不支持，见“已知限制”）。命令绝不回显密钥；provider 错误先脱敏；
凭据文件以 0600 原子写落盘。请一次只使用一种人工路径：CLI 直接写凭据记录，不持有 dsh 的跨进程写锁；
卡片通过 Host 凭据 seam 写入。

## 模型选择器说明

选择器列出 pi-ai 的 advisory 目录（0.4.0-rc.1 冒烟下 pi-ai 1.12.0 有 32 个 Copilot chat 模型，另有
2 个 classifier 模型，共 34 条），并按以下条件过滤：

- 写入 grant 的账号可用清单（`availableModelIds`，来自卡片的**刷新账号模型**、CLI `refresh` 或
  pi-ai 登录时的拉取）；
- 用户选择（`models.mode = 'account'` 显示账号可用的全部模型；`'custom'` 显示
  `models.selected` 与账号可用清单的交集）。

账号不可用的模型会从选择器隐藏。适配器不会拦截显式请求隐藏模型（目录仍是 advisory），请求它们
仍可能得到 HTTP 400 "model not supported"。刷新失败、响应异常或结果为空时会保留之前的账号清单/完整
advisory 列表；请重试刷新或重新连接。若自定义勾选隐藏了当前/默认模型，宿主选择器可能显示未选中；
卡片会给出警告，恢复账号可用列表或另选默认模型即可恢复。

## 可选：模型端工具（默认关闭）

模型可执行的工具（`github_copilot_login` / `github_copilot_status` / `github_copilot_logout`）**默认不注册**，仅在 `authorization` 服务已挂载 **且** 配置 `enableModelTools: true` 时出现。工具错误在进入模型上下文前一律脱敏。

```yaml
- id: llm-github-copilot
  config:
    enableModelTools: true       # 显式开启；默认 false
    loginWindowMs: 180000        # 登录工具等待授权的最长时间（毫秒）
    streamIdleTimeoutMs: 300000
```

## 已知限制

- **GitHub Enterprise 不支持。** 凭据白名单仅接受官方端点（`proxy.individual.githubcopilot.com`），
  卡片、模型登录工具与 CLI 都固定在 github.com。这是安全决策：伪造的 `enterpriseUrl` 会把 pi-ai
  的自动 token 刷新指向攻击者服务器。
- **已有适配器占用。** 若其他插件（例如 `dsh-llm-pi-ai` 的添加提供方行）已经注册
  `github-copilot`，本插件不会替换它；Models 卡片会显示警告并禁用模型过滤/逐模型默认思考强度
  控件。请先移除或禁用该提供方并重新加载，再使用这些控件。
- **浏览器卡片可用性。** 卡片需要宿主的客户端模块系统、设置/模型客户端模块与 `connection` 服务；
  登录还需要 `authorization`。缺少这些能力的宿主请使用 CLI 与模型路由。卡片不新增独立 Settings 分区。
- CLI 输出为中文（欢迎双语 PR）。
- 请勿在另一进程正在写凭据文件时执行 `dsh-copilot-auth login/logout`：CLI 使用 0600 原子写，但未
  持有 dsh 的跨进程写锁。请一次只使用一种路径。
## FAQ

- **`dsh-copilot-auth: command not found`** —— npm 全局安装包（`npm install -g dsh-oauth-copilot`），
  或直接用 `npx -y dsh-oauth-copilot login`。
- **模型请求返回 HTTP 400 "model not supported"** —— 在「设置 → 模型」卡片刷新账号模型
  （或运行 `dsh-copilot-auth refresh`），然后选择显示为可用的模型。
- **如何彻底撤销授权？** 断开/登出会移除本地 grant；GitHub → Settings → Applications 撤销
  Copilot 授权。
- **Web UI 里登录按钮在哪？** 在 **设置 → 模型** 页面底部的 GitHub Copilot 卡片中。没有客户端 UI
  模块的宿主或无界面部署请使用 CLI。
- **浏览器能看到 token 吗？** 不能。卡片只收到脱敏后的状态、过期时间、模型 ID/目录元数据和错误；
  access/refresh token 保留在 Host 凭据库。浏览器卡片不使用 `dangerouslySetInnerHTML` 或 Web Storage。
- **模型偏好存在哪？** Host 设置文档中的插件 volatile 配置（`models.mode`、`models.selected`、
  `models.defaultEfforts`），体现在 profile/home `cordis.patch.yml`。默认模型使用 Host 的
  `agent-default-model` 设置。不使用插件专用 JSON 文件。
- **如何更新插件？** `npm install -g dsh-oauth-copilot@latest && dsh plugin --profile web add dsh-oauth-copilot`
  （或更新 profile package.json 版本），然后重启 dsh web。

## 安全姿态

安全边界：

- **凭据校验**（`src/credential-store.ts` 与 CLI）：存储载荷做 schema 校验，包括对
  `availableModelIds`/`availableClassifierModelIds` 的字符串数组校验；`proxy-ep` 端点**仅**接受官方
  主机，且任何非空 `enterpriseUrl` 都会拒绝记录——同时封堵流量重定向与 refresh token 外泄两条路径。
- **Host/浏览器边界**：卡片只与通过 `ctx.connection.fetch.register` 注册的 owner-only 精确 Fetch
  路由通信，且仅在 `connection` 存在时注册。同源 Cookie、Host/Origin/Sec-Fetch 与认证检查由宿主
  负责；变更操作仅用 POST；请求体必须是 JSON 对象（在宿主缓冲上限之外再限制 32 KiB UTF-8）；响应白名单只含状态、过期时间、
  模型 ID、目录元数据与脱敏错误，绝不包含 access/refresh token。验证链接在 Host 与浏览器两侧都
  限定为 `https://github.com`。浏览器 bundle 不含 `dangerouslySetInnerHTML`、Web Storage、cookie 或
  Node/Host 导入；客户端构建会断言禁止内容，并且运行时只导入基线模块（React、jsx-runtime、UI primitives）。
- **设备码流程**：固定在 github.com；无 redirect_uri、无本地回调端口、scope 固定最小 `read:user`、
  每 key 单一授权尝试。浏览器登录流程对企业域提示固定回答空字符串。登录单飞并带超时/宽限取消与
  显式取消；断开或卸载时取消等待中的尝试。
- **设置存储**：模型偏好是 Schemastery volatile 字段，经 `configForms` 读写；通过
  `settings.configure({ auto: false })` 抑制自动生成的重复表单；默认模型经 Host 默认模型服务保存。
  只有账号确认可用的模型可以被选择；每模型默认思考强度会在适配器与默认模型路由中对照支持档位校验。
- **错误脱敏**：provider 错误先做 JWT/token 正则脱敏再截断展示，覆盖日志、HTTP 响应与模型上下文。
- **模型端权限**：登录/注销工具默认关闭；人工卡片与 CLI 路径完全不需要模型参与。
- 凭据以 0600 存储，不进入 settings/describe/环境变量，CLI 绝不回显，也不会发送给浏览器。

## 工作原理

| 部件 | 文件 | 职责 |
|---|---|---|
| 模型路由 | `src/adapter.ts` | 以 `PiAiAdapter` 注册 `github-copilot`；请求级 apiKey 留空，交由 pi-ai 原生 OAuth 认证；在 `listModels`/`resolveModel`/`prepareCall` 应用账号/用户可见性过滤与每模型默认思考强度 |
| 账号服务 | `src/account.ts` | Host 登录状态机（单飞、超时、取消、脱敏通知）、不含 token 的状态、账号模型刷新、目录视图、默认模型保存 |
| 浏览器路由 | `src/routes.ts` | 供 Models 卡片调用的 owner-only 精确 Fetch 路由 |
| 偏好配置 | `src/config.ts` | 带 volatile `models` 偏好的 Schemastery 配置；共享 wire 类型在 `src/protocol.ts` |
| 浏览器卡片 | `src/client/` | Models 页脚 React 卡片、防御式响应解析、纯选择逻辑、中英字典 |
| 凭据桥 | `src/credential-store.ts` | 严格校验的 harness 记录 `llm-pi-ai/github-copilot`（kind `grant`）↔ pi-ai `CredentialStore` + 环境 `AuthContext` |
| 人工 CLI | `scripts/dsh-copilot-auth.mjs` | 纯人工设备码登录/状态/刷新/注销，写入同一凭据记录 |
| 登录工具 | `src/login-tool.ts` | 可选模型工具，驱动 `ctx.authorization` flow（仅显式开启时注册） |

## 开发

```sh
npm install
npm run typecheck        # Host tsc + 浏览器客户端 tsc
npm test                 # 单元、组合、路由、账号、配置、客户端 helper、凭据校验
npm run build            # Host tsc + 客户端 bundle（esbuild 包装 -> lib/client.js）
npm run verify:gate      # 按已知 dsh 宿主版本复算插件兼容门禁
npm pack --dry-run       # 查看发布文件列表
# 人工探测脚本随仓库发布，不含在 npm 包内；scripts/dsh-copilot-auth.mjs 是随包发布的 CLI
node scripts/smoke.mjs           # 在临时 DSH_HOME 中把构建产物挂到真实 seam 上冒烟
node scripts/smoke-noauth.mjs    # 验证无 authorization 服务时插件树照常启动
node scripts/verify-live.mjs     # 真实 grant 端到端探测（使用真实 grant，发送一个最小请求）
node scripts/verify-vision.mjs   # opencode-go 视觉路由探测（REASONING_EFFORT=low|high|max|off）
```

`npm test` 覆盖账号服务、路由、适配器策略、登录工具与纯客户端 helper，但不包含完整 React 渲染；
浏览器卡片本身仍走人工浏览器验证路径。

## 兼容性注记

peer 范围覆盖已发布的 0.1.x–0.4.x 宿主线，并拒绝 0.3.0/0.4.0 alpha 线与 0.5.0 线。每个受门禁
peer 为已知已发布宿主 tuple 带上同元组子句，使宿主门禁与 npm/pnpm peer 校验一致；
`npm run verify:gate` 会同时校验两种判定。

## License

MIT