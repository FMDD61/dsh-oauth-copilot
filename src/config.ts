/** Plugin configuration schema and live model-preference readers. */

import type { Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { CopilotModelPreferences, CopilotModelSelectionMode } from './protocol.js'

export interface Config {
  enableModelTools: boolean
  loginWindowMs: number
  streamIdleTimeoutMs: number
  models: Volatile<CopilotModelPreferences>
}

/**
 * Sign-in/out tools stay OFF by default: an untrusted model (for example a
 * prompt-injected non-official LLM) must not be able to start a device-code
 * authorization or drop the grant. The browser card and the manual CLI are
 * explicit human actions; opt into model tools only for a trusted model.
 */
export const Config = z.object({
  enableModelTools: z.boolean().default(false),
  loginWindowMs: z.number().min(1_000).max(3_600_000).default(180_000),
  streamIdleTimeoutMs: z.number().min(1_000).max(2_147_483_647).default(300_000),
  models: z.object({
    mode: z.union([z.const('account'), z.const('custom')]).default('account'),
    selected: z.array(z.string()).default([]),
    defaultEfforts: z.dict(z.string()).default({}),
  }).volatile(),
})

const EMPTY_PREFERENCES: CopilotModelPreferences = { mode: 'account', selected: [], defaultEfforts: {} }

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((item): item is string => typeof item === 'string' && item.length > 0))]
}

function effortMap(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const result: Record<string, string> = {}
  for (const [model, effort] of Object.entries(value)) {
    if (typeof effort === 'string' && effort.length > 0) result[model] = effort
  }
  return result
}

function plainPreferences(value: unknown): CopilotModelPreferences {
  if (typeof value !== 'object' || value === null) return { ...EMPTY_PREFERENCES, selected: [], defaultEfforts: {} }
  const record = value as Record<string, unknown>
  const mode: CopilotModelSelectionMode = record.mode === 'custom' ? 'custom' : 'account'
  return { mode, selected: stringList(record.selected), defaultEfforts: effortMap(record.defaultEfforts) }
}

/**
 * Read the current model preferences from the live Volatile config. Older
 * Cordis versions may hand the plugin a plain object; both shapes are handled.
 */
export function readModelPreferences(config: Partial<Config> | undefined): CopilotModelPreferences {
  const raw = config?.models as unknown
  if (raw !== undefined && typeof raw === 'object' && raw !== null && 'get' in raw) {
    const get = (raw as { get?: unknown }).get
    if (typeof get === 'function') return plainPreferences((get as () => unknown).call(raw))
  }
  return plainPreferences(raw)
}

export function defaultModelPreferences(): CopilotModelPreferences {
  return { ...EMPTY_PREFERENCES, selected: [], defaultEfforts: {} }
}
