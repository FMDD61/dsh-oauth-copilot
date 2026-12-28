/** Exact same-origin HTTP routes the browser Models-page card calls. */

import type {} from './global.js'
import { CopilotAccountError, type CopilotAccountService } from './account.js'
import { GITHUB_COPILOT_API_ROUTES } from './protocol.js'
import { safeMessage } from './redact.js'

const MAX_BODY_BYTES = 32 * 1024

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

function failure(status: number, code: string, message: string): Response {
  return json(status, { ok: false, error: { code, message } })
}

function statusFor(code: string): number {
  switch (code) {
    case 'INVALID_REQUEST':
    case 'INVALID_MODEL':
    case 'INVALID_EFFORT':
      return 400
    case 'LOGIN_IN_PROGRESS':
    case 'RECONNECT_REQUIRED':
    case 'NOT_CONNECTED':
    case 'MODEL_UNAVAILABLE':
    case 'ROUTE_NOT_OWNED':
      return 409
    case 'AUTHORIZATION_UNAVAILABLE':
    case 'LOGIN_UNAVAILABLE':
    case 'DEFAULT_MODEL_UNAVAILABLE':
    case 'UNAVAILABLE':
      return 503
    case 'MODEL_REFRESH_FAILED':
      return 502
    default:
      return 500
  }
}

async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  const contentType = request.headers.get('content-type') ?? ''
  if (!contentType.toLowerCase().startsWith('application/json')) {
    throw new CopilotAccountError('INVALID_REQUEST', '请求必须使用 application/json。')
  }
  const declared = request.headers.get('content-length')
  if (declared !== null) {
    const declaredBytes = Number(declared)
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_BODY_BYTES) {
      throw new CopilotAccountError('INVALID_REQUEST', '请求内容过大。')
    }
  }
  const text = await request.text()
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
    throw new CopilotAccountError('INVALID_REQUEST', '请求内容过大。')
  }
  let parsed: unknown
  try { parsed = text.trim().length === 0 ? {} : JSON.parse(text) } catch {
    throw new CopilotAccountError('INVALID_REQUEST', '请求内容不是有效 JSON。')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new CopilotAccountError('INVALID_REQUEST', '请求内容必须是 JSON 对象。')
  }
  return parsed as Record<string, unknown>
}

function handleError(error: unknown): Response {
  if (error instanceof CopilotAccountError) {
    return failure(statusFor(error.code), error.code, safeMessage(error.message))
  }
  return failure(500, 'INTERNAL_ERROR', 'GitHub Copilot 操作失败，请稍后重试。')
}

export interface CopilotRouteDeps {
  readonly connection: { fetch: { register(route: {
    path: string
    methods: readonly ('GET' | 'HEAD' | 'POST')[]
    requestBody: 'buffered' | 'streaming'
    fetch: (request: Request) => Promise<Response>
  }): () => Promise<void> } }
  readonly account: CopilotAccountService
}

/** Register every route once for one Connection service and return their disposer. */
export function registerCopilotRoutes(deps: CopilotRouteDeps): () => void {
  const { connection, account } = deps
  const disposers: (() => Promise<void>)[] = []
  const register = (route: Parameters<CopilotRouteDeps['connection']['fetch']['register']>[0]): void => {
    disposers.push(connection.fetch.register(route))
  }
  const guarded = (run: (request: Request) => Promise<Response>) => async (request: Request): Promise<Response> => {
    try { return await run(request) } catch (error: unknown) { return handleError(error) }
  }
  try {
    register({
      path: GITHUB_COPILOT_API_ROUTES.state,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: guarded(async () => json(200, { ok: true, state: await account.state() })),
    })
    register({
      path: GITHUB_COPILOT_API_ROUTES.connect,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: guarded(async (request) => {
        const body = await readJsonObject(request)
        if (body.reconnect !== undefined && typeof body.reconnect !== 'boolean') {
          throw new CopilotAccountError('INVALID_REQUEST', 'reconnect 必须是布尔值。')
        }
        const state = await account.startLogin(body.reconnect === true ? { reconnect: true } : {})
        return json(200, { ok: true, state })
      }),
    })
    register({
      path: GITHUB_COPILOT_API_ROUTES.cancel,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: guarded(async (request) => {
        await readJsonObject(request)
        return json(200, { ok: true, state: await account.cancelLogin() })
      }),
    })
    register({
      path: GITHUB_COPILOT_API_ROUTES.disconnect,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: guarded(async (request) => {
        await readJsonObject(request)
        return json(200, { ok: true, state: await account.disconnect() })
      }),
    })
    register({
      path: GITHUB_COPILOT_API_ROUTES.models,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: guarded(async () => json(200, { ok: true, catalog: await account.modelCatalog() })),
    })
    register({
      path: GITHUB_COPILOT_API_ROUTES.refresh,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: guarded(async (request) => {
        await readJsonObject(request)
        await account.refreshModels()
        const [state, catalog] = await Promise.all([account.state(), account.modelCatalog()])
        return json(200, { ok: true, state, catalog })
      }),
    })
    register({
      path: GITHUB_COPILOT_API_ROUTES.defaultModel,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: guarded(async (request) => {
        const body = await readJsonObject(request)
        if (typeof body.model !== 'string' || body.model.length === 0) {
          throw new CopilotAccountError('INVALID_REQUEST', '需要指定模型。')
        }
        if (body.reasoningEffort !== undefined && body.reasoningEffort !== null && typeof body.reasoningEffort !== 'string') {
          throw new CopilotAccountError('INVALID_REQUEST', 'reasoningEffort 必须是字符串或空。')
        }
        const effort = typeof body.reasoningEffort === 'string' && body.reasoningEffort.length > 0 ? body.reasoningEffort : undefined
        const state = await account.setDefaultModel(body.model, effort)
        return json(200, { ok: true, state })
      }),
    })
  } catch (error: unknown) {
    for (const dispose of disposers) void dispose()
    throw error
  }
  return () => {
    for (const dispose of disposers.splice(0)) void dispose()
  }
}
