/** Host-side GitHub Copilot account control plane used by the Models page card. */

import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type { Credential } from '@earendil-works/pi-ai'
import { githubCopilotProvider } from '@earendil-works/pi-ai/providers/github-copilot'
import type { AuthorizationInteraction, AuthorizationNotice, AuthorizationPrompt } from '@deepseek-ai/dsh-authorization'
import type {} from './global.js'
import { GITHUB_COPILOT_PROVIDER_ID, GITHUB_COPILOT_RECORD_KEY } from './constants.js'
import { credentialStoreFrom } from './credential-store.js'
import { sanitizeNotice } from './notices.js'
import type {
  CopilotCatalogView, CopilotConnectionView, CopilotLoginNoticeView, CopilotLoginPhase,
  CopilotLoginView, CopilotModelView,
} from './protocol.js'
import { safeMessage } from './redact.js'

const COPILOT_MODELS_URL = 'https://api.individual.githubcopilot.com/models'
const MAX_NOTICES = 12
const LOGIN_METHOD = 'oauth'

const EFFORT_ORDER = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const

export class CopilotAccountError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'CopilotAccountError'
  }
}

interface InternalAttempt {
  readonly id: string
  readonly startedAt: number
  readonly expiresAt: number
  phase: CopilotLoginPhase
  readonly notices: CopilotLoginNoticeView[]
  error?: string
  timedOut: boolean
}

interface CredentialSnapshot {
  configured: boolean
  invalidGrant: boolean
  expiresAt: number | null
  availableChatModelIds: string[] | null
  credential: Credential | undefined
}

function stringsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((item): item is string => typeof item === 'string' && item.length > 0))]
}

function optionalStrings(value: unknown): string[] | null {
  const strings = stringsOf(value)
  return strings.length > 0 ? strings : null
}

/** Keep GitHub Enterprise out of the flow: the domain prompt always gets an empty answer. */
function answerPrompt(prompt: AuthorizationPrompt): string {
  if (prompt.kind === 'select') return prompt.options[0]?.id ?? ''
  return ''
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export interface CopilotAccountOptions {
  /** Whether this plugin owns the github-copilot route (false when another adapter already claimed it). */
  routeOwned?: boolean
}

export class CopilotAccountService {
  private attempt: InternalAttempt | undefined
  private settle: Promise<void> | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private graceTimer: ReturnType<typeof setTimeout> | undefined
  private starting = false
  private disposed = false

  private readonly routeOwned: boolean

  constructor(
    private readonly ctx: Context,
    private readonly loginWindowMs: number,
    options: CopilotAccountOptions = {},
  ) {
    this.routeOwned = options.routeOwned !== false
    this.ctx.effect(() => () => { this.dispose() }, 'dsh-oauth-copilot: account service')
    // A withdrawn pi-ai login can finish committing after cancellation; every
    // credential write re-announces the catalog so pickers can recover.
    this.ctx.on('credentials/record-updated', (key) => {
      if (key !== GITHUB_COPILOT_RECORD_KEY) return
      if (this.attempt !== undefined && this.attempt.phase !== 'pending' && this.attempt.phase !== 'succeeded') {
        // A withdrawn login may finish committing later; drop the stale terminal view.
        this.attempt = undefined
        this.settle = undefined
        this.clearTimers()
      }
      this.notifyModelsChanged()
    })
  }

  private authorization() {
    return this.ctx.get('authorization')
  }

  private clearTimers(): void {
    if (this.timer !== undefined) { clearTimeout(this.timer); this.timer = undefined }
    if (this.graceTimer !== undefined) { clearTimeout(this.graceTimer); this.graceTimer = undefined }
  }

  private dispose(): void {
    this.disposed = true
    this.clearTimers()
    const attempt = this.attempt
    if (attempt !== undefined && attempt.phase === 'pending') {
      try { this.authorization()?.cancel(GITHUB_COPILOT_RECORD_KEY) } catch { /* disposal must not throw */ }
    }
  }

  private notifyModelsChanged(): void {
    try { this.ctx.emit('llm/models-updated', GITHUB_COPILOT_PROVIDER_ID) } catch { /* observers must not break the action */ }
  }

  private async credentialSnapshot(): Promise<CredentialSnapshot> {
    const store = credentialStoreFrom(this.ctx)
    let credential: Credential | undefined
    try { credential = await store.read(GITHUB_COPILOT_PROVIDER_ID) } catch { credential = undefined }
    let described = false
    try { described = (await this.ctx.credentials.describeRecord(GITHUB_COPILOT_RECORD_KEY))?.configured === true } catch { described = false }
    const record = credential as (Credential & {
      availableModelIds?: unknown
      availableClassifierModelIds?: unknown
      expires?: unknown
    }) | undefined
    return {
      configured: credential !== undefined,
      invalidGrant: described && credential === undefined,
      expiresAt: typeof record?.expires === 'number' ? record.expires : null,
      availableChatModelIds: optionalStrings(record?.availableModelIds),
      credential,
    }
  }

  private loginView(): CopilotLoginView | null {
    const attempt = this.attempt
    if (attempt === undefined) return null
    return {
      id: attempt.id,
      phase: attempt.phase,
      startedAt: attempt.startedAt,
      expiresAt: attempt.expiresAt,
      notices: attempt.notices.map(notice => ({ ...notice })),
      ...attempt.error === undefined ? {} : { error: attempt.error },
    }
  }

  private defaultModelView(): CopilotConnectionView['defaultModel'] {
    const service = this.ctx.get('agentDefaultModel')
    if (service === undefined) return null
    try {
      const selection = service.currentSelection()
      return {
        provider: selection.provider,
        model: selection.model,
        ...selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort },
      }
    } catch {
      return null
    }
  }

  async state(): Promise<CopilotConnectionView> {
    const snapshot = await this.credentialSnapshot()
    const auth = this.authorization()
    let flow
    try { flow = auth?.describe(GITHUB_COPILOT_RECORD_KEY) } catch { flow = undefined }
    return {
      configured: snapshot.configured,
      invalidGrant: snapshot.invalidGrant,
      expiresAt: snapshot.expiresAt,
      availableChatModelIds: snapshot.availableChatModelIds,
      login: this.loginView(),
      loginInFlight: flow?.inFlight === true,
      routeOwned: this.routeOwned,
      loginAvailable: flow !== undefined && flow.methods.some(method => method.id === LOGIN_METHOD),
      defaultModelAvailable: this.ctx.get('agentDefaultModel') !== undefined,
      defaultModel: this.defaultModelView(),
    }
  }

  private beginAttempt(auth: NonNullable<ReturnType<CopilotAccountService['authorization']>>): void {
    const startedAt = Date.now()
    const attempt: InternalAttempt = {
      id: randomUUID(),
      startedAt,
      expiresAt: startedAt + this.loginWindowMs,
      phase: 'pending',
      notices: [],
      timedOut: false,
    }
    this.attempt = attempt
    const interaction: AuthorizationInteraction = {
      notify: (notice: AuthorizationNotice): void => {
        if (this.attempt !== attempt || attempt.phase !== 'pending') return
        attempt.notices.push(sanitizeNotice(notice))
        if (attempt.notices.length > MAX_NOTICES) attempt.notices.shift()
      },
      prompt: async (prompt: AuthorizationPrompt): Promise<string> => answerPrompt(prompt),
    }
    let begin: Promise<{ status: 'authorized' | 'cancelled' }>
    try {
      begin = auth.begin({ key: GITHUB_COPILOT_RECORD_KEY, method: LOGIN_METHOD, interaction })
    } catch (error: unknown) {
      attempt.phase = 'failed'
      attempt.error = safeMessage(error)
      return
    }
    this.timer = setTimeout(() => {
      if (this.attempt !== attempt || attempt.phase !== 'pending') return
      attempt.timedOut = true
      // Give a commit that landed exactly at the window edge time to settle.
      this.graceTimer = setTimeout(() => {
        if (this.attempt !== attempt || attempt.phase !== 'pending') return
        try { auth.cancel(GITHUB_COPILOT_RECORD_KEY) } catch { /* the flow settles itself */ }
      }, 500)
    }, this.loginWindowMs)
    this.settle = begin.then(outcome => {
      if (this.attempt !== attempt) return
      this.clearTimers()
      if (outcome.status === 'authorized') {
        attempt.phase = 'succeeded'
        this.notifyModelsChanged()
      } else {
        attempt.phase = attempt.timedOut ? 'expired' : 'cancelled'
      }
    }, (error: unknown) => {
      if (this.attempt !== attempt) return
      this.clearTimers()
      attempt.phase = attempt.timedOut ? 'expired' : 'failed'
      attempt.error = safeMessage(error)
    }).catch(() => undefined)
  }

  async startLogin(options: { reconnect?: boolean } = {}): Promise<CopilotConnectionView> {
    if (this.disposed) throw new CopilotAccountError('UNAVAILABLE', '插件正在卸载。')
    if (this.starting) throw new CopilotAccountError('LOGIN_IN_PROGRESS', '登录正在启动，请稍候。')
    this.starting = true
    try {
      const auth = this.authorization()
      if (auth === undefined) {
        throw new CopilotAccountError('AUTHORIZATION_UNAVAILABLE', '登录服务不可用；请确认 dsh-authorization 与 dsh-llm-pi-ai 已加载。')
      }
      const flow = auth.describe(GITHUB_COPILOT_RECORD_KEY)
      if (flow === undefined || !flow.methods.some(method => method.id === LOGIN_METHOD)) {
        throw new CopilotAccountError('LOGIN_UNAVAILABLE', '没有可用的 GitHub Copilot 登录流程；请确认 dsh-llm-pi-ai 已加载。')
      }
      if (this.attempt?.phase === 'pending') return this.state()
      if (flow.inFlight) throw new CopilotAccountError('LOGIN_IN_PROGRESS', '已有 GitHub Copilot 登录正在进行，请先完成或取消。')
      const snapshot = await this.credentialSnapshot()
      if (snapshot.configured) {
        if (options.reconnect !== true) {
          throw new CopilotAccountError('RECONNECT_REQUIRED', '已连接；重新连接将先断开当前授权，需明确确认。')
        }
        await this.ctx.credentials.deleteRecord(GITHUB_COPILOT_RECORD_KEY)
        this.notifyModelsChanged()
      } else if (snapshot.invalidGrant) {
        // An invalid stored record is not a usable connection; replace it without asking to reconnect.
        await this.ctx.credentials.deleteRecord(GITHUB_COPILOT_RECORD_KEY)
        this.notifyModelsChanged()
      }
      this.clearTimers()
      this.beginAttempt(auth)
      return this.state()
    } finally {
      this.starting = false
    }
  }

  async cancelLogin(): Promise<CopilotConnectionView> {
    const auth = this.authorization()
    if (auth !== undefined) {
      const active = this.attempt?.phase === 'pending' || auth.describe(GITHUB_COPILOT_RECORD_KEY)?.inFlight === true
      if (active) {
        try { auth.cancel(GITHUB_COPILOT_RECORD_KEY) } catch { /* the caller only asked to stop */ }
      }
    }
    if (this.attempt?.phase === 'pending') {
      await Promise.race([this.settle ?? Promise.resolve(), delay(1_500)])
    }
    return this.state()
  }

  async disconnect(): Promise<CopilotConnectionView> {
    const auth = this.authorization()
    if (auth !== undefined) {
      const active = this.attempt?.phase === 'pending' || auth.describe(GITHUB_COPILOT_RECORD_KEY)?.inFlight === true
      if (active) {
        try { auth.cancel(GITHUB_COPILOT_RECORD_KEY) } catch { /* best effort */ }
      }
    }
    if (this.attempt?.phase === 'pending') {
      await Promise.race([this.settle ?? Promise.resolve(), delay(1_500)])
    }
    this.clearTimers()
    if (this.attempt !== undefined && this.attempt.phase === 'pending') {
      this.attempt.phase = 'cancelled'
    }
    await this.ctx.credentials.deleteRecord(GITHUB_COPILOT_RECORD_KEY)
    this.attempt = undefined
    this.settle = undefined
    this.notifyModelsChanged()
    return this.state()
  }

  private modelEfforts(model: { reasoning?: unknown; thinkingLevelMap?: Record<string, unknown> }): { id: string; name: string }[] {
    if (model.reasoning !== true) return []
    return EFFORT_ORDER.flatMap((level) => {
      const mapped = model.thinkingLevelMap?.[level]
      if (mapped === null) return []
      if ((level === 'xhigh' || level === 'max') && mapped === undefined) return []
      return [{ id: level, name: `${level.charAt(0).toUpperCase()}${level.slice(1)}` }]
    })
  }

  async modelCatalog(): Promise<CopilotCatalogView> {
    const snapshot = await this.credentialSnapshot()
    const available = snapshot.availableChatModelIds === null
      ? null
      : new Set(snapshot.availableChatModelIds)
    const provider = githubCopilotProvider()
    const raw = (provider.getAllModels?.() ?? []) as unknown as readonly (Record<string, unknown> & { id: string; type?: string })[]
    const chat = raw.filter(model => model.type !== 'classifier')
    const models: CopilotModelView[] = []
    for (const model of chat) {
      let info: {
        name?: string
        context?: { contextWindow?: number }
        reasoning?: { efforts?: readonly { id: string; name?: string }[] }
      } | undefined
      try { info = await this.ctx.llm.resolveModelInfo(GITHUB_COPILOT_PROVIDER_ID, model.id) } catch { info = undefined }
      const fallback = this.modelEfforts(model as unknown as { reasoning?: unknown; thinkingLevelMap?: Record<string, unknown> })
      const efforts = info?.reasoning?.efforts !== undefined
        ? info.reasoning.efforts.map(effort => ({ id: effort.id, name: typeof effort.name === 'string' ? effort.name : effort.id }))
        : fallback
      models.push({
        id: model.id,
        name: typeof info?.name === 'string' && info.name.length > 0 ? info.name : (typeof model.name === 'string' ? model.name : model.id),
        ...typeof model.contextWindow === 'number' ? { contextWindow: model.contextWindow } : {},
        ...typeof model.maxTokens === 'number' ? { maxTokens: model.maxTokens } : {},
        input: Array.isArray(model.input) ? model.input.filter((entry): entry is string => typeof entry === 'string') : [],
        efforts,
        ...available === null ? { accountAvailable: null } : { accountAvailable: available.has(model.id) },
      })
    }
    return {
      models,
      accountFilterActive: available !== null,
      catalogCount: chat.length,
      availableCount: available === null ? null : models.filter(model => model.accountAvailable === true).length,
    }
  }

  async refreshModels(): Promise<void> {
    const snapshot = await this.credentialSnapshot()
    const credential = snapshot.credential as (Credential & { access?: unknown }) | undefined
    if (credential === undefined || typeof credential.access !== 'string' || credential.access.length === 0) {
      throw new CopilotAccountError('NOT_CONNECTED', '尚未连接 GitHub Copilot。')
    }
    let response: Response
    try {
      response = await fetch(COPILOT_MODELS_URL, {
        headers: {
          Authorization: `Bearer ${credential.access}`,
          'User-Agent': 'GitHubCopilotChat/0.35.0',
          'Editor-Version': 'vscode/1.107.0',
          'Editor-Plugin-Version': 'copilot-chat/0.35.0',
          'Copilot-Integration-Id': 'vscode-chat',
        },
        signal: AbortSignal.timeout(10_000),
      })
    } catch (error: unknown) {
      throw new CopilotAccountError('MODEL_REFRESH_FAILED', `模型清单拉取失败：${safeMessage(error)}`)
    }
    if (!response.ok) {
      throw new CopilotAccountError('MODEL_REFRESH_FAILED', `模型清单拉取失败（HTTP ${response.status}）。请重新连接后重试。`)
    }
    let body: unknown
    try { body = await response.json() } catch { body = undefined }
    const data = typeof body === 'object' && body !== null && Array.isArray((body as { data?: unknown }).data)
      ? (body as { data: unknown[] }).data
      : undefined
    if (data === undefined) {
      throw new CopilotAccountError('MODEL_REFRESH_FAILED', '模型清单响应格式异常，未修改本地授权。')
    }
    const enabled = new Set<string>()
    for (const entry of data) {
      if (typeof entry !== 'object' || entry === null) continue
      const row = entry as { id?: unknown; policy?: { state?: unknown } }
      if (typeof row.id === 'string' && row.id.length > 0 && row.policy?.state === 'enabled') enabled.add(row.id)
    }
    const allModels = (githubCopilotProvider().getAllModels?.() ?? []) as unknown as readonly (Record<string, unknown> & { id: string; type?: string })[]
    const classifierIds = new Set(allModels.filter(model => model.type === 'classifier').map(model => model.id))
    const chatIds = [...enabled].filter(id => !classifierIds.has(id))
    if (chatIds.length === 0) {
      throw new CopilotAccountError('MODEL_REFRESH_FAILED', '未找到账号可用的模型，未修改本地授权。')
    }
    const fetchedClassifiers = [...enabled].filter(id => classifierIds.has(id))
    const store = credentialStoreFrom(this.ctx)
    await store.modify(GITHUB_COPILOT_PROVIDER_ID, async current => {
      if (current === undefined) throw new CopilotAccountError('NOT_CONNECTED', '尚未连接 GitHub Copilot。')
      const existing = current as Credential & { availableClassifierModelIds?: unknown }
      const classifiers = fetchedClassifiers.length > 0
        ? fetchedClassifiers
        : stringsOf(existing.availableClassifierModelIds)
      return {
        ...current,
        availableModelIds: chatIds,
        ...classifiers.length === 0 ? {} : { availableClassifierModelIds: classifiers },
      } as Credential & { availableClassifierModelIds?: string[] }
    })
    this.notifyModelsChanged()
  }

  async setDefaultModel(model: string, reasoningEffort?: string): Promise<CopilotConnectionView> {
    if (!this.routeOwned) {
      throw new CopilotAccountError('ROUTE_NOT_OWNED', '当前 github-copilot 模型路由由其他适配器提供，无法应用本插件的默认模型策略。')
    }
    if (typeof model !== 'string' || model.length === 0) {
      throw new CopilotAccountError('INVALID_REQUEST', '需要指定模型。')
    }
    const catalog = await this.modelCatalog()
    const choice = catalog.models.find(candidate => candidate.id === model)
    if (choice === undefined) throw new CopilotAccountError('INVALID_MODEL', '模型不在 GitHub Copilot 目录中。')
    if (choice.accountAvailable === false) throw new CopilotAccountError('MODEL_UNAVAILABLE', '当前 GitHub 账号不可用该模型。')
    if (reasoningEffort !== undefined && !choice.efforts.some(effort => effort.id === reasoningEffort)) {
      throw new CopilotAccountError('INVALID_EFFORT', '该模型不支持所选思考强度档位。')
    }
    const service = this.ctx.get('agentDefaultModel')
    if (service === undefined) throw new CopilotAccountError('DEFAULT_MODEL_UNAVAILABLE', '宿主未提供默认模型设置服务。')
    await service.saveSelection({
      provider: GITHUB_COPILOT_PROVIDER_ID,
      model,
      ...reasoningEffort === undefined ? {} : { reasoningEffort },
    })
    return this.state()
  }
}
