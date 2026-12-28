# AGENTS.md — installing dsh-oauth-copilot

Instructions for an AI agent asked to install, enable or diagnose this plugin in a DeepSeek Harness
(dsh) deployment. Written to be followed mechanically. If a step fails, stop and report — do not
improvise around it.

## 0. Preconditions

```sh
dsh --version      # tested against 0.4.0-rc.1; peer ranges cover 0.1.5-rc.1 through 0.4.x
node --version     # ^22.19.0 || >=24.0.0 (dsh 0.4.0 line requires ^24.22.3 || >=26.13.1)
```

Find the target profile: `<DSH_HOME>/profiles/<name>/` (usually `~/.dsh/profiles/`). Ask the user
which profile if it is not obvious.

## 1. Install

```sh
dsh plugin --profile <profile> add dsh-oauth-copilot        # from npm
# or, from a checkout:
npm install && npm run build
dsh plugin --profile <profile> add /path/to/dsh-oauth-copilot
```

**Installing enables it.** Unlike some plugins, this one's bundle patch (`llm-github-copilot`) is an
active insert, not a `disabled: true` row. Restart dsh afterwards. The browser Models card ships in
the same package as a client plugin (`exports["./client"]`, `dsh.client`); it appears only on hosts
that load the client module system and the Settings/Models client packages.

Confirm it landed in **both** places:

```sh
grep -A4 '"bundles"' <DSH_HOME>/profiles/<profile>/package.json
grep dsh-oauth-copilot <DSH_HOME>/profiles/<profile>/package.json
```

If it is in `dependencies` but not in `bundles`, the install half-failed — remove and add it again.

Confirm the **version**, not just the presence. pnpm will not resolve a release that is less than
**24 hours** old (its default `minimumReleaseAge` supply-chain gate), so a bare `add` silently
installs an older release than the one on the registry:

```sh
npm view dsh-oauth-copilot version
node -p "require('<DSH_HOME>/profiles/<profile>/node_modules/dsh-oauth-copilot/package.json').version"
```

Name the version to install the newest release (or to pin one):
`dsh plugin --profile <profile> add dsh-oauth-copilot@<version>`. A version added to the profile's
`minimumReleaseAgeExclude` is exempt as well. `pnpm up` — with or without `--latest` — reports
"Already up to date" and changes nothing.

## 2. Make sure the authorization service is mounted

The model route activates on its own, but the **login machinery** (the Models card's Connect flow and
the opt-in login tools) needs the `authorization` service; the Models card also needs the Host
`connection` service and the client UI modules. Current `dsh-base` profiles mount these by default;
only older or custom profiles that omit them need this row added to the profile's `cordis.patch.yml`:

```yaml
- insert:
    - id: authorization
      name: '@deepseek-ai/dsh-authorization'
```

A missing service must never take the whole plugin tree down, but login will not work without it.

## 3. Sign-in is a HUMAN-ONLY step — do not attempt it yourself

In the web GUI, ask the user to open **Settings → Models** and use the **GitHub Copilot** card at the
bottom:

- **Connect** (or **Reconnect**, which confirms first and removes the current local grant) starts a
  device-code flow. The card shows an official GitHub verification link and code; the human opens the
  link and authorizes there.
- **Cancel sign-in** aborts a pending attempt; **Disconnect** removes the local grant only (no remote
  revocation).
- **Refresh account models** stores the account-enabled list in the grant. Model checkboxes and
  per-model default effort controls are offered only for models confirmed available to the account.
- Only **github.com** is supported. GitHub Enterprise is not; the flow's domain prompt is fixed to an
  empty answer.

The card is entirely human-driven: never call sign-in tools or try to complete a device-code flow on the
user's behalf, and never read, print, copy or transmit the credential file or any token. The browser
never receives access/refresh tokens; it only sees status, expiry, model IDs and sanitized errors.

For headless/terminal environments, or if the host does not show the Models card, ask the user to run
the manual CLI (also human-only):

```sh
npx -y dsh-oauth-copilot login      # prints a device-code URL + code; the human authorizes in a browser
npx -y dsh-oauth-copilot status     # grant expiry + available models
npx -y dsh-oauth-copilot refresh    # re-fetch the account-enabled model list into the grant
npx -y dsh-oauth-copilot logout     # remove the local grant
```

**Ask the user to run it and to paste back only the command's non-sensitive output.** Prefer one human
path at a time: the CLI writes the credential file directly with atomic 0600 writes and does not hold
dsh's cross-process write lock, while the card uses the Host credential seam.

## 4. Verify

```sh
npx -y dsh-oauth-copilot status     # expect a valid grant and a non-empty model list
```

Or ask the user whether the **Settings → Models** card shows **Connected**, a future expiry time, and
the account model count. Then, in the model picker of a **new** session, the `github-copilot` provider
should be listed. Only models available to the account (and, if customized, selected in the card) will
appear; hidden models can still be requested explicitly.

## Pitfalls

**A peer-range mismatch silently removes the whole bundle.** If any gated `@deepseek-ai/dsh-*` peer
is outside the running dsh version, dsh skips the bundle and the `github-copilot` entry disappears
from the picker without an error dialog. Before publishing, run `npm run verify:gate` to check the
host gate and plain npm/pnpm peer validation against the known host tuples.

**"model not supported" (HTTP 400) is not a plugin failure.** The picker filters the advisory pi-ai
catalog by the account-enabled list and the user's selection, but explicit requests are not blocked.
If a model is missing or fails, ask the user to click **Refresh account models** in the Models card (or
run `npx -y dsh-oauth-copilot refresh`) to store the account-enabled list (`policy=enabled`) into the
grant, then pick again.

**An existing `github-copilot` adapter wins.** If another plugin (for example `dsh-llm-pi-ai`'s
add-provider row) registered `github-copilot` first, this plugin leaves it in place. The Models card
shows a route-ownership warning and disables its model filtering/default-effort controls. Ask the user
to remove or disable the other provider, then reload; do not claim the plugin's model policy is active.

**A missing `authorization` service breaks card/tool login but not the model route or CLI.** If the
card shows login unavailable or the picker shows the provider while `login` fails, check step 2.
The CLI does not use `ctx.authorization`.

**The Models card is missing.** The card registers when the host loads this package's client bundle,
the Settings/Models client packages and serves the plugin settings namespace; its Host routes and
working controls require the Host `connection` service (without it the card shows a load error). Check
that the profile is on a host line with that UI (0.3.0-rc.4 and 0.4.0-rc.1 verified), restart after
install, and inspect the browser console/network for the client bundle. On older or headless hosts use
the CLI and the model route; do not add a standalone settings section or fake UI.

## Uninstall

```sh
dsh plugin --profile <profile> remove dsh-oauth-copilot
npx -y dsh-oauth-copilot logout
```
