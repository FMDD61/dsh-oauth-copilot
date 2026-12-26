# Changelog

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
