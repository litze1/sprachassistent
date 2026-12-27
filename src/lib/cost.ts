import type { ModelInfo, ModelPricing } from './types'

/** Preis-Strings aus `/models` (USD pro Token). */
export function parsePrice(raw: string | number | undefined): number {
  if (raw === undefined || raw === null || raw === '') return 0
  const n = typeof raw === 'number' ? raw : Number(raw)
  return Number.isFinite(n) && n > 0 ? n : 0
}

export function pricingFromModel(input: {
  pricing?: { prompt?: string | number; completion?: string | number; input_cache_read?: string | number }
}): ModelPricing {
  const p = input.pricing ?? {}
  const cacheRead = parsePrice(p.input_cache_read)
  return {
    prompt: parsePrice(p.prompt),
    completion: parsePrice(p.completion),
    ...(cacheRead > 0 ? { promptCacheRead: cacheRead } : {}),
  }
}

export function estimateCostUsd(
  promptTokens: number,
  completionTokens: number,
  prices: ModelPricing | undefined,
): number {
  if (!prices) return 0
  return Math.max(0, promptTokens) * prices.prompt + Math.max(0, completionTokens) * prices.completion
}

export function estimateCostWithCacheUsd(
  promptTokens: number,
  cacheReadTokens: number,
  completionTokens: number,
  prices: ModelPricing | undefined,
): number {
  if (!prices) return 0
  const cache = Math.max(0, cacheReadTokens)
  return (
    Math.max(0, promptTokens - cache) * prices.prompt +
    cache * (prices.promptCacheRead ?? prices.prompt) +
    Math.max(0, completionTokens) * prices.completion
  )
}

export function formatCostUsd(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return '0,00 €'
  const eur = usd * 0.92 // Näherung USD → EUR
  if (eur < 0.01) return '< 0,01 €'
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(eur)
}

export function formatTokens(n: number): string {
  return new Intl.NumberFormat('de-DE').format(n)
}

export function formatModelPrice(m: ModelInfo): string {
  if (m.isFree) return 'kostenlos'
  return `${formatPerToken(m.pricing.prompt)} / ${formatPerToken(m.pricing.completion)} pro 1 Mio. Token`
}

function formatPerToken(value: number): string {
  if (value <= 0) return '0'
  const perMillion = value * 1_000_000
  return `$${new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 }).format(perMillion)}`
}