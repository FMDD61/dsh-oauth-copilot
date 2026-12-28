import { describe, expect, it, vi } from 'vitest'
import { CopilotAccountError, type CopilotAccountService } from '../src/account.js'
import { GITHUB_COPILOT_API_ROUTES } from '../src/protocol.js'
import { registerCopilotRoutes } from '../src/routes.js'

interface Route {
  path: string
  methods: readonly string[]
  requestBody: string
  fetch: (request: Request) => Promise<Response>
}

function routeHarness(account: unknown) {
  const routes = new Map<string, Route>()
  const disposed: string[] = []
  const connection = {
    fetch: {
      register(route: Route) {
        if (routes.has(route.path)) throw new Error(`duplicate route ${route.path}`)
        routes.set(route.path, route)
        return async () => { disposed.push(route.path); routes.delete(route.path) }
      },
    },
  }
  const dispose = registerCopilotRoutes({ connection, account: account as CopilotAccountService })
  return { routes, connection, dispose, disposed }
}

function fakeAccount(overrides: Record<string, unknown> = {}) {
  const state = { configured: true }
  const catalog = { models: [] }
  const calls: Record<string, unknown[]> = { startLogin: [], setDefaultModel: [] }
  const account = {
    state: vi.fn(async () => state),
    modelCatalog: vi.fn(async () => catalog),
    startLogin: vi.fn(async (options: unknown) => { calls.startLogin!.push(options); return state }),
    cancelLogin: vi.fn(async () => state),
    disconnect: vi.fn(async () => state),
    refreshModels: vi.fn(async () => undefined),
    setDefaultModel: vi.fn(async (model: string, effort: string | undefined) => {
      calls.setDefaultModel!.push({ model, effort }); return state
    }),
    ...overrides,
  }
  return { account, state, catalog, calls }
}

function post(path: string, body: unknown = {}, headers: Record<string, string> = { 'content-type': 'application/json' }) {
  return new Request(`https://dsh.example${path}`, {
    method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('GitHub Copilot Host routes', () => {
  it('registers all owner routes and disposes them', () => {
    const { account } = fakeAccount()
    const harness = routeHarness(account)
    expect([...harness.routes.keys()].sort()).toEqual(Object.values(GITHUB_COPILOT_API_ROUTES).sort())
    expect(harness.routes.get(GITHUB_COPILOT_API_ROUTES.state)?.methods).toEqual(['GET'])
    expect(harness.routes.get(GITHUB_COPILOT_API_ROUTES.models)?.methods).toEqual(['GET'])
    for (const proxy of [harness.routes.get(GITHUB_COPILOT_API_ROUTES.connect), harness.routes.get(GITHUB_COPILOT_API_ROUTES.cancel), harness.routes.get(GITHUB_COPILOT_API_ROUTES.disconnect), harness.routes.get(GITHUB_COPILOT_API_ROUTES.refresh), harness.routes.get(GITHUB_COPILOT_API_ROUTES.defaultModel)]) {
      expect(proxy?.methods).toEqual(['POST'])
      expect(proxy?.requestBody).toBe('buffered')
    }
    harness.dispose()
    expect(harness.disposed.sort()).toEqual(Object.values(GITHUB_COPILOT_API_ROUTES).sort())
    expect(harness.routes.size).toBe(0)
  })

  it('answers state as no-store JSON without gathering credentials', async () => {
    const { account, state } = fakeAccount()
    const harness = routeHarness(account)
    const response = await harness.routes.get(GITHUB_COPILOT_API_ROUTES.state)!.fetch(
      new Request('https://dsh.example/api/github-copilot/state'),
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(await response.json()).toEqual({ ok: true, state })
    expect(account.state).toHaveBeenCalledTimes(1)
  })

  it('starts login with the explicit reconnect confirmation and validates JSON bodies', async () => {
    const { account, calls } = fakeAccount()
    const harness = routeHarness(account)
    const connect = harness.routes.get(GITHUB_COPILOT_API_ROUTES.connect)!
    const plain = await connect.fetch(post(GITHUB_COPILOT_API_ROUTES.connect))
    expect(plain.status).toBe(200)
    expect(calls.startLogin).toEqual([{}])
    const reconnect = await connect.fetch(post(GITHUB_COPILOT_API_ROUTES.connect, { reconnect: true }))
    expect(reconnect.status).toBe(200)
    expect(calls.startLogin).toEqual([{}, { reconnect: true }])
    const bad = await connect.fetch(post(GITHUB_COPILOT_API_ROUTES.connect, { reconnect: 'yes' }))
    expect(bad.status).toBe(400)
    expect((await bad.json()).error.code).toBe('INVALID_REQUEST')
    const noType = await connect.fetch(post(GITHUB_COPILOT_API_ROUTES.connect, {}, {}))
    expect(noType.status).toBe(400)
    const malformed = await connect.fetch(post(GITHUB_COPILOT_API_ROUTES.connect, '{'))
    expect(malformed.status).toBe(400)
    expect(calls.startLogin).toHaveLength(2)
  })

  it('rejects a JSON request body above the UTF-8 byte cap', async () => {
    const { account } = fakeAccount()
    const harness = routeHarness(account)
    const connect = harness.routes.get(GITHUB_COPILOT_API_ROUTES.connect)!
    // 20k CJK characters are under 32768 UTF-16 code units but well over 32768 UTF-8 bytes.
    const body = JSON.stringify({ padding: '你'.repeat(20_000) })
    const response = await connect.fetch(post(GITHUB_COPILOT_API_ROUTES.connect, body))
    expect(response.status).toBe(400)
    expect((await response.json()).error.code).toBe('INVALID_REQUEST')
    expect(account.startLogin).not.toHaveBeenCalled()
  })

  it('maps account errors and redacts unexpected failures', async () => {
    const conflict = fakeAccount({
      startLogin: vi.fn(async () => { throw new CopilotAccountError('RECONNECT_REQUIRED', 'confirm first') }),
    })
    const first = routeHarness(conflict.account)
    const response = await first.routes.get(GITHUB_COPILOT_API_ROUTES.connect)!.fetch(post(GITHUB_COPILOT_API_ROUTES.connect))
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ ok: false, error: { code: 'RECONNECT_REQUIRED', message: 'confirm first' } })
    const broken = fakeAccount({
      state: vi.fn(async () => { throw new Error('refresh_token=super-secret exploded') }),
    })
    const second = routeHarness(broken.account)
    const failed = await second.routes.get(GITHUB_COPILOT_API_ROUTES.state)!.fetch(
      new Request('https://dsh.example/api/github-copilot/state'),
    )
    expect(failed.status).toBe(500)
    const body = await failed.json()
    expect(body).toEqual({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'GitHub Copilot 操作失败，请稍后重试。' } })
    expect(JSON.stringify(body)).not.toContain('super-secret')
  })

  it('cancels, disconnects, refreshes, and sets the default model through dedicated POST routes', async () => {
    const { account, calls, state, catalog } = fakeAccount()
    const harness = routeHarness(account)
    expect(await (await harness.routes.get(GITHUB_COPILOT_API_ROUTES.cancel)!.fetch(post(GITHUB_COPILOT_API_ROUTES.cancel))).json()).toEqual({ ok: true, state })
    expect(account.cancelLogin).toHaveBeenCalledTimes(1)
    expect(await (await harness.routes.get(GITHUB_COPILOT_API_ROUTES.disconnect)!.fetch(post(GITHUB_COPILOT_API_ROUTES.disconnect))).json()).toEqual({ ok: true, state })
    expect(account.disconnect).toHaveBeenCalledTimes(1)
    const refreshed = await harness.routes.get(GITHUB_COPILOT_API_ROUTES.refresh)!.fetch(post(GITHUB_COPILOT_API_ROUTES.refresh))
    expect(await refreshed.json()).toEqual({ ok: true, state, catalog })
    expect(account.refreshModels).toHaveBeenCalledTimes(1)
    const saved = await harness.routes.get(GITHUB_COPILOT_API_ROUTES.defaultModel)!.fetch(
      post(GITHUB_COPILOT_API_ROUTES.defaultModel, { model: 'gpt-6-sol', reasoningEffort: 'high' }),
    )
    expect(saved.status).toBe(200)
    expect(calls.setDefaultModel).toEqual([{ model: 'gpt-6-sol', effort: 'high' }])
    const noEffort = await harness.routes.get(GITHUB_COPILOT_API_ROUTES.defaultModel)!.fetch(
      post(GITHUB_COPILOT_API_ROUTES.defaultModel, { model: 'gpt-6-sol' }),
    )
    expect(noEffort.status).toBe(200)
    expect(calls.setDefaultModel).toEqual([{ model: 'gpt-6-sol', effort: 'high' }, { model: 'gpt-6-sol', effort: undefined }])
    const invalid = await harness.routes.get(GITHUB_COPILOT_API_ROUTES.defaultModel)!.fetch(
      post(GITHUB_COPILOT_API_ROUTES.defaultModel, { model: '' }),
    )
    expect(invalid.status).toBe(400)
  })
})
