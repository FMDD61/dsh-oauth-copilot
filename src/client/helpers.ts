/** Pure helpers for the GitHub Copilot Models-page card. */

import type { CopilotCatalogView, CopilotConnectionView, CopilotModelPreferences, CopilotModelView } from '../protocol.js'
import type { GitHubCopilotLocaleKey } from './locales.js'

/** Effort ids offered by the host around pi-ai's thinking levels. */
export const EFFORT_LABEL_KEYS: Readonly<Record<string, GitHubCopilotLocaleKey>> = {
  off: 'effortOff',
  minimal: 'effortMinimal',
  low: 'effortLow',
  medium: 'effortMedium',
  high: 'effortHigh',
  xhigh: 'effortXhigh',
  max: 'effortMax',
}

export function formatTokens(value: number | undefined): string | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined
  if (value >= 1_000_000) {
    const millions = value / 1_000_000
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`
  }
  if (value >= 1_000) {
    const thousands = value / 1_000
    return `${Number.isInteger(thousands) ? thousands : thousands.toFixed(0)}K`
  }
  return String(value)
}

/** A model can be selected unless the account list explicitly says it is unavailable. */
export function isModelSelectable(model: CopilotModelView): boolean {
  return model.accountAvailable !== false
}

export function selectableModelIds(catalog: CopilotCatalogView): string[] {
  return catalog.models.filter(isModelSelectable).map(model => model.id)
}

/** The ids the picker would currently show for the configured preference. */
export function effectiveSelection(preferences: CopilotModelPreferences, catalog: CopilotCatalogView): string[] {
  if (preferences.mode === 'custom') return [...preferences.selected]
  return selectableModelIds(catalog)
}

/** Toggle one model, switching from account mode to an explicit custom selection. */
export function toggleModelSelection(
  preferences: CopilotModelPreferences,
  catalog: CopilotCatalogView,
  modelId: string,
  checked: boolean,
): CopilotModelPreferences {
  const model = catalog.models.find(candidate => candidate.id === modelId)
  if (model === undefined || !isModelSelectable(model)) return preferences
  const base = preferences.mode === 'custom' ? preferences.selected : selectableModelIds(catalog)
  const next = checked
    ? [...new Set([...base, modelId])]
    : base.filter(id => id !== modelId)
  if (next.length === base.length) return preferences
  return { ...preferences, mode: 'custom', selected: next }
}

export function resetSelection(preferences: CopilotModelPreferences): CopilotModelPreferences {
  return { ...preferences, mode: 'account', selected: [] }
}

export function resolveEffortLabelKey(effortId: string): GitHubCopilotLocaleKey | undefined {
  return EFFORT_LABEL_KEYS[effortId]
}

/** Whether a polled connection state means the catalog should be refetched. */
export function shouldReloadCatalog(view: CopilotConnectionView): boolean {
  return view.login?.phase === 'succeeded'
    || (view.login === null && !view.loginInFlight && view.configured)
}
