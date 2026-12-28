# dsh-oauth-copilot

[![npm](https://img.shields.io/npm/v/dsh-oauth-copilot)](https://www.npmjs.com/package/dsh-oauth-copilot) · [GitHub](https://github.com/FMDD61/dsh-oauth-copilot)

English | **[中文文档](README_zh.md)**

GitHub Copilot sign-in and model route for [DeepSeek Harness](https://www.npmjs.com/package/@deepseek-ai/dsh).

Sign in from the dsh web GUI's **Settings → Models** card (or the manual CLI for headless/terminal
use), store the Copilot grant through the harness credential records, and register a **github-copilot**
LLM route backed by pi-ai's Copilot model catalog — all on official dsh seams, with no third-party OAuth
base required. The Models card also lets the signed-in human refresh the account-enabled model list,
narrow the picker to chosen models, and set a default reasoning effort per model.

> **Status: 0.5.0** — Settings → Models card, Host account/routes, live model filtering,
> per-model default reasoning effort, and settings-backed preferences. Tested on dsh 0.4.0-rc.1,
> 0.3.0-rc.5 and 0.3.0-rc.4. See [CHANGELOG.md](CHANGELOG.md) for verification details and version
> history.

## Install

Published form (no clone or build needed):

```sh
dsh plugin --profile web add dsh-oauth-copilot
```

Restart `dsh web`. The package's `cordis.patch.yml` (`llm-github-copilot`) is loaded from
`dsh.bundle.patch`; login requires the `authorization` service, which current `dsh-base` profiles
mount (see AGENTS.md for older/custom profiles).

Development form (from a checkout of this repo):

```sh
npm install && npm run build
dsh plugin --profile web add /path/to/dsh-oauth-copilot
```

## Use — Settings → Models card, or manual CLI

### Web UI (human path)

Open **Settings → Models** in the dsh web GUI. The **GitHub Copilot** card sits below the provider list:

1. **Connect** starts GitHub's device-code flow; **Reconnect** asks first, removes the current local
   grant, then starts a new flow. The card shows the official GitHub verification link and code; open
   the link and authorize there. **Cancel sign-in** aborts the pending attempt. Only **github.com** is
   supported; GitHub Enterprise is not, and the flow's domain prompt is always answered with an empty
   string.
2. **Disconnect** removes the local grant only (no remote revocation).
3. **Refresh account models** calls GitHub `/models` and stores the `policy=enabled` chat-model list in
   the grant (preserving classifier model IDs). The card shows which catalog models are available to
   this account. Only those can be selected or configured.
4. Check/uncheck models to narrow the picker. Unchecked models stay usable by explicit request but
   disappear from the picker; the selection is stored as a custom intersection with the account list.
   **Reset to account available list** returns to showing all account-available models.
5. Choose **Default reasoning effort** per model (the first option is "Model default (not set)", which
   stores no default) and optionally **Set as default model** (using the Host's existing default-model
   settings).
6. Preferences live in the Host settings document as volatile plugin config (`models.mode`,
   `models.selected`, `models.defaultEfforts`) and the default model in the Host's default-model config;
   they appear in the profile/home `cordis.patch.yml`, not in a plugin-specific JSON file.

The browser never receives the access or refresh token: the Host returns only connection status, grant
expiry, account model IDs, catalog metadata and sanitized errors. The card's client entry loads where the
Host exposes the Settings/Models client modules and serves the plugin settings namespace; its Host routes
and working controls require the `connection` service (without it the card shows a load error). Login
also needs the `authorization` service and the pi-ai Copilot flow. Older or headless deployments without those
services still have the CLI and the model route; opt-in tools also need `authorization`. If another
adapter already owns the `github-copilot` route, this plugin leaves it in place and the card warns
that its model-policy controls are inactive.

### Manual CLI (headless / terminal / fallback)

The web card and manual CLI are human-driven. Opt-in model tools are separate and off by default (see
below), so prompt injection in a non-official model cannot start or drop an authorization unless a
deployment explicitly enables those tools.

```sh
# The CLI ships with the npm package. Either install it globally...
npm install -g dsh-oauth-copilot
dsh-copilot-auth login          # prints device-code URL + code; authorize in the browser
# ...or run it through npx without installing anything:
npx -y dsh-oauth-copilot login

dsh-copilot-auth status         # grant expiry + available models
dsh-copilot-auth refresh        # re-fetch the account-enabled model list into the grant
dsh-copilot-auth logout         # remove the local grant
```

Only github.com is supported (GitHub Enterprise is not; see Known limitations). Tokens are never
printed; provider errors are redacted; the credential file is written atomically with 0600 perms.
Prefer one human path at a time: the CLI writes the credential record directly and does not take dsh's
cross-process write lock, while the card goes through the Host credential seam.

## Model picker notes

The picker lists pi-ai's advisory catalog (32 Copilot chat models on pi-ai 1.12.0; 34 entries including
2 classifier models), filtered by:

- the account-enabled list stored in the grant (`availableModelIds`, from the card's **Refresh account
  models**, the CLI `refresh`, or pi-ai's login-time fetch), and
- the user's selection (`models.mode = 'account'` shows all account-available models; `'custom'` shows
  the intersection of `models.selected` and the account list).

Unavailable models are hidden from the picker. Explicitly requesting a hidden model is not blocked by
the adapter (the catalog stays advisory), and may still return HTTP 400 "model not supported". A
failed, malformed or empty refresh leaves the previous account list/full advisory catalog in place;
retry refresh or reconnect. If a custom selection hides the current/default model, Host pickers may
show no current selection; the card displays a warning, and resetting to the account list (or choosing
another default) restores it.

## Opt-in model tools

Model-executable tools (`github_copilot_login` / `github_copilot_status` / `github_copilot_logout`)
are **off by default** and only register when the `authorization` service is mounted **and**
`enableModelTools: true` is set. Tool errors are redacted before they reach the model context.

```yaml
- id: llm-github-copilot
  config:
    enableModelTools: true       # opt in; default false
    loginWindowMs: 180000        # how long a login tool call waits before cancelling
    streamIdleTimeoutMs: 300000
```

## Known limitations

- **GitHub Enterprise is not supported.** The grant whitelist accepts only the official endpoint
  (`proxy.individual.githubcopilot.com`), and the card, model login tool and CLI all stay on github.com.
  This is a security decision: a forged `enterpriseUrl` would redirect pi-ai's automatic token refresh
  to an attacker server.
- **Existing adapter ownership.** If another plugin (for example an add-provider row from
  `dsh-llm-pi-ai`) already registered `github-copilot`, this plugin does not replace it. The Models
  card shows a warning and disables model filtering/default-effort controls; remove or disable the
  other provider and reload before using them.
- **Browser card availability.** The card needs the host's client module system, the Settings/Models
  client modules and the `connection` service; login also needs `authorization`. On hosts without
  these, use the CLI and model route. The card adds no standalone Settings section.
- The CLI prints zh-CN messages (bilingual PRs welcome).
- Do not run `dsh-copilot-auth login/logout` while another process is actively writing the
  credentials file; the CLI uses atomic 0600 writes but does not take dsh's cross-process write lock.
  Prefer one human path at a time.
## FAQ

- **`dsh-copilot-auth: command not found`** — install the package with npm
  (`npm install -g dsh-oauth-copilot`) or invoke `npx -y dsh-oauth-copilot login`.
- **Model request returns HTTP 400 "model not supported"** — refresh the account list from the
  Settings → Models card (or `dsh-copilot-auth refresh`), then pick a model shown as available.
- **How do I revoke access completely?** Disconnect/logout removes the local grant; on GitHub,
  Settings → Applications → revoke the Copilot authorization.
- **Where is the login button in the web UI?** In **Settings → Models**, in the GitHub Copilot card at
  the bottom. On hosts without the client UI modules or in headless deployments, use the CLI.
- **Are tokens visible to the browser?** No. The card receives only sanitized status, expiry, model
  IDs/catalog metadata and sanitized errors; the access and refresh tokens stay in the Host credential
  store. The browser card never calls `dangerouslySetInnerHTML` or Web Storage.
- **Where are model preferences stored?** In the Host settings document as volatile plugin config
  (`models.mode`, `models.selected`, `models.defaultEfforts`), shown in the profile/home
  `cordis.patch.yml`. The default model uses the Host's `agent-default-model` setting. No plugin JSON
  file is used.
- **How do I update the plugin?** `npm install -g dsh-oauth-copilot@latest && dsh plugin --profile
  web add dsh-oauth-copilot` (or bump the version in the profile package.json), then restart dsh web.

## Security posture

Security boundaries in place:

- **Grant validation** (`src/credential-store.ts`, CLI): stored payloads are schema-checked, including
  string-array checks on `availableModelIds`/`availableClassifierModelIds`; the `proxy-ep` endpoint must be
  the official host ONLY, and any non-empty `enterpriseUrl` rejects the record — closing both the
  traffic-redirection and the refresh-token exfiltration paths.
- **Host/browser boundary**: the card talks only to exact owner-only Fetch routes registered through
  `ctx.connection.fetch.register` while `connection` exists. The Host owns same-origin cookie,
  Host/Origin/Sec-Fetch and authentication checks; mutations are POST only; request bodies must be
  JSON objects (32 KiB UTF-8 limit on top of the host's buffered body cap); responses whitelist
  status/expiry/model IDs/catalog metadata/sanitized
  errors and never include access or refresh tokens. Verification links are restricted to
  `https://github.com` on both sides. The browser bundle contains no `dangerouslySetInnerHTML`, Web
  Storage, cookie or Node/Host imports; the client build asserts forbidden content and only baseline
  runtime imports (React, jsx-runtime, UI primitives).
- **Device flow**: stays on github.com; no redirect URI, no local callback port, scope fixed at
  `read:user`, one authorization attempt per key. The browser login flow answers the enterprise-domain
  prompt with an empty string. Login is single-flight with timeout/grace cancel and explicit cancel;
  pending attempts are cancelled on disconnect/disposal.
- **Settings storage**: model preferences are Schemastery volatile fields edited through
  `configForms`, with the generic auto-generated form suppressed via
  `settings.configure({ auto: false })`; the default model is saved through the Host default-model
  service. Only account-confirmed models can be selected, and per-model default efforts are validated
  against the model's supported levels in the adapter and default-model route.
- **Redaction**: provider errors are JWT/token-pattern redacted and truncated before display, log
  output, HTTP responses or model context.
- **Model-side authority**: sign-in/out tools default off; the human card and CLI need no model at all.
- Credentials are stored 0600, outside settings/describe/environment, never echoed by the CLI or sent
  to the browser.

## How it works

| Piece | File | Responsibility |
|---|---|---|
| Route | `src/adapter.ts` | Registers `github-copilot` via `PiAiAdapter`; request-level apiKey stays undefined so pi-ai's native OAuth auth takes over; applies account/user visibility filtering and per-model default effort to `listModels`/`resolveModel`/`prepareCall` |
| Account service | `src/account.ts` | Host login state machine (single-flight, timeout, cancel, sanitized notices), status without tokens, account model refresh, catalog view, default-model save |
| Browser routes | `src/routes.ts` | Owner-only exact Fetch routes for the Models card |
| Preferences | `src/config.ts` | Schemastery config with volatile `models` preferences; shared wire types in `src/protocol.ts` |
| Browser card | `src/client/` | Models footer React card, defensive response parsing, pure selection helpers, en/zh dictionaries |
| Grant bridge | `src/credential-store.ts` | Strictly validated mapping of the harness record `llm-pi-ai/github-copilot` (kind `grant`) to a pi-ai `CredentialStore` + ambient `AuthContext` |
| Manual CLI | `scripts/dsh-copilot-auth.mjs` | Human-driven device-code login/status/refresh/logout writing the same record |
| Login tools | `src/login-tool.ts` | Optional model tools driving the `ctx.authorization` flow (opt-in only) |

## Development

```sh
npm install
npm run typecheck        # Host tsc + browser client tsc
npm test                 # unit, composition, route, account, config, client helper, grant validation
npm run build            # Host tsc + client bundle (esbuild wrapper -> lib/client.js)
npm run verify:gate      # recompute the host plugin compatibility gate for the known dsh lines
npm pack --dry-run       # inspect the published file list
# The manual probes ship with the repo, not the npm tarball; scripts/dsh-copilot-auth.mjs is the shipped CLI
node scripts/smoke.mjs           # mounts the built plugin on real seams in a temp DSH_HOME
node scripts/smoke-noauth.mjs    # verifies the tree still boots without the authorization service
node scripts/verify-live.mjs     # real-grant end-to-end probe (uses the real grant; sends one tiny request)
node scripts/verify-vision.mjs   # opencode-go vision route probe (REASONING_EFFORT=low|high|max|off)
```

`npm test` covers the account service, routes, adapter policy, login tools and pure client helpers,
but not a full React render; the browser card remains on a manual browser verification path.

## Compatibility note

Peer ranges cover the published 0.1.x–0.4.x host lines and reject the 0.3.0/0.4.0 alpha lines and the
0.5.0 line. Each gated peer carries same-tuple clauses for the known published host tuples, so the host
gate and npm/pnpm peer validation agree; `npm run verify:gate` checks both readings.

## License

MIT