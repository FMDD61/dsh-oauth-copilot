import { describe, expect, it } from 'vitest'
import { Config, readModelPreferences } from '../src/config.js'

describe('GitHub Copilot plugin configuration', () => {
  it('exposes default tool policy, timeouts, and volatile model preferences', () => {
    const resolved = Config({})
    expect(resolved.enableModelTools).toBe(false)
    expect(resolved.loginWindowMs).toBe(180_000)
    expect(resolved.streamIdleTimeoutMs).toBe(300_000)
    expect(resolved.models.get()).toEqual({ mode: 'account', selected: [], defaultEfforts: {} })
    expect(readModelPreferences(resolved)).toEqual({ mode: 'account', selected: [], defaultEfforts: {} })
  })

  it('serializes the model preferences as a volatile settings field', () => {
    const serialized = JSON.stringify(Config.toJSON())
    expect(serialized).toContain('"volatile":true')
  })

  it('rejects a malformed preference schema instead of storing arbitrary values', () => {
    expect(() => Config({ models: { mode: 'bogus' } })).toThrow()
    expect(() => Config({ models: { defaultEfforts: { m: 42 } } })).toThrow()
  })

  it('normalizes legacy plain preference objects and drops invalid entries', () => {
    expect(readModelPreferences({ models: { mode: 'custom', selected: ['m1', 'm1', '', 7], defaultEfforts: { m1: 'high', m2: '' } } } as never))
      .toEqual({ mode: 'custom', selected: ['m1'], defaultEfforts: { m1: 'high' } })
    expect(readModelPreferences(undefined)).toEqual({ mode: 'account', selected: [], defaultEfforts: {} })
  })
})
