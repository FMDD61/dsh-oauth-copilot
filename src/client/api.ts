/** Same-origin browser client for the Host routes, with defensive response parsing. */

import {
  GITHUB_COPILOT_API_ROUTES,
  type CopilotCatalogView, type CopilotConnectionView, type CopilotLoginNoticeView,
  type CopilotLoginPhase, type CopilotLoginView, type CopilotModelView,
} from '../protocol.js'

export class CopilotApiError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'CopilotApiError'
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function text(value: unknown): string {
  if (typeof value !== 'string') throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  return value
}

function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  return value
}

function numberOrNull(value: unknown): number | null {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  return value
}

function stringArrayOrNull(value: unknown): string[] | null {
  if (value === null) return null
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string')) {
    throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  }
  return value
}

function allowedVerificationUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value === '') return undefined
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:') return undefined
    if (url.origin !== 'https://github.com') return undefined
    if (url.username !== '' || url.password !== '') return undefined
    return url.href
  } catch {
    return undefined
  }
}

function parseNotice(value: unknown): CopilotLoginNoticeView {
  const source = record(value)
  if (source === undefined) throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  const message = text(source.message)
  const url = allowedVerificationUrl(source.url)
  const code = typeof source.code === 'string' && source.code.length > 0 && source.code.length <= 64 ? source.code : undefined
  return {
    message,
    ...url === undefined ? {} : { url },
    ...code === undefined ? {} : { code },
  }
}

const LOGIN_PHASES: readonly CopilotLoginPhase[] = ['pending', 'succeeded', 'failed', 'cancelled', 'expired']

function parseLogin(value: unknown): CopilotLoginView | null {
  if (value === null) return null
  const source = record(value)
  if (source === undefined) throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  if (typeof source.phase !== 'string' || !(LOGIN_PHASES as readonly string[]).includes(source.phase)) {
    throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  }
  if (typeof source.startedAt !== 'number' || typeof source.expiresAt !== 'number') {
    throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  }
  if (!Array.isArray(source.notices)) throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  const error = source.error === undefined ? undefined : text(source.error)
  return {
    id: text(source.id),
    phase: source.phase as CopilotLoginPhase,
    startedAt: source.startedAt,
    expiresAt: source.expiresAt,
    notices: source.notices.map(parseNotice),
    ...error === undefined ? {} : { error },
  }
}

function parseDefaultModel(value: unknown): CopilotConnectionView['defaultModel'] {
  if (value === null) return null
  const source = record(value)
  if (source === undefined) throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  const reasoningEffort = source.reasoningEffort === undefined ? undefined : text(source.reasoningEffort)
  return {
    provider: text(source.provider),
    model: text(source.model),
    ...reasoningEffort === undefined ? {} : { reasoningEffort },
  }
}

export function parseConnectionState(value: unknown): CopilotConnectionView {
  const source = record(value)
  if (source === undefined) throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  return {
    configured: boolean(source.configured),
    invalidGrant: boolean(source.invalidGrant),
    expiresAt: numberOrNull(source.expiresAt),
    availableChatModelIds: stringArrayOrNull(source.availableChatModelIds),
    login: parseLogin(source.login),
    loginInFlight: boolean(source.loginInFlight),
    loginAvailable: boolean(source.loginAvailable),
    routeOwned: boolean(source.routeOwned),
    defaultModelAvailable: boolean(source.defaultModelAvailable),
    defaultModel: parseDefaultModel(source.defaultModel),
  }
}
function parseModel(value: unknown): CopilotModelView {
  const source = record(value)
  if (source === undefined) throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  if (!Array.isArray(source.input) || !source.input.every(input => typeof input === 'string')) {
    throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  }
  if (!Array.isArray(source.efforts)) throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  const efforts = source.efforts.map((entry) => {
    const effort = record(entry)
    if (effort === undefined) throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
    return { id: text(effort.id), name: text(effort.name) }
  })
  const contextWindow = source.contextWindow === undefined ? undefined : numberOrNull(source.contextWindow)
  const maxTokens = source.maxTokens === undefined ? undefined : numberOrNull(source.maxTokens)
  const defaultEffort = source.defaultEffort === undefined ? undefined : text(source.defaultEffort)
  if (contextWindow === null || maxTokens === null) throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  if (source.accountAvailable !== null && typeof source.accountAvailable !== 'boolean') {
    throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  }
  return {
    id: text(source.id),
    name: text(source.name),
    ...contextWindow === undefined ? {} : { contextWindow },
    ...maxTokens === undefined ? {} : { maxTokens },
    input: source.input,
    efforts,
    ...defaultEffort === undefined ? {} : { defaultEffort },
    accountAvailable: source.accountAvailable as boolean | null,
  }
}

export function parseCatalog(value: unknown): CopilotCatalogView {
  const source = record(value)
  if (source === undefined) throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  if (!Array.isArray(source.models)) throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  if (typeof source.catalogCount !== 'number') throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  const availableCount = source.availableCount === null ? null : source.availableCount
  if (availableCount !== null && typeof availableCount !== 'number') throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unrecognized data.')
  return {
    models: source.models.map(parseModel),
    accountFilterActive: boolean(source.accountFilterActive),
    catalogCount: source.catalogCount,
    availableCount,
  }
}

async function readEnvelope(route: string, init: { method: 'GET' | 'POST' }, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await fetch(route.slice(1), {
      method: init.method,
      credentials: 'same-origin',
      headers: init.method === 'POST'
        ? { accept: 'application/json', 'content-type': 'application/json' }
        : { accept: 'application/json' },
      ...init.method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {},
    })
  } catch {
    throw new CopilotApiError('NETWORK', 'Could not reach the local dsh service.')
  }
  let value: unknown
  try { value = await response.json() } catch {
    throw new CopilotApiError('BAD_RESPONSE', 'The Host returned unparseable data.')
  }
  const envelope = record(value)
  if (!response.ok || envelope === undefined || envelope.ok !== true) {
    const error = envelope !== undefined ? record(envelope.error) : undefined
    const code = typeof error?.code === 'string' ? error.code : 'REQUEST_FAILED'
    const message = typeof error?.message === 'string' ? error.message : 'The action failed. Try again shortly.'
    throw new CopilotApiError(code, message)
  }
  return envelope
}

function stateFrom(envelope: Record<string, unknown>): CopilotConnectionView {
  return parseConnectionState(envelope.state)
}

function catalogFrom(envelope: Record<string, unknown>): CopilotCatalogView {
  return parseCatalog(envelope.catalog)
}

export const copilotApi = {
  async state(): Promise<CopilotConnectionView> {
    return stateFrom(await readEnvelope(GITHUB_COPILOT_API_ROUTES.state, { method: 'GET' }))
  },
  async catalog(): Promise<CopilotCatalogView> {
    return catalogFrom(await readEnvelope(GITHUB_COPILOT_API_ROUTES.models, { method: 'GET' }))
  },
  async connect(reconnect: boolean): Promise<CopilotConnectionView> {
    return stateFrom(await readEnvelope(GITHUB_COPILOT_API_ROUTES.connect, { method: 'POST' }, reconnect ? { reconnect: true } : {}))
  },
  async cancelLogin(): Promise<CopilotConnectionView> {
    return stateFrom(await readEnvelope(GITHUB_COPILOT_API_ROUTES.cancel, { method: 'POST' }))
  },
  async disconnect(): Promise<CopilotConnectionView> {
    return stateFrom(await readEnvelope(GITHUB_COPILOT_API_ROUTES.disconnect, { method: 'POST' }))
  },
  async refreshModels(): Promise<{ state: CopilotConnectionView; catalog: CopilotCatalogView }> {
    const envelope = await readEnvelope(GITHUB_COPILOT_API_ROUTES.refresh, { method: 'POST' })
    return { state: stateFrom(envelope), catalog: catalogFrom(envelope) }
  },
  async defaultModel(model: string, reasoningEffort?: string): Promise<CopilotConnectionView> {
    const body: Record<string, unknown> = { model }
    if (reasoningEffort !== undefined) body.reasoningEffort = reasoningEffort
    return stateFrom(await readEnvelope(GITHUB_COPILOT_API_ROUTES.defaultModel, { method: 'POST' }, body))
  },
}
