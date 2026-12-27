import { describe, it, expect } from 'vitest'
import { normalizeModel, filterModels, sortModelsForDisplay } from './models'

describe('Modell-Verarbeitung (models.ts)', () => {
  it('normalisiert rohe OpenRouter-Modelle korrekt', () => {
    const raw = {
      id: 'openai/gpt-4o',
      name: 'GPT-4o',
      pricing: { prompt: '0.0000025', completion: '0.00001', input_cache_read: '0.00000125' },
      context_length: 128000,
    }
    const model = normalizeModel(raw)
    expect(model.id).toBe('openai/gpt-4o')
    expect(model.isFree).toBe(false)
    expect(model.pricing.prompt).toBe(0.0000025)
    expect(model.pricing.promptCacheRead).toBe(0.00000125)
    expect(model.contextLength).toBe(128000)
  })

  it('erkennt kostenlose Modelle mit Preis 0', () => {
    const raw = {
      id: 'google/gemma-2-9b-it:free',
      name: 'Gemma 2 9B (free)',
      pricing: { prompt: '0', completion: '0' },
    }
    const model = normalizeModel(raw)
    expect(model.isFree).toBe(true)
  })

  it('filtert nur kostenlose Modelle, wenn `onlyFree` aktiv ist', () => {
    const m1 = normalizeModel({ id: 'a', pricing: { prompt: '0', completion: '0' } })
    const m2 = normalizeModel({ id: 'b', pricing: { prompt: '0.001', completion: '0.002' } })
    const list = [m1, m2]

    expect(filterModels(list, true)).toEqual([m1])
    expect(filterModels(list, false)).toEqual([m1, m2])
  })

  it('sortiert kostenlose Modelle nach vorne', () => {
    const paid = normalizeModel({ id: 'paid', name: 'Paid', pricing: { prompt: '0.001', completion: '0' } })
    const free = normalizeModel({ id: 'free', name: 'Free', pricing: { prompt: '0', completion: '0' } })
    const sorted = sortModelsForDisplay([paid, free])
    expect(sorted[0].id).toBe('free')
    expect(sorted[1].id).toBe('paid')
  })
})