/** Wire shapes shared by the Host routes and the browser half of the plugin. */

/** Provider route id shared by the Host and the browser card. */
export const COPILOT_PROVIDER_ID = 'github-copilot'

/** Profile entry id (and therefore the settings namespace) of this plugin. */
export const GITHUB_COPILOT_SETTINGS_NAMESPACE = 'llm-github-copilot'

/** Exact, same-origin Host routes; the client calls them relative to the document base. */
export const GITHUB_COPILOT_API_ROUTES = {
  state: '/api/github-copilot/state',
  connect: '/api/github-copilot/connect',
  cancel: '/api/github-copilot/cancel',
  disconnect: '/api/github-copilot/disconnect',
  models: '/api/github-copilot/models',
  refresh: '/api/github-copilot/models/refresh',
  defaultModel: '/api/github-copilot/default-model',
} as const

export type CopilotModelSelectionMode = 'account' | 'custom'

/** Volatile model preferences saved through the Host settings document. */
export interface CopilotModelPreferences {
  mode: CopilotModelSelectionMode
  selected: string[]
  defaultEfforts: Record<string, string>
}

/** The subset of this plugin's Config the browser settings form reads and writes. */
export interface CopilotConfigView {
  models?: CopilotModelPreferences
}

export type CopilotLoginPhase = 'pending' | 'succeeded' | 'failed' | 'cancelled' | 'expired'

/** One sanitized notice from the authorization flow. */
export interface CopilotLoginNoticeView {
  message: string
  url?: string
  code?: string
}

/** One login attempt as the browser may see it. Never carries a token. */
export interface CopilotLoginView {
  id: string
  phase: CopilotLoginPhase
  startedAt: number
  expiresAt: number
  notices: readonly CopilotLoginNoticeView[]
  error?: string
}

/** Connection and authorization status, with no credential material. */
export interface CopilotConnectionView {
  configured: boolean
  /** A stored record exists but failed grant validation. */
  invalidGrant: boolean
  expiresAt: number | null
  availableChatModelIds: readonly string[] | null
  login: CopilotLoginView | null
  loginInFlight: boolean
  loginAvailable: boolean
  /** False when another adapter already owns the github-copilot route. */
  routeOwned: boolean
  defaultModelAvailable: boolean
  defaultModel: { provider: string; model: string; reasoningEffort?: string } | null
}

/** One model's safe catalog metadata for the Models page card. */
export interface CopilotModelView {
  id: string
  name: string
  contextWindow?: number
  maxTokens?: number
  input: readonly string[]
  efforts: readonly { id: string; name: string }[]
  defaultEffort?: string
  /** `null` when the account has no confirmed model list yet. */
  accountAvailable: boolean | null
}

export interface CopilotCatalogView {
  models: readonly CopilotModelView[]
  accountFilterActive: boolean
  catalogCount: number
  availableCount: number | null
}

export interface CopilotApiErrorBody {
  ok: false
  error: { code: string; message: string }
}

export interface CopilotStatePayload {
  ok: true
  state: CopilotConnectionView
}

export interface CopilotCatalogPayload {
  ok: true
  catalog: CopilotCatalogView
}

export interface CopilotRefreshPayload {
  ok: true
  state: CopilotConnectionView
  catalog: CopilotCatalogView
}

export type CopilotApiResponse<T> = T | CopilotApiErrorBody
