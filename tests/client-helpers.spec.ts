import { describe, expect, it } from 'vitest'
import type { CopilotCatalogView, CopilotModelPreferences } from '../src/protocol.js'
import {
  effectiveSelection, formatTokens, isModelSelectable, resetSelection, resolveEffortLabelKey,
  selectableModelIds, shouldReloadCatalog, toggleModelSelection,
} from '../src/client/helpers.js'

function model(id: string, accountAvailable: boolean | null) {
  return { id, name: id, input: ['text'], efforts: [], accountAvailable }
}

const catalog: CopilotCatalogView = {
  models: [model('a', true), model('b', true), model('c', false), model('d', null)],
  accountFilterActive: true,
  catalogCount: 4,
  availableCount: 2,
}
const accountPreferences: CopilotModelPreferences = { mode: 'account', selected: [], defaultEfforts: {} }

describe('GitHub Copilot client helpers', () => {
  it('formats token counts compactly', () => {
    expect(formatTokens(500)).toBe('500')
    expect(formatTokens(128_000)).toBe('128K')
    expect(formatTokens(1_000_000)).toBe('1M')
    expect(formatTokens(1_500_000)).toBe('1.5M')
    expect(formatTokens(undefined)).toBeUndefined()
  })

  it('treats only explicitly unavailable models as unselectable', () => {
    expect(isModelSelectable(model('a', true))).toBe(true)
    expect(isModelSelectable(model('a', null))).toBe(true)
    expect(isModelSelectable(model('a', false))).toBe(false)
    expect(selectableModelIds(catalog)).toEqual(['a', 'b', 'd'])
  })

  it('shows all selectable models in account mode and narrows only in custom mode', () => {
    expect(effectiveSelection(accountPreferences, catalog)).toEqual(['a', 'b', 'd'])
    expect(effectiveSelection({ mode: 'custom', selected: ['b'], defaultEfforts: {} }, catalog)).toEqual(['b'])
  })

  it('switches to an explicit custom selection when a model is unchecked', () => {
    const next = toggleModelSelection(accountPreferences, catalog, 'a', false)
    expect(next).toEqual({ mode: 'custom', selected: ['b', 'd'], defaultEfforts: {} })
    const restored = toggleModelSelection(next, catalog, 'a', true)
    expect(restored).toEqual({ mode: 'custom', selected: ['b', 'd', 'a'], defaultEfforts: {} })
    const removed = toggleModelSelection(restored, catalog, 'b', false)
    expect(removed.selected).toEqual(['d', 'a'])
  })

  it('refuses to toggle a model the account cannot use', () => {
    expect(toggleModelSelection(accountPreferences, catalog, 'c', true)).toBe(accountPreferences)
    expect(toggleModelSelection(accountPreferences, catalog, 'missing', true)).toBe(accountPreferences)
  })

  it('resets custom selection back to account mode', () => {
    expect(resetSelection({ mode: 'custom', selected: ['b'], defaultEfforts: { b: 'high' } }))
      .toEqual({ mode: 'account', selected: [], defaultEfforts: { b: 'high' } })
  })

  it('asks for a catalog reload after local success or an externally settled connection', () => {
    expect(shouldReloadCatalog({ login: { phase: 'succeeded' }, loginInFlight: false, configured: false } as never)).toBe(true)
    expect(shouldReloadCatalog({ login: null, loginInFlight: false, configured: true } as never)).toBe(true)
    expect(shouldReloadCatalog({ login: null, loginInFlight: true, configured: false } as never)).toBe(false)
    expect(shouldReloadCatalog({ login: { phase: 'pending' }, loginInFlight: true, configured: false } as never)).toBe(false)
  })

  it('maps known effort ids to locale keys and leaves unknown ones to the host name', () => {
    expect(resolveEffortLabelKey('high')).toBe('effortHigh')
    expect(resolveEffortLabelKey('custom')).toBeUndefined()
  })
})
