import { githubCopilotProvider } from '@earendil-works/pi-ai/providers/github-copilot'
import { describe, expect, it } from 'vitest'
import { createGitHubCopilotAdapter, normalizeStringContent } from '../src/adapter.js'
import { GITHUB_COPILOT_PROVIDER_ID, GITHUB_COPILOT_RECORD_KEY } from '../src/constants.js'
import type { CopilotModelPreferences } from '../src/protocol.js'

describe('normalizeStringContent', () => {
  it('converts string content to a text block array', () => {
    const out = normalizeStringContent([
      { role: 'user', content: 'hello' },
    ])
    expect(out[0].content).toEqual([{ type: 'text', text: 'hello' }])
  })

  it('leaves block-array content untouched', () => {
    const message = { role: 'user', content: [{ type: 'text', text: 'hi' }] }
    expect(normalizeStringContent([message])[0]).toBe(message)
  })
})

function memoryCredentials(record?: unknown) {
  const records = new Map<string, unknown>()
  if (record !== undefined) records.set(GITHUB_COPILOT_RECORD_KEY, record)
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

function fakeCtx(record?: unknown) {
  const credentials = memoryCredentials(record)
  return { credentials, get: () => undefined }
}

const chatModels = (githubCopilotProvider().getAllModels?.() ?? [])
  .filter(model => (model as { type?: string }).type !== 'classifier')

describe('GitHub Copilot adapter model policy', () => {
  it('shows only models available to the account', async () => {
    const [first, second] = chatModels
    expect(first).toBeDefined()
    expect(second).toBeDefined()
    const ctx = fakeCtx(grant({ availableModelIds: [first!.id] }))
    const adapter = createGitHubCopilotAdapter(ctx as never, 300_000)
    const models = await adapter.listModels(GITHUB_COPILOT_PROVIDER_ID)
    expect(models.map(model => model.id)).toEqual([first!.id])
  })

  it('intersects an explicit selection with the account list', async () => {
    const [first, second] = chatModels
    const ctx = fakeCtx(grant({ availableModelIds: [first!.id, second!.id] }))
    const preferences: CopilotModelPreferences = {
      mode: 'custom', selected: [second!.id, 'not-in-catalog'], defaultEfforts: {},
    }
    const adapter = createGitHubCopilotAdapter(ctx as never, 300_000, () => preferences)
    const models = await adapter.listModels(GITHUB_COPILOT_PROVIDER_ID)
    expect(models.map(model => model.id)).toEqual([second!.id])
  })

  it('injects a per-model default effort into resolveModel and prepareCall', async () => {
    const ctx = fakeCtx()
    const base = createGitHubCopilotAdapter(ctx as never, 300_000)
    let chosenModel: string | undefined
    let chosenEffort: string | undefined
    for (const model of chatModels) {
      const info = await base.resolveModel(GITHUB_COPILOT_PROVIDER_ID, model.id)
      const effort = info.reasoning?.efforts[0]?.id
      if (effort !== undefined) { chosenModel = model.id; chosenEffort = effort; break }
    }
    expect(chosenModel).toBeDefined()
    expect(chosenEffort).toBeDefined()
    const preferences: CopilotModelPreferences = {
      mode: 'account', selected: [], defaultEfforts: { [chosenModel!]: chosenEffort! },
    }
    const adapter = createGitHubCopilotAdapter(ctx as never, 300_000, () => preferences)
    const info = await adapter.resolveModel(GITHUB_COPILOT_PROVIDER_ID, chosenModel!)
    expect(info.reasoning?.defaultEffort).toBe(chosenEffort)
    const call = await adapter.prepareCall(GITHUB_COPILOT_PROVIDER_ID, chosenModel!)
    expect(call.model.reasoning?.defaultEffort).toBe(chosenEffort)
  })

  it('ignores a stored default effort the model does not support', async () => {
    const ctx = fakeCtx()
    const base = createGitHubCopilotAdapter(ctx as never, 300_000)
    const model = chatModels[0]!
    const baseline = await base.resolveModel(GITHUB_COPILOT_PROVIDER_ID, model.id)
    const preferences: CopilotModelPreferences = {
      mode: 'account', selected: [], defaultEfforts: { [model.id]: 'not-a-level' },
    }
    const adapter = createGitHubCopilotAdapter(ctx as never, 300_000, () => preferences)
    const info = await adapter.resolveModel(GITHUB_COPILOT_PROVIDER_ID, model.id)
    expect(info.reasoning?.defaultEffort).toBe(baseline.reasoning?.defaultEffort)
  })
})
