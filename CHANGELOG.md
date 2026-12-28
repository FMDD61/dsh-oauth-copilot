# Changelog

## 0.5.0 — 2026-12-28

dsh **0.4.0-rc.1** compatibility plus the browser UI and account-control release. Adds a
**GitHub Copilot** card to **Settings → Models** (the Models footer extension slot — no standalone
Settings section), live account/user model filtering, and per-model default reasoning effort.
Preferences move to Host settings; no plugin JSON preference store.

- **Settings → Models card** (`src/client/`): Connect/Reconnect/Disconnect, Cancel sign-in, device-code
  link/code panel with copy action, account model refresh, per-model pick and default effort, and
  `Set as default model`; Reconnect and Disconnect use confirmation dialogs. The card is registered while
  the Host serves the `llm-github-copilot` namespace, in the `settings.models.footer` list slot, with
  en/zh dictionaries.
- **Host account service** (`src/account.ts`): single-flight login over `ctx.authorization` with
  timeout + grace cancel and explicit cancel; notices sanitized and verification URLs restricted to
  `https://github.com`; the flow's enterprise-domain prompt is always answered empty; status returns
  only whitelisted fields (no access/refresh tokens); local disconnect; account model refresh
  (`/models`, `policy=enabled`, preserving/updating classifier IDs); default-model validation and save
  through `agentDefaultModel.saveSelection`.
- **Owner-only exact routes** (`src/routes.ts`): `GET state`, `GET models`, and POST
  `connect`/`cancel`/`disconnect`/`models/refresh`/`default-model` registered through
  `ctx.connection.fetch.register` only when `connection` exists. POST mutations require JSON objects
  (32 KiB cap); errors map to stable codes and redacted messages; responses are `no-store`.
- **Live picker filtering** (`src/adapter.ts`): `listModels` applies the account-enabled list from the
  validated grant (empty/missing means unconfirmed) and the user's `custom` intersection; explicit
  requests remain unblocked (advisory catalog). Per-model default effort is injected into both
  `resolveModel` and `prepareCall` model info only when the model supports it.
- **Settings-backed preferences** (`src/config.ts`, `src/index.ts`): Config migrated from Zod to
  `@deepseek-ai/schemastery`; the unused runtime `zod` dependency was removed, while route bodies use
  explicit structural checks. `models.mode`,
  `models.selected`, `models.defaultEfforts` are volatile fields read through the Host settings
  document; `settings.configure({ auto: false })` suppresses the generic generated plugin form; the card
  writes via `configForms`. The default model uses the existing `agent-default-model` config. No
  plugin-specific JSON file.
- **Browser security**: the browser never receives tokens; the client validates/whitelists verification
  URLs, has no `dangerouslySetInnerHTML`/Web Storage/cookie access, imports only React baseline + UI
  primitives at runtime, and its esbuild wrapper (`scripts/build-client.mjs`) rejects forbidden content
  or unapproved runtime imports. Grant validation now also requires string arrays for available model
  lists.
- **Client packaging**: `dsh.client` (`platform: web`, inject Settings/Models, Settings and Locale client
  packages), `exports["./client"] -> lib/client.js`, and `npm run build` now emits the lazy-CJS browser
  bundle after the Host `tsc` build. Client source is typechecked by `tsconfig.client.json`;
  `@deepseek-ai/schemastery` became a runtime dependency.
- **Fixes**: `systemPrompt.section` now receives a single string (the previous `string[]` is joined with
  newlines; `src/global.ts` matches the host's `string | ((context) => string)` type); the opt-in login
  tool names are now asserted by `tests/composition.spec.ts` and `docs/testing.md` no longer reports
  that gap. New tests cover adapter policy, account service, routes, config, notices, login-tool
  execution, client helpers, and the guidance string.
- **Review hardening**: if another adapter already owns `github-copilot`, the Host reports
  `routeOwned=false` and the card warns/disables model-policy controls instead of silently pretending
  they work; account refresh now rejects malformed/empty responses without touching the stored grant;
  login tools share notice redaction/origin filtering, report success if authorization lands in the
  timeout grace window, clear timers in `finally`, treat invalid grants as replaceable, and cancel an
  in-flight flow on logout; verification links require the exact `https://github.com` origin (no
  userinfo or non-default port); the 32 KiB request-body limit counts UTF-8 bytes and checks
  `Content-Length` first; the account service reacts to late credential commits, the card cancels
  external sign-ins, refreshes after late commits, and warns when the default model is hidden by a
  custom selection.
- **Compatibility/fallback**: UI needs Host Settings/Models client modules plus `settings`/`connection`
  seams; login also needs `authorization`. Older/headless hosts keep the model route, CLI and opt-in
  tools. The browser card's routes are not registered without a `connection` service.
- **Peer ranges now admit the 0.4.0 line.** Every gated `@deepseek-ai/dsh-*` peer ends with
  **`|| >=0.4.0-rc.1 <0.5.0-0`**; the 0.3.0 (`<0.4.0-0`) and older windows keep serving. `0.4.0-rc.1`
  and `0.4.0` pass both the host gate (`includePrerelease: true`) and plain `semver.satisfies`
  (npm/pnpm peer validation); the `0.4.0` alpha line and the whole `0.5.0` line (including `0.5.0`
  stable) are refused.
- **The peer range now carries a same-tuple clause for every published host tuple** (`0.1.5`–`0.1.7`,
  `0.2.0`–`0.2.3`, `0.3.0`, `0.4.0`), so plain peer validation no longer rejects hosts the gate
  accepts (`0.1.7-rc.2`, `0.2.0-rc.2`, `0.2.3-alpha.*`). This covers the known published hosts;
  future unlisted patch prereleases (for example `0.4.1-rc.x`) remain gate-only until a clause is
  added.
- **devDependencies track the host line**: `@deepseek-ai/dsh-*` `0.3.0-rc.4` → `0.4.0-rc.1`,
  `@deepseek-ai/cordis` `~4.2.1` → `~4.3.0`; the lockfile resolves pi-ai **1.12.0**
  (0.4.0-rc.1's `dsh-llm-pi-ai` asks `^1.11.0`; the plugin's `>=0.85.1 <2.0.0` still dedupes to
  one copy).
- **Security floor: `js-yaml` `^4.3.1` → `^4.3.3`** (CVE-2026-84375 / GHSA-2883-xcg3-v3hh fixed
  in 4.3.2; GHSA-2xrw-5p2q-h55j fixed in 4.3.3). Runtime `zod` was removed in this release (Config uses
  Schemastery); `zod` remains only transitively in the dev tree.
- **Upstream changes checked, no plugin action needed:** `dsh-llm-pi-ai` resolved profile fields
  unchanged; `PiAiAdapter`, `defineTool`, credential record format (`version: 1`, `refs`/`records`),
  `systemPrompt.section` signature and the plugin compatibility gate are compatible; the new
  `dsh-llm/types` map-declaration path is unused by this plugin; pi-ai 1.12 Copilot provider/OAuth
  shape unchanged; the Copilot advisory catalog now serves 32 chat models (34 total including 2
  classifiers; `mai-code-1.1-flash` removed). Current `dsh-base` profiles already mount
  `authorization` (since 0.3.0-rc.4); docs now say only older/custom profiles need to add it.
- **`verify:gate`** now checks both semver readings in both directions over a host list including
  `0.1.5-rc.1`, `0.1.6-alpha.2`, `0.2.0-rc.1`, `0.2.2-rc.5`, `0.2.3-alpha.4`, `0.3.0-rc.2`,
  `0.3.0-rc.5`, `0.4.0-rc.1` and `0.4.0`; refused hosts are `0.3.0-alpha.1`, `0.4.0-0`,
  `0.4.0-alpha.1`–`alpha.3`, `0.5.0-0`, `0.5.0-rc.1` and `0.5.0`.
- **Corrections:** the 0.4.0 entry below reports pi-ai 1.9.0; the committed lockfiles for 0.4.0
  and 0.4.1 actually resolved pi-ai 1.10.0. No committed lockfile in this repo resolved 1.9.0
  (`dsh-llm-pi-ai` only asked for `^1.9.0`).

**Verification for this release** — dsh **0.4.0-rc.1**, **0.3.0-rc.5** and **0.3.0-rc.4**,
Node v24.24.0 (host build/devDependency tree: pi-ai 1.12.0, cordis 4.3.0; `dsh-llm-pi-ai` 0.4.0-rc.1):

- `npm run typecheck` (Host + client), `npm run build` (Host + esbuild client wrapper), `npm test`
  (9 files / 60 tests) and `npm run verify:gate` pass; the gate verifies both semver readings for all
  supported hosts and refuses every listed bound.
- `scripts/smoke.mjs` mounts the built plugin on the 0.4.0-rc.1 seams in a temp DSH_HOME: the
  `github-copilot` route registers, the three opt-in login tools register with `enableModelTools`,
  **32** Copilot chat models resolve, and the grant record round-trips. `scripts/smoke-noauth.mjs`
  confirms the tree boots without the `authorization` service (no tools, route still present).
- A real-`@deepseek-ai/dsh-tools` probe registered all three login tools and the guidance section;
  `scripts/dsh-copilot-auth.mjs status` loads under the 0.4.0-rc.1 dependency tree.
- Real web profiles on **0.4.0-rc.1**, **0.3.0-rc.5** and **0.3.0-rc.4** served the client entry with
  the expected `settings.models.footer` registration; headless Chromium verified card rendering on all
  three. Isolated profiles with a **fake non-network grant** on 0.4.0-rc.1 and 0.3.0-rc.4 verified
  account model counts, enabling/disabling selection controls, checkbox custom selection, default-effort
  persistence, reset to the account list, default-model persistence (profile `cordis.patch.yml`),
  confirmation-dialog open/cancel, and live owner-route calls. No real GitHub login was attempted and no
  real credential was read.
- An isolated temp profile on the **0.4.0-rc.1** host earlier resolved the 0.5.0-line package and
  printed `--dump-config` exit 0 with clean stderr and the `llm-github-copilot` row present. The UI work
  was additionally exercised in linked checkouts in isolated profiles (0.4.0-rc.1, 0.3.0-rc.5,
  0.3.0-rc.4).
- `npm run pack:check` lists the expected 46 tarball files (including `lib/client.js` and
  `lib/notices.js`); `npm audit` reports 0 production vulnerabilities and 7 dev-only (5 moderate /
  2 critical in the vitest/tinypool chain, unchanged from baseline). `gitleaks` over tracked and
  untracked project files reports no leaks.
- Not run: a real human GitHub device-code sign-in or model request; live GitHub OAuth and the
  pre-existing `verify-live.mjs` remain manual human checks. The browser checks loaded cards from a
  fake grant; a full Connect → authorized → controls-enabled browser transition remains a manual check.

## 0.4.1 — 2026-12-26

Security dependency floor: `zod` ^4.4.3 → ^4.6.6 (GHSA-mrhx-c7xc-m3w5 / CVE-2023-54404, <4.6.6:
Zod can exhaust memory while validating oversized constrained collections). 将最低版本抬到修复版，
避免沿用旧 lockfile 的 4.4.3/4.6.5；依赖解析升至 4.6.7。tests/typecheck/gate 重跑见提交记录。

## 0.4.0 — 2026-12-17

dsh **0.3.0-rc.3 / 0.3.0-rc.4** compatibility (the 0.3.0 host line, alpha.1 → rc.4). One source change
(the reshaped image budget in the resolved profile) plus the peer-range, devDependency and docs
follow-up the 0.3.0 line needs.

- **The resolved-profile image budget was reshaped.** dsh 0.3.0 no longer has the config-level
  `requestImageMaxBytes` on `ResolvedPiAiProviderProfile` — the resolver maps it to
  `maxImageBytes` — and adds a required `requestImageBudgetCount` (default **20**) that divides the
  request-level `maxRequestImageBytes` into per-image shares. This plugin builds its resolved
  profile itself, so the host defaults are not applied for it: `npm run typecheck` failed at
  `src/adapter.ts` (TS2561: `requestImageMaxBytes` is not a member of
  `ResolvedPiAiProviderProfile`). The profile now sets `maxImageBytes: 1_048_576` and
  `requestImageBudgetCount: 20` (the host's own defaults; 1 MiB per image was already this
  plugin's explicit per-image cap) and drops `requestImageMaxBytes`. Additive: 0.2.x and older
  hosts ignore the extra members, and 0.3.0's resolver validation only runs for profiles the host
  resolves itself.
- **Peer ranges now admit the 0.3.0 line.** Every one of the six gated peers gained
  **`|| >=0.3.0-rc.1 <0.4.0-0`**. That clause shares the 0.3.0 tuple, so plain `semver.satisfies`
  (npm/pnpm peer validation) admits 0.3.0-rc.1 through 0.3.0 and later 0.3.x, and the host gate
  (`includePrerelease: true`) does the same. The unadapted 0.3.0 alpha line (below rc.1) and the
  whole 0.4.0 line are refused; the older lines keep their `<0.3.0-0` bound.
- **devDependencies track the host line**: `@deepseek-ai/dsh-*` `0.2.2-rc.1` → `0.3.0-rc.4`,
  `@deepseek-ai/cordis` `^4.1.0` → `~4.2.1` (what 0.3.0 ships). `@earendil-works/pi-ai`
  `>=0.85.1 <2.0.0` already admits the 1.9.0 that 0.3.0-rc.4 installs — no change needed.
- **`verify:gate`** default host list gained `0.3.0-rc.1`, `0.3.0-rc.3`, `0.3.0-rc.4`, `0.3.0`;
  the refused list is now `0.3.0-alpha.1`, `0.4.0-0`, `0.4.0-rc.1`, `0.4.0`, so both the
  lower and the upper bound are asserted.

**Verification for this release** — dsh **0.3.0-rc.3 and 0.3.0-rc.4** dependency trees, **Node
24.22.3** (`@deepseek-ai/dsh-llm-pi-ai` 0.3.0-rc.4, pi-ai 1.9.0, cordis 4.2.1):

- `npm run typecheck` and `npm run build` pass; the 14 unit/composition/grant-validation tests pass;
  `npm run verify:gate` passes all supported hosts and refuses `0.3.0-alpha.1`, `0.4.0-0`,
  `0.4.0-rc.1`, `0.4.0`.
- `scripts/smoke.mjs` mounts the built plugin on the 0.3.0 seams in a temp DSH_HOME: the
  `github-copilot` route registers, the three opt-in login tools register with `enableModelTools`,
  **28** Copilot catalog models resolve, and the grant record round-trips. `scripts/smoke-noauth.mjs`
  confirms the tree boots without the `authorization` service (no tools, route still present).
- Both smokes ran first on the 0.3.0-rc.3 dependency tree and again on **0.3.0-rc.4**
  (npm-published 2026-12-17) with the same results; rc.4 differs from rc.3 only in the Bash tool's
  `description` becoming optional — no plugin-facing seam.
- The package also loads in a real 0.3.0-rc.4 web profile alongside dsh-mcp-switch 0.10.0: a fresh
  minimal profile's `--dump-config` is exit 0 with clean stderr (the `llm-github-copilot` row is
  present), the host starts, and its client graph serves all 94 entries. No model request was made,
  so the route is verified at the seam and composition level, not by a live completion.

## 0.3.3 — 2026-11-08

dsh **0.2.2-alpha.2 / alpha.3 / 0.2.2-rc.1** compatibility. One source change (a newly required
resolved-profile field pair) plus the peer-range and devDependency follow-up the 0.2.2 line needs.

- **`maxRequestImages` / `imageOffloadCountQuantum` are now required in the resolved profile.**
  dsh 0.2.2 added a retained-image budget: `PiAiAdapter` reads both members before dispatch, and a
  request carrying more retained images than `maxRequestImages` fails with `IMAGE_OFFLOAD_REQUIRED`
  naming how many of the oldest occurrences to offload. The host applies its defaults inside
  `resolvePiAiProviderProfile`, which this plugin never goes through — it builds the profile itself —
  so `npm run typecheck` failed at `src/adapter.ts:69` (TS2739, missing `maxRequestImages`,
  `imageOffloadCountQuantum`). Both are now set to the host's own defaults (**50** and **10**).
  Additive: 0.1.x / 0.2.0 / 0.2.1 hosts ignore the extra fields.
- **Peer ranges now admit the 0.2.2 line under plain semver too.** The `|| >=0.2.1-0 <0.3.0-0`
  clause added in 0.3.2 covers the host *gate* for 0.2.2 (it evaluates with `includePrerelease:
  true`), but a plain `semver.satisfies` matches a prerelease only when some comparator shares its
  tuple — no comparator here has the `0.2.2` tuple, so npm/pnpm read every 0.2.2 prerelease as out
  of range. Each of the six peers gained **`|| >=0.2.2-0 <0.3.0-0`**. The whole 0.3.0 line is still
  refused.
- **devDependencies track the host line**: `@deepseek-ai/dsh-*` `0.2.1-rc.2` → `0.2.2-rc.1`,
  `@deepseek-ai/cordis` `^4.0.5` → `^4.1.0` (what 0.2.2 ships). `@earendil-works/pi-ai`
  `>=0.85.1 <2.0.0` already admits the 1.5.0 that 0.2.2-rc.1 installs — no change needed.
- **Verified on dsh 0.2.2-rc.1**: 14 unit tests pass, `verify:gate` passes all twelve supported
  hosts and refuses the 0.3.0 line, and a live adapter probe (`createGitHubCopilotAdapter` +
  `listModels` + `resolveModel` over the whole catalog) returns the full catalog with 0 failures.
  Also loaded and rendered in the real 0.2.2-rc.1 web profile alongside notifier 0.2.11 and
  session-id 0.4.16 (`dsh --profile web --dump-config` exit 0, clean stderr; all 76 client plugin
  modules served 200).
- `verify:gate`'s default host list gained the full 0.2.2 line: `0.2.1-rc.3/rc.4/rc.5`,
  `0.2.2-alpha.2`, `0.2.2-alpha.3`, `0.2.2-rc.1`, `0.2.2`.
## 0.3.2 — 2026-10-18

dsh **0.2.1-rc.1 / 0.2.1-rc.2** compatibility. **No source change** — every seam this plugin calls is
unchanged; the work is two dependency corrections and a packaging guard.

- **The pi-ai dependency cap was obsolete.** `dsh-llm-pi-ai` moved from pi-ai `^0.87.1`
  (dsh 0.2.0-rc.2) to **`^1.1.0`** (dsh 0.2.1-rc.2). The old `>=0.85.1 <0.88.0` cap pinned this
  plugin to a *second*, older pi-ai, and pi-ai 1.x widened `Provider<Api>` with
  `'mistral-conversations'` — so `githubCopilotProvider()` no longer satisfied the
  `ResolvedPiAiProviderProfile.piProvider` type and `npm run typecheck` failed at
  `src/adapter.ts:79` (TS2375). The range is now **`>=0.85.1 <2.0.0`**: 0.1.x and 0.2.0 hosts keep
  working, and a 0.2.1 host dedupes to a **single** pi-ai instance instead of running the provider
  object built by one copy through the adapter code of another.
- **Peer ranges now admit 0.2.1 under plain semver too.** Each gated peer ended in `<0.3.0-0` alone.
  The host gate evaluates ranges with `includePrerelease: true` and accepted every published dsh —
  but a plain `semver.satisfies` (what npm and pnpm use for peer validation) *rejects every
  prerelease host*, because a comparator's tuple must equal the version's. Every published dsh is a
  prerelease, so the plugin simultaneously declared itself compatible with all of them (gate) and
  none of them (plain). Each of the six peers gained **`|| >=0.2.1-0 <0.3.0-0`**, the same clause
  `dsh-mcp-switch` adopted in 0.7.1. `npm run verify:gate` still refuses the whole 0.3.0 line.
- **`prepublishOnly: npm run build`.** `lib/` is gitignored (it is a build artifact) yet shipped in
  the tarball, so publishing without a local build would have shipped a stale or missing `lib/`.
  The hook fails the publish when the build fails.
- `verify:gate`'s default host list gained **`0.2.1-rc.1`** and **`0.2.1-rc.2`**; the previous
  `0.2.1-alpha` entry is now the exact `0.2.1-alpha.5`.
- **Dev dependencies moved to the 0.2.1-rc.2 line** (cordis `^4.0.5`) so typecheck, build and the
  test suite exercise the 0.2.1 declarations. A stale pre-0.2.1 tree makes `npm i -D` fail with
  `ERESOLVE` against the exact-version peer closure — remove `node_modules` and `package-lock.json`
  for a fresh resolve.
- `AGENTS.md`: the install check now confirms the **version**, not just the presence — pnpm will
  not resolve a release younger than 24 hours (its default `minimumReleaseAge` gate), so a bare
  `add` silently installs an older release, while `pnpm up` (with or without `--latest`) reports
  "Already up to date" and changes nothing. Name the version to get the newest one.

## 0.3.1 — 2026-10-07

Version-adapter tightening plus public-facing docs. **No source change** — every seam this plugin
uses is unchanged.

- **The upper bound of every peer range was wrong.** The ranges ended in `<0.3.0`, which reads as
  "0.2.x only" but is not: the host evaluates peers with `includePrerelease: true`, and
  `0.3.0-rc.1` is *less than* `0.3.0`. The entire 0.3.0 prerelease line was therefore admitted — a
  dsh this package has never been tested against. All six gated peers now end in `<0.3.0-0`, the
  bound that actually excludes it.
- **`verify:gate` now checks both directions.** It also asserts that `0.3.0-0`, `0.3.0-rc.1` and
  `0.3.0` are *refused*, so the bound cannot regress unnoticed; the default host list gained
  `0.2.1-alpha`.
- **Docs.** Bilingual READMEs brought in line — English is the default, Chinese lives at
  `README_zh.md`. The compatibility note now explains the gate's `includePrerelease` semantics and
  why the upper bound is written `<0.3.0-0`. New `AGENTS.md` for an agent asked to install, sign in
  or diagnose the plugin.

## 0.3.0 — 2026-09-30

dsh 0.2.0-rc.2 compatibility. Peer ranges widened and the pi-ai dependency range
extended; **no source change was needed**.

- **Why the peer ranges changed.** The host's plugin compatibility gate
  (`@deepseek-ai/dsh-app-boot/lib/index.js`, `evaluatePluginCompatibility`) checks
  every peer named `@deepseek-ai/dsh` or prefixed `@deepseek-ai/dsh-` with
  `semver.satisfies(runtimeVersion, range, { includePrerelease: true })`. The old
  `^0.1.5-rc.1` has an upper bound of `<0.2.0`, so on dsh 0.2.0-rc.2 all six
  gated peers were incompatible and the host skipped the **whole bundle** — the
  github-copilot entry vanished from the model picker. The six peers are now
  `>=0.1.5-rc.1 <0.3.0`, which admits both the 0.1.x and the 0.2.x host lines.
  Recompute with `npm run verify:gate`.
- **Why 0.2.0-rc.2 needed no code change.** Every seam this plugin calls is
  unchanged between dsh 0.1.7-rc.2 and 0.2.0-rc.2. All `.d.ts` files of
  `dsh-attachment`, `dsh-authorization`, `dsh-credentials`, `dsh-llm` and
  `dsh-tools` are byte-identical, and `dsh-llm-pi-ai` differs only in internal
  compat-gate keys (the Mistral fields pi-ai 0.87.1 added), one replay doc
  comment, and the Anthropic replay-model retention rule — none of which this
  plugin touches. The seams actually used are all present and unchanged:
  `resolveRetryPolicy`, `PiAiAdapter` with `prepareCall`/`stream`,
  `ResolvedPiAiProviderProfile` (including the required `modelErrors` map),
  `credentialKey`/`credentialRef`/`isCredentialRefName`,
  `ctx.credentials.{readRecord,listRecords,modifyRecord,deleteRecord,describeRecord,resolve}`,
  `ctx.authorization.{begin,list,cancel}`, `defineTool`, `ctx.llm.registerAdapter`.
- **pi-ai dependency widened from `^0.85.1` to `>=0.85.1 <0.88.0`.**
  dsh-llm-pi-ai 0.2.0-rc.2 depends on pi-ai `^0.87.1` where 0.1.7-rc.2 used
  `^0.85.1`. pi-ai stays a regular dependency (not a peer) because the standalone
  `npx -y dsh-oauth-copilot login` CLI imports
  `@earendil-works/pi-ai/providers/github-copilot` outside any dsh process, with
  no host fallback. `^0.85.1` caps at `<0.86.0`, so it would have kept a second,
  stale pi-ai pinned in the profile: the github-copilot catalog gains
  `claude-opus-5.5`, `gpt-6-luna`, `gpt-6-sol` and `grok-4.7` in 0.87.1 (28 → 32
  advisory models) and moves `gpt-6-astra` to the responses protocol. No
  github-copilot model ID is removed in 0.87.1, and a mismatched pair still
  lists, resolves and streams (verified), so a stale copy degrades the picker
  rather than breaking the route.
- **Dev dependencies raised to the 0.2.0-rc.2 line** (cordis `^4.0.4`) so
  typecheck, build and the test suite exercise the new declarations.
- **`vitest` lowered from `^4.1.0` to `^3.2.0`.** npm 10.9.8 crashes
  (`Cannot read properties of null (reading 'edgesOut')`) resolving vitest 4.x
  against the 0.2.0-rc.2 packages' exact-version peer closure; vitest 3 resolves
  the same tree and runs the suite unchanged. This affects the checkout's dev
  install only — nothing in the published tarball depends on it.
- **New:** `scripts/verify-peer-gate.mjs` (`npm run verify:gate`) recomputes the
  host gate for `0.1.7-rc.2` and `0.2.0-rc.2` with the same
  `includePrerelease: true` matcher, and exits non-zero if any host is blocked.

## 0.2.0 — 2026-09-10

dsh 0.1.5-rc.1 compatibility hotfix.

- **Fixed the rc.1 catalog failure.** `ResolvedPiAiProviderProfile` now carries
  the required empty `modelErrors` map. In rc.1 `PiAiAdapter.modelOf()` reads
  `profile.modelErrors.get(model)` before dispatch, so the old profile shape
  threw `Cannot read properties of undefined (reading 'get')` and the whole
  github-copilot group disappeared from the model picker. The field is
  additive, so pre-rc.1 0.1.x hosts ignore it.
- Peer ranges raised to `^0.1.5-rc.1` (cordis `^4.0.2`); the pi-ai dependency
  is `^0.85.1`; dev dependencies are pinned to the `0.1.5-rc.1` line.
- Regression coverage: a composition test resolves every Copilot catalog model
  through `resolveModelInfo` and fails on rc.1 without the `modelErrors` member
  (14 tests total). Verified with dsh 0.1.5-rc.1 + pi-ai 0.85.1.

## 0.1.1 — 2026-08-30

Compatibility maintenance (no code change).

- Verified against **dsh 0.1.2-alpha.1**: all used seams confirmed present
  (`ctx.llm.registerAdapter`, `PiAiAdapter`, `ctx.authorization.begin/cancel/list`,
  `ctx.credentials.{readRecord,describeRecord,deleteRecord}`, `credentialRef`);
  peer ranges `^0.1.1-rc.2` cover `0.1.2-alpha.1`; typecheck/build/13 tests green.

## 0.1.0 — 2026-08-23

Initial release.

- GitHub Copilot sign-in via device-code flow, human-only CLI (`dsh-copilot-auth`)
  as the primary path; model-executable tools are opt-in (`enableModelTools`).
- `github-copilot` model route through `PiAiAdapter` with OAuth grant stored in
  harness credential records (`llm-pi-ai/github-copilot`, kind `grant`).
- Security hardening from adversarial review: official-endpoint-only grant
  validation (schema + `proxy-ep` whitelist + rejected `enterpriseUrl`, closing
  traffic-redirection and refresh-token exfiltration paths), token redaction,
  no enterprise-host device flows, tools off by default.
- Runtime fixes verified against a real account: string-content normalization
  for pi-ai Copilot headers (`prepareCall`/`stream`), account-enabled model
  list refresh (`dsh-copilot-auth refresh`, `/models policy=enabled`).
