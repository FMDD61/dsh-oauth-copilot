import { Context } from '@deepseek-ai/cordis'
import { githubCopilotProvider } from '@earendil-works/pi-ai/providers/github-copilot'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import { describe, expect, it } from 'vitest'
import * as GitHubCopilot from '../src/index.js'

interface PromptSection {
  name: string
  order?: number
  text: string | ((context: unknown) => string)
}

interface FakeRoute {
  path: string
  fetch: (request: Request) => Promise<Response>
}

function baseCtx(tools: string[], sections: PromptSection[] = [], routes?: FakeRoute[]): Context {
  const ctx = new Context()
  ctx.provide('systemPrompt', { section(section: PromptSection) { sections.push(section) } })
  if (routes !== undefined) {
    ctx.provide('connection', {
      fetch: {
        register(route: FakeRoute) {
          routes.push(route)
          return async () => { routes.splice(routes.indexOf(route), 1) }
        },
      },
    } as never)
  }
  ctx.provide('tools', {
    register(tool: { name: string }) {
      tools.push(tool.name)
      return () => { tools.splice(tools.indexOf(tool.name), 1) }
    },
  } as never)
  ctx.provide('credentials', {
    readRecord: async () => undefined,
    describeRecord: async () => ({ configured: false, writable: true }),
    modifyRecord: async (_key: string, _fn: unknown) => undefined,
    deleteRecord: async () => {},
    listRecords: async () => [],
    resolve: async () => undefined,
  } as never)
  ctx.provide('authorization', {
    list: async () => [],
    begin: async () => ({ status: 'authorized' as const }),
    cancel: async () => {},
    describe: () => undefined,
    registerFlow: () => () => {},
  } as never)
  return ctx
}

describe('dsh-oauth-copilot composition', () => {
  it('registers only the model route by default (no model-executable login tools)', async () => {
    const ctx = baseCtx([])
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(GitHubCopilot, {})
    expect(ctx.llm.listProviders()).toEqual([{ id: 'github-copilot', name: 'GitHub Copilot' }])
    expect((await ctx.llm.listModels('github-copilot')).length).toBeGreaterThan(0)
    await ctx.fiber.dispose()
  })

  it('resolves every catalog model without a modelErrors crash (0.1.5-rc.1)', async () => {
    const ctx = baseCtx([])
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(GitHubCopilot, {})
    const models = await ctx.llm.listModels('github-copilot')
    expect(models.length).toBeGreaterThan(0)
    for (const model of models) {
      const resolved = await ctx.llm.resolveModelInfo('github-copilot', model.id)
      expect(resolved.id).toBe(model.id)
    }
    await ctx.fiber.dispose()
  })

  it('registers the three login tools when enableModelTools is true', async () => {
    const tools: string[] = []
    const ctx = baseCtx(tools)
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(GitHubCopilot, { enableModelTools: true })
    expect(tools).toEqual(['github_copilot_login', 'github_copilot_status', 'github_copilot_logout'])
    expect(ctx.llm.listProviders()).toEqual([{ id: 'github-copilot', name: 'GitHub Copilot' }])
    await ctx.fiber.dispose()
  })

  it('applies volatile model preferences to the picker catalog', async () => {
    const firstChat = (githubCopilotProvider().getAllModels?.() ?? [])
      .find(model => (model as { type?: string }).type !== 'classifier')!.id
    const ctx = baseCtx([])
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(GitHubCopilot, { models: { mode: 'custom', selected: [firstChat] } })
    expect((await ctx.llm.listModels('github-copilot')).map(model => model.id)).toEqual([firstChat])
    await ctx.fiber.dispose()
  })

  it('leaves an existing github-copilot adapter in place and reports that it does not own the route', async () => {
    const routes: FakeRoute[] = []
    const sections: PromptSection[] = []
    const ctx = baseCtx([], sections, routes)
    await ctx.plugin(LlmRuntime)
    const { createGitHubCopilotAdapter } = await import('../src/adapter.js')
    const disposeExternal = ctx.llm.registerAdapter(
      ['github-copilot'], createGitHubCopilotAdapter(ctx, 300_000),
    )
    await ctx.plugin(GitHubCopilot, {})
    expect(ctx.llm.listProviders()).toEqual([{ id: 'github-copilot', name: 'GitHub Copilot' }])
    const stateRoute = routes.find(route => route.path === '/api/github-copilot/state')
    expect(stateRoute).toBeDefined()
    const response = await stateRoute!.fetch(new Request('https://dsh.example/api/github-copilot/state'))
    expect(response.status).toBe(200)
    const body = await response.json() as { ok: boolean; state: { routeOwned: boolean } }
    expect(body.ok).toBe(true)
    expect(body.state.routeOwned).toBe(false)
    expect(sections[0]?.text).toContain('Another adapter already owns')
    disposeExternal()
    await ctx.fiber.dispose()
  })

  it('installs guidance as one prompt string', async () => {
    const sections: PromptSection[] = []
    const ctx = baseCtx([], sections)
    await ctx.plugin(LlmRuntime)
    await ctx.plugin(GitHubCopilot, {})
    expect(sections).toHaveLength(1)
    expect(sections[0]?.name).toBe('tool:github-copilot')
    expect(typeof sections[0]?.text).toBe('string')
    expect(sections[0]?.text).toContain('\n')
    expect(sections[0]?.text).toContain('Settings → Models')
    await ctx.fiber.dispose()
  })
})