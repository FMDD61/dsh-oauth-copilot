/** Browser half: register the GitHub Copilot Models-page footer card. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings-models/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import { GITHUB_COPILOT_SETTINGS_NAMESPACE, type CopilotConfigView } from '../protocol.js'
import { GitHubCopilotCard } from './GitHubCopilotCard.js'
import { en, LOCALE_NS, zh } from './locales.js'

export const inject = ['slots', 'locale', 'configForms']

export function apply(ctx: Context): void {
  const t = ctx.locale.bind(LOCALE_NS)
  ctx.effect(() => ctx.locale.register(LOCALE_NS, { zh, en }), 'dsh-oauth-copilot: dictionaries')
  const form = ctx.configForms.get<CopilotConfigView>(GITHUB_COPILOT_SETTINGS_NAMESPACE)
  ctx.effect(() => ctx.configForms.whileServed([GITHUB_COPILOT_SETTINGS_NAMESPACE], () => {
    return ctx.slots.inject('settings.models.footer', () => ctx.slots.register({
      name: 'settings.models.footer',
      id: 'github-copilot',
      order: 100,
      label: () => t('title'),
      locale: LOCALE_NS,
      inject: () => ({ form }),
    }, GitHubCopilotCard))
  }), 'dsh-oauth-copilot: Models page card')
}
