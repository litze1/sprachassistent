import { describe, it, expect } from 'vitest'
import {
  estimateCostUsd,
  estimateCostWithCacheUsd,
  formatCostUsd,
  formatTokens,
  formatModelPrice,
} from './cost'
import type { ModelInfo } from './types'

describe('Kostenberechnung (cost.ts)', () => {
  it('berechnet einfache Kosten ohne Cache korrekt', () => {
    const prices = { prompt: 0.000001, completion: 0.000002 } // $1 / $2 pro 1M Token
    const cost = estimateCostUsd(1000, 500, prices)
    expect(cost).toBeCloseTo(0.002, 6)
  })

  it('gibt 0 zurück, wenn Preise fehlen', () => {
    expect(estimateCostUsd(100, 100, undefined)).toBe(0)
  })

  it('berücksichtigt gecachte Tokens korrekt', () => {
    const prices = { prompt: 0.000002, completion: 0.000004, promptCacheRead: 0.0000005 }
    // 1000 prompt (davon 600 gecacht = 400 normal + 600 cache), 200 completion
    const cost = estimateCostWithCacheUsd(1000, 600, 200, prices)
    const expected = 400 * 0.000002 + 600 * 0.0000005 + 200 * 0.000004
    expect(cost).toBeCloseTo(expected, 8)
  })

  it('formatiert Euro-Beträge nach de-DE', () => {
    expect(formatCostUsd(0)).toBe('0,00 €')
    expect(formatCostUsd(0.001)).toBe('< 0,01 €')
    expect(formatCostUsd(10)).toContain('9,20') // 10 USD * 0.92 = 9.20 EUR
  })

  it('formatiert Tokenzahlen mit Tausendertrennung', () => {
    expect(formatTokens(1234567)).toBe('1.234.567')
  })

  it('formatiert Modellpreise für kostenlose und kostenpflichtige Modelle', () => {
    const freeModel: ModelInfo = {
      id: 'test/free',
      name: 'Free Model',
      isFree: true,
      pricing: { prompt: 0, completion: 0 },
    }
    const paidModel: ModelInfo = {
      id: 'test/paid',
      name: 'Paid Model',
      isFree: false,
      pricing: { prompt: 0.0000015, completion: 0.000003 },
    }
    expect(formatModelPrice(freeModel)).toBe('kostenlos')
    expect(formatModelPrice(paidModel)).toBe('$1.5 / $3 pro 1 Mio. Token')
  })
})