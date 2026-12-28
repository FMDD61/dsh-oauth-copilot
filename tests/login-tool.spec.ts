import { describe, expect, it } from 'vitest'
import { GITHUB_COPILOT_RECORD_KEY } from '../src/constants.js'
import { registerLoginTools } from '../src/login-tool.js'

const KEY = GITHUB_COPILOT_RECORD_KEY

function memoryCredentials(record?: unknown) {
  const records = new Map<string, unknown>()
  if (record !== undefined) records.set(KEY, record)
  return {
    records,
    async readRecord(key: string) { return records.get(key) as never },
    async listRecords() {
      return [...records.entries()].map(([key, value]) => ({ key, kind: (value as { kind?: string }).kind ?? 'grant' })) as never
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

const grant = {
  kind: 'grant',
  payload: {
    type: 'oauth',
    access: 'tid=t-1;exp=1800000;proxy-ep=proxy.individual.githubcopilot.com',
    refresh: 'github-oat-1',
    expires: 2_000_000_000_000,
  },
}

function harness(auth: unknown, credentials: ReturnType<typeof memoryCredentials>, loginWindowMs = 1_000) {
  const tools = new Map<string, { execute: (args: unknown, exec: unknown) => Promise<string> }>()
  const ctx = {
    tools: { register(tool: { name: string; execute: (args: unknown, exec: unknown) => Promise<string> }) {
      tools.set(tool.name, tool)
      return () => { tools.delete(tool.name) }
    } },
    credentials,
    authorization: auth,
  } as never
  const dispose = registerLoginTools(ctx, { loginWindowMs })
  return { tools, dispose }
}

describe('login tools', () => {
  it('reports success when authorization lands inside the timeout grace window', async () => {
    const credentials = memoryCredentials()
    const answers: string[] = []
    let cancelled = 0
    const auth = {
      list: async () => [],
      cancel: () => { cancelled += 1 },
      begin: (request: { interaction: {
        prompt: (prompt: { kind: string }) => Promise<string>
        notify: (notice: Record<string, unknown>) => void
      } }) => {
        const interaction = request.interaction
        const promise = (async () => {
          answers.push(await interaction.prompt({ kind: 'text' }))
          interaction.notify({ message: 'Enter code', url: 'https://github.com/login/device', code: 'SAFE-CODE' })
          interaction.notify({ message: 'Bad', url: 'https://evil.example/device', code: 'BAD-CODE' })
          interaction.notify({ message: 'Token access_token=secret' })
          await new Promise(resolve => setTimeout(resolve, 40))
          return { status: 'authorized' as const }
        })()
        return promise
      },
    }
    const { tools, dispose } = harness(auth, credentials, 10)
    try {
      const result = await tools.get('github_copilot_login')!.execute({}, {})
      expect(result).toContain('登录成功')
      expect(result).not.toContain('已等待')
      expect(result).toContain('https://github.com/login/device')
      expect(result).not.toContain('evil.example')
      expect(result).not.toContain('secret')
      expect(answers).toEqual([''])
      expect(cancelled).toBe(0)
    } finally { dispose?.() }
  })

  it('replaces an invalid stored grant before starting login', async () => {
    const credentials = memoryCredentials({ kind: 'grant', payload: { type: 'oauth', access: 'x', refresh: 'r' } })
    let starts = 0
    const auth = {
      list: async () => [],
      cancel: () => {},
      begin: async () => { starts += 1; return { status: 'authorized' as const } },
    }
    const { tools, dispose } = harness(auth, credentials)
    try {
      const result = await tools.get('github_copilot_login')!.execute({}, {})
      expect(starts).toBe(1)
      expect(credentials.records.size).toBe(0)
      expect(result).toContain('登录成功')
    } finally { dispose?.() }
  })

  it('reports an invalid status record instead of treating it as a valid login', async () => {
    const credentials = memoryCredentials({ kind: 'grant', payload: { type: 'oauth', access: 'x', refresh: 'r' } })
    const auth = { list: async () => [], cancel: () => {}, begin: async () => ({ status: 'authorized' as const }) }
    const { tools, dispose } = harness(auth, credentials)
    try {
      const result = await tools.get('github_copilot_status')!.execute({}, {})
      expect(result).toContain('无效')
    } finally { dispose?.() }
  })

  it('cancels an in-flight authorization before logout removes the grant', async () => {
    const credentials = memoryCredentials(grant)
    let cancelled = 0
    const auth = { list: async () => [], cancel: () => { cancelled += 1 }, begin: async () => ({ status: 'cancelled' as const }) }
    const { tools, dispose } = harness(auth, credentials)
    try {
      const result = await tools.get('github_copilot_logout')!.execute({}, {})
      expect(cancelled).toBe(1)
      expect(credentials.records.size).toBe(0)
      expect(result).toContain('已在本机登出')
    } finally { dispose?.() }
  })
})
