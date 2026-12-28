import { Context } from '@deepseek-ai/cordis'
import { githubCopilotProvider } from '@earendil-works/pi-ai/providers/github-copilot'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CopilotAccountError, CopilotAccountService } from '../src/account.js'
import { GITHUB_COPILOT_PROVIDER_ID, GITHUB_COPILOT_RECORD_KEY } from '../src/constants.js'

const RECORD_KEY = GITHUB_COPILOT_RECORD_KEY
const CHAT_MODELS = (githubCopilotProvider().getAllModels?.() ?? [])
  .filter(model => (model as { type?: string }).type !== 'classifier')
const FIRST_CHAT = CHAT_MODELS[0]!.id
const SECOND_CHAT = CHAT_MODELS[1]!.id
const CLASSIFIER = CHAT_MODELS.length > 0
  ? ((githubCopilotProvider().getAllModels?.() ?? []).find(model => (model as { type?: string }).type === 'classifier') as { id: string } | undefined)?.id ?? 'gpt-6-luna-decisions'
  : 'gpt-6-luna-decisions'

function memoryCredentials(record?: unknown) {
  const records = new Map<string, unknown>()
  if (record !== undefined) records.set(RECORD_KEY, record)
  return {
    records,
    async readRecord(key: string) { return records.get(key) as never },
    async listRecords() {
      return [...records.entries()].map(([key, value]) => ({
        key,
        kind: (value as { kind?: string }).kind ?? 'grant',
      })) as never
    },
    async modifyRecord(key: string, fn: (current: never) => Promise<unknown>) {
      const next = await fn(records.get(key) as never)
      if (next === undefined) return records.get(key) as never
      records.set(key, next)
      return next as never
    },
    async deleteRecord(key: string) { records.delete(key) },
    async resolve() { return undefined },
    async describeRecord() { return { configured: records.size > 0, writable: true } as never },
  }
}

function grant(extra: Record<string, unknown> = {}) {
  return {
    kind: 'grant',
    payload: {
      type: 'oauth',
      access: 'tid=t-1;exp=1800000;proxy-ep=proxy.individual.githubcopilot.com',
      refresh: 'github-oat-1',
      expires: 2_000_000_000_000,
      ...extra,
    },
  }
}

function fakeLlm() {
  return {
    async resolveModelInfo(_provider: string, model: string) {
      return { id: model, name: model, reasoning: { efforts: [
        { id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' },
      ] } }
    },
  }
}

function accountContext(options: {
  credentials: ReturnType<typeof memoryCredentials>
  auth?: unknown
  llm?: unknown
  defaultModel?: unknown
}) {
  const ctx = new Context()
  ctx.provide('credentials', options.credentials as never)
  if (options.auth !== undefined) ctx.provide('authorization', options.auth as never)
  if (options.llm !== undefined) ctx.provide('llm', options.llm as never)
  if (options.defaultModel !== undefined) ctx.provide('agentDefaultModel', options.defaultModel as never)
  return ctx
}

function pendingAuth() {
  let inFlight = false
  let release: ((outcome: { status: 'authorized' | 'cancelled' }) => void) | undefined
  let abort: (() => void) | undefined
  const answers: string[] = []
  let calls = 0
  const auth = {
    describe: () => ({
      key: RECORD_KEY, label: 'GitHub Copilot',
      methods: [{ id: 'oauth', label: 'OAuth' }], inFlight,
    }),
    begin: (request: {
      interaction: {
        prompt: (prompt: unknown) => Promise<string>
        notify: (notice: Record<string, unknown>) => void
      }
      signal?: AbortSignal
    }) => {
      calls += 1
      inFlight = true
      const promise = (async () => {
        answers.push(await request.interaction.prompt({ kind: 'text', message: 'GitHub Enterprise URL/domain' }))
        answers.push(await request.interaction.prompt({
          kind: 'select', message: 'Method',
          options: [{ id: 'first', label: 'First' }, { id: 'second', label: 'Second' }],
        }))
        request.interaction.notify({ message: 'Enter this code', url: 'https://github.com/login/device', code: 'ABCD-1234' })
        request.interaction.notify({ message: 'Bad URL', url: 'https://evil.example/device', code: 'XX' })
        request.interaction.notify({ message: 'WWW URL', url: 'https://www.github.com/login/device', code: 'WWW' })
        request.interaction.notify({ message: 'Port URL', url: 'https://github.com:4443/login/device', code: 'PORT' })
        request.interaction.notify({ message: 'Userinfo URL', url: 'https://user:pass@github.com/login/device', code: 'USERINFO' })
        request.interaction.notify({ message: 'Token access_token=secret' })
        return await new Promise<{ status: 'authorized' | 'cancelled' }>((resolve) => {
          release = (outcome) => { inFlight = false; resolve(outcome) }
          abort = () => { inFlight = false; resolve({ status: 'cancelled' }) }
          if (request.signal?.aborted) abort()
          else request.signal?.addEventListener('abort', abort, { once: true })
        })
      })()
      promise.catch(() => { inFlight = false })
      return promise
    },
    cancel: () => { abort?.() },
  }
  return {
    auth, answers, isReady: () => release !== undefined,
    release: (outcome: { status: 'authorized' | 'cancelled' }) => {
      if (release === undefined) throw new Error('begin has not reached the pending state')
      release(outcome)
    },
    beginCalls: () => calls,
  }
}

afterEach(() => { vi.unstubAllGlobals() })

describe('CopilotAccountService', () => {
  it('returns only whitelisted status and never credential material', async () => {
    const credentials = memoryCredentials(grant({ availableModelIds: [FIRST_CHAT] }))
    const ctx = accountContext({
      credentials, auth: { describe: () => ({ key: RECORD_KEY, label: 'GitHub Copilot', methods: [{ id: 'oauth', label: 'OAuth' }], inFlight: false }) },
    })
    const service = new CopilotAccountService(ctx, 1_000)
    const state = await service.state()
    expect(state.configured).toBe(true)
    expect(state.availableChatModelIds).toEqual([FIRST_CHAT])
    const serialized = JSON.stringify(state)
    expect(serialized).not.toContain('github-oat-1')
    expect(serialized).not.toContain('tid=t-1')
    await ctx.fiber.dispose()
  })

  it('reports an invalid stored grant without trusting it', async () => {
    const credentials = memoryCredentials({ kind: 'grant', payload: { type: 'oauth', access: 'x', refresh: 'r' } })
    const ctx = accountContext({
      credentials, auth: { describe: () => ({ key: RECORD_KEY, label: 'GitHub Copilot', methods: [{ id: 'oauth', label: 'OAuth' }], inFlight: false }) },
    })
    const service = new CopilotAccountService(ctx, 1_000)
    const state = await service.state()
    expect(state.configured).toBe(false)
    expect(state.invalidGrant).toBe(true)
    await ctx.fiber.dispose()
  })

  it('answers the enterprise prompt with empty and keeps only the whitelisted verification URL', async () => {
    const credentials = memoryCredentials()
    const pending = pendingAuth()
    const ctx = accountContext({ credentials, auth: pending.auth, llm: fakeLlm() })
    const service = new CopilotAccountService(ctx, 5_000)
    let events = 0
    ctx.on('llm/models-updated' as never, () => { events += 1 })
    const started = await service.startLogin()
    expect(started.login?.phase).toBe('pending')
    expect(pending.beginCalls()).toBe(1)
    await vi.waitFor(async () => {
      const state = await service.state()
      expect(state.login?.notices.length).toBeGreaterThanOrEqual(2)
      expect(pending.isReady()).toBe(true)
    })
    expect(pending.answers).toEqual(['', 'first'])
    const state = await service.state()
    expect(state.loginInFlight).toBe(true)
    const code = state.login?.notices.find(notice => notice.code === 'ABCD-1234')
    expect(code?.url).toBe('https://github.com/login/device')
    for (const bogus of ['WWW', 'PORT', 'USERINFO']) {
      expect(state.login?.notices.find(notice => notice.code === bogus)?.url).toBeUndefined()
    }
    expect(JSON.stringify(state)).not.toContain('evil.example')
    expect(JSON.stringify(state)).not.toContain('secret')
    const joined = JSON.stringify(state)
    expect(joined).not.toContain('github-oat-1')
    // A second start while our attempt is pending joins the attempt rather than starting another flow.
    await service.startLogin()
    expect(pending.beginCalls()).toBe(1)
    pending.release({ status: 'authorized' })
    await vi.waitFor(async () => { expect((await service.state()).login?.phase).toBe('succeeded') })
    expect(events).toBeGreaterThanOrEqual(1)
    await ctx.fiber.dispose()
  })

  it('replaces an invalid stored grant without requiring reconnect confirmation', async () => {
    const credentials = memoryCredentials({ kind: 'grant', payload: { type: 'oauth', access: 'x', refresh: 'r' } })
    const pending = pendingAuth()
    const ctx = accountContext({ credentials, auth: pending.auth, llm: fakeLlm() })
    const service = new CopilotAccountService(ctx, 5_000)
    const state = await service.startLogin()
    expect(state.login?.phase).toBe('pending')
    expect(credentials.records.size).toBe(0)
    await service.cancelLogin()
    await ctx.fiber.dispose()
  })

  it('cancels an in-flight login', async () => {
    const credentials = memoryCredentials()
    const pending = pendingAuth()
    const ctx = accountContext({ credentials, auth: pending.auth, llm: fakeLlm() })
    const service = new CopilotAccountService(ctx, 5_000)
    await service.startLogin()
    await vi.waitFor(() => { expect(pending.isReady()).toBe(true) })
    await service.cancelLogin()
    await vi.waitFor(async () => { expect((await service.state()).login?.phase).toBe('cancelled') })
    expect(credentials.records.size).toBe(0)
    await ctx.fiber.dispose()
  })

  it('expires a login on the configured window and cancels the flow', async () => {
    const credentials = memoryCredentials()
    const pending = pendingAuth()
    const ctx = accountContext({ credentials, auth: pending.auth, llm: fakeLlm() })
    const service = new CopilotAccountService(ctx, 10)
    await service.startLogin()
    await vi.waitFor(async () => { expect((await service.state()).login?.phase).toBe('expired') }, { timeout: 3_000 })
    await ctx.fiber.dispose()
  })

  it('clears a terminal login attempt when a late credential commit arrives', async () => {
    const credentials = memoryCredentials()
    const pending = pendingAuth()
    const ctx = accountContext({ credentials, auth: pending.auth, llm: fakeLlm() })
    const service = new CopilotAccountService(ctx, 5_000)
    await service.startLogin()
    await vi.waitFor(() => { expect(pending.isReady()).toBe(true) })
    await service.cancelLogin()
    await vi.waitFor(async () => { expect((await service.state()).login?.phase).toBe('cancelled') })
    const late = grant({ availableModelIds: [FIRST_CHAT] })
    credentials.records.set(RECORD_KEY, late)
    ctx.emit('credentials/record-updated' as never, RECORD_KEY as never)
    const state = await service.state()
    expect(state.configured).toBe(true)
    expect(state.login).toBeNull()
    await ctx.fiber.dispose()
  })

  it('disconnects locally and announces the model catalog change', async () => {
    const credentials = memoryCredentials(grant({ availableModelIds: [FIRST_CHAT] }))
    const ctx = accountContext({
      credentials, auth: { describe: () => ({ key: RECORD_KEY, label: 'GitHub Copilot', methods: [{ id: 'oauth', label: 'OAuth' }], inFlight: false }) },
    })
    let events = 0
    ctx.on('llm/models-updated' as never, () => { events += 1 })
    const service = new CopilotAccountService(ctx, 1_000)
    const state = await service.disconnect()
    expect(state.configured).toBe(false)
    expect(state.login).toBeNull()
    expect(credentials.records.size).toBe(0)
    expect(events).toBe(1)
    await ctx.fiber.dispose()
  })

  it('builds the catalog with account eligibility and no tokens', async () => {
    const credentials = memoryCredentials(grant({ availableModelIds: [FIRST_CHAT] }))
    const ctx = accountContext({ credentials, llm: fakeLlm() })
    const service = new CopilotAccountService(ctx, 1_000)
    const catalog = await service.modelCatalog()
    expect(catalog.models.length).toBe(CHAT_MODELS.length)
    expect(catalog.accountFilterActive).toBe(true)
    expect(catalog.availableCount).toBe(1)
    expect(catalog.models.find(model => model.id === FIRST_CHAT)?.accountAvailable).toBe(true)
    expect(catalog.models.find(model => model.id === SECOND_CHAT)?.accountAvailable).toBe(false)
    expect(JSON.stringify(catalog)).not.toContain('github-oat-1')
    await ctx.fiber.dispose()
  })

  it('reports route ownership and refuses default-model policy when another adapter owns the route', async () => {
    const saved: unknown[] = []
    const credentials = memoryCredentials(grant({ availableModelIds: [FIRST_CHAT] }))
    const defaultModel = {
      currentSelection: () => ({ provider: 'other', model: 'other' }),
      saveSelection: async (next: unknown) => { saved.push(next) },
    }
    const ctx = accountContext({ credentials, llm: fakeLlm(), defaultModel })
    const service = new CopilotAccountService(ctx, 1_000, { routeOwned: false })
    expect((await service.state()).routeOwned).toBe(false)
    await expect(service.setDefaultModel(FIRST_CHAT, 'high')).rejects.toMatchObject({ code: 'ROUTE_NOT_OWNED' })
    expect(saved).toEqual([])
    await ctx.fiber.dispose()
  })

  it('validates and saves the default model through the Host service', async () => {
    const saved: unknown[] = []
    const credentials = memoryCredentials()
    const defaultModel = {
      currentSelection: () => ({ provider: 'other', model: 'other' }),
      saveSelection: async (next: unknown) => { saved.push(next) },
    }
    const ctx = accountContext({ credentials, llm: fakeLlm(), defaultModel })
    const service = new CopilotAccountService(ctx, 1_000)
    await service.setDefaultModel(FIRST_CHAT, 'high')
    expect(saved).toEqual([{ provider: GITHUB_COPILOT_PROVIDER_ID, model: FIRST_CHAT, reasoningEffort: 'high' }])
    await expect(service.setDefaultModel(FIRST_CHAT, 'bogus')).rejects.toMatchObject({ code: 'INVALID_EFFORT' })
    await expect(service.setDefaultModel('not-a-model', undefined)).rejects.toMatchObject({ code: 'INVALID_MODEL' })
    await ctx.fiber.dispose()
  })

  it('refreshes enabled account models and preserves the classifier list', async () => {
    const credentials = memoryCredentials(grant({
      availableModelIds: ['old-model'], availableClassifierModelIds: ['existing-classifier'],
    }))
    const ctx = accountContext({ credentials, llm: fakeLlm() })
    const service = new CopilotAccountService(ctx, 1_000)
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ data: [
      { id: FIRST_CHAT, policy: { state: 'enabled' } },
      { id: SECOND_CHAT, policy: { state: 'enabled' } },
      { id: 'disabled-model', policy: { state: 'disabled' } },
    ] }), { status: 200, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)
    await service.refreshModels()
    const stored = credentials.records.get(RECORD_KEY) as { payload: Record<string, unknown> }
    expect(stored.payload.availableModelIds).toEqual([FIRST_CHAT, SECOND_CHAT])
    expect(stored.payload.availableClassifierModelIds).toEqual(['existing-classifier'])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const headers = new Headers((fetchMock.mock.calls[0]?.[1] as RequestInit).headers)
    expect(headers.get('authorization')).toBe('Bearer tid=t-1;exp=1800000;proxy-ep=proxy.individual.githubcopilot.com')
    // A response that reports classifier models updates that list too.
    const secondFetch = vi.fn(async () => new Response(JSON.stringify({ data: [
      { id: FIRST_CHAT, policy: { state: 'enabled' } },
      { id: CLASSIFIER, policy: { state: 'enabled' } },
    ] }), { status: 200, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', secondFetch)
    await service.refreshModels()
    const updated = credentials.records.get(RECORD_KEY) as { payload: Record<string, unknown> }
    expect(updated.payload.availableClassifierModelIds).toEqual([CLASSIFIER])
    await ctx.fiber.dispose()
  })

  it('leaves the grant untouched when refresh returns empty or malformed data', async () => {
    const credentials = memoryCredentials(grant({
      availableModelIds: ['old-model'], availableClassifierModelIds: ['existing-classifier'],
    }))
    const ctx = accountContext({ credentials, llm: fakeLlm() })
    const service = new CopilotAccountService(ctx, 1_000)
    const responses = [
      { data: [] },
      {},
      { data: 'not-an-array' },
      { data: [{ id: CLASSIFIER, policy: { state: 'enabled' } }] },
    ]
    for (const body of responses) {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), {
        status: 200, headers: { 'content-type': 'application/json' },
      })))
      await expect(service.refreshModels()).rejects.toMatchObject({ code: 'MODEL_REFRESH_FAILED' })
      const stored = credentials.records.get(RECORD_KEY) as { payload: Record<string, unknown> }
      expect(stored.payload.availableModelIds).toEqual(['old-model'])
      expect(stored.payload.availableClassifierModelIds).toEqual(['existing-classifier'])
    }
    await ctx.fiber.dispose()
  })

  it('fails model refresh with a redacted error on a non-2xx answer', async () => {
    const credentials = memoryCredentials(grant())
    const ctx = accountContext({ credentials, llm: fakeLlm() })
    const service = new CopilotAccountService(ctx, 1_000)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })))
    await expect(service.refreshModels()).rejects.toBeInstanceOf(CopilotAccountError)
    await expect(service.refreshModels()).rejects.toMatchObject({ code: 'MODEL_REFRESH_FAILED' })
    await ctx.fiber.dispose()
  })
})
