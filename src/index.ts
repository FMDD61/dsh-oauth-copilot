import type { Context } from '@deepseek-ai/cordis'
import { CopilotAccountService } from './account.js'
import { createGitHubCopilotAdapter } from './adapter.js'
import { Config, readModelPreferences, type Config as ConfigType } from './config.js'
import { GITHUB_COPILOT_PROVIDER_ID } from './constants.js'
import type {} from './global.js'
import { registerLoginTools } from './login-tool.js'
import { registerCopilotRoutes } from './routes.js'

export { createGitHubCopilotAdapter } from './adapter.js'
export { authContextFrom, credentialStoreFrom } from './credential-store.js'
export { registerLoginTools, type LoginToolOptions } from './login-tool.js'
export { GITHUB_COPILOT_PROVIDER_ID, GITHUB_COPILOT_RECORD_KEY } from './constants.js'
export { Config }

export const name = 'llm-github-copilot'
// authorization is intentionally NOT a hard inject: dsh-base 0.1.1-rc.2 does
// not mount the dsh-authorization service, so a hard dependency would fail the
// whole plugin tree at boot. The login tools register via ctx.inject() and
// appear only when the service is actually present. Our model route registers
// when no github-copilot adapter exists; an externally registered adapter is
// left in place and the browser card reports routeOwned=false.
export const inject = ['llm', 'tools', 'credentials', 'systemPrompt']

function copilotGuidance(routeOwned: boolean): string[] {
  return [
    ...routeOwned ? [] : ['Another adapter already owns the github-copilot route; this plugin\'s model filtering and per-model default effort controls are inactive. Tell the user to remove or disable the other provider and reload before using them.'],
    'The user may ask how to use / connect GitHub Copilot in dsh. In the web GUI open Settings → Models: the GitHub Copilot card at the bottom has Connect/Disconnect, account model refresh, and per-model reasoning-effort defaults. The human completes OAuth in a browser; only github.com is supported and GitHub Enterprise is not.',
    'The manual CLI remains a fallback for terminal or headless use (run by the human): `npx -y dsh-oauth-copilot login` prints a verification URL and code; the human authorizes in the browser, and the CLI stores the grant. Use `... status` and `... logout` the same way.',
    'Only when the deployment opted into model tools (`enableModelTools: true`) may you call `github_copilot_login` / `github_copilot_status` / `github_copilot_logout`; the login tool only supports github.com. Otherwise tell the user to use the Models page card or the CLI above.',
    'The picker lists only models allowed by the account model list and the user\'s own selection. If a model is missing or unavailable, refresh the account model list from the Models page card (or run `npx -y dsh-oauth-copilot refresh`), or reconnect.',
  ]
}

const configuredSettingsOwners = new WeakSet<object>()
const routedConnections = new WeakSet<object>()
const ownedLlmRuntimes = new WeakSet<object>()

export function apply(ctx: Context, config: ConfigType): void {
  const readPreferences = () => readModelPreferences(config)
  const llm = ctx.llm
  const routeWasPresent = llm.listProviders().some(entry => entry.id === GITHUB_COPILOT_PROVIDER_ID)
  let routeOwned = routeWasPresent && ownedLlmRuntimes.has(llm)
  if (!routeWasPresent) {
    const disposeAdapter = llm.registerAdapter(
      [GITHUB_COPILOT_PROVIDER_ID],
      createGitHubCopilotAdapter(ctx, config.streamIdleTimeoutMs, readPreferences),
    )
    ownedLlmRuntimes.add(llm)
    routeOwned = true
    ctx.effect(() => () => {
      disposeAdapter()
      ownedLlmRuntimes.delete(llm)
    }, 'dsh-oauth-copilot: github-copilot route')
  }

  // Guidance is installed unconditionally so the model knows the human paths;
  // model-executable tools stay off unless explicitly enabled.
  ctx.systemPrompt.section({
    name: 'tool:github-copilot',
    order: 191,
    text: copilotGuidance(routeOwned).join('\n'),
  })

  // Preference changes update the adapter live; tell observers the model
  // catalog may have narrowed or widened.
  ctx.on('loader/volatile-update', () => {
    ctx.emit('llm/models-updated', GITHUB_COPILOT_PROVIDER_ID)
  })

  // Keep the plugin's own page (the Models footer card) the only preference
  // editor; suppress the generic auto-generated plugin form.
  ctx.inject(['settings'], (scope) => {
    const owner = ctx.fiber
    if (configuredSettingsOwners.has(owner)) return
    configuredSettingsOwners.add(owner)
    scope.effect(() => {
      const dispose = scope.settings.configure({ auto: false }, owner)
      return () => { configuredSettingsOwners.delete(owner); dispose() }
    }, 'dsh-oauth-copilot: settings page policy')
  })

  const account = new CopilotAccountService(ctx, config.loginWindowMs, { routeOwned })
  ctx.inject(['connection'], (scope) => {
    const connection = scope.connection
    if (routedConnections.has(connection)) return
    routedConnections.add(connection)
    let disposeRoutes: (() => void) | undefined
    try {
      disposeRoutes = registerCopilotRoutes({ connection, account })
    } catch (error: unknown) {
      routedConnections.delete(connection)
      ctx.logger.warn('dsh-oauth-copilot: could not register Models page routes')
      ctx.logger.warn(error)
      return
    }
    scope.effect(() => () => {
      disposeRoutes?.()
      routedConnections.delete(connection)
    }, 'dsh-oauth-copilot: Models page routes')
  })

  if (!config.enableModelTools) return

  ctx.inject(['authorization'], () => {
    const disposeTools = registerLoginTools(ctx, { loginWindowMs: config.loginWindowMs })
    if (disposeTools !== undefined) {
      ctx.effect(() => () => { disposeTools() }, 'dsh-oauth-copilot: login tools')
    }
  })
}

export default { name, inject, Config, apply }
