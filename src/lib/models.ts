import type { ModelInfo, ModelPricing } from './types'

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

function asNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''))
  return Number.isFinite(n) && n > 0 ? n : 0
}

function parsePricing(raw: unknown): ModelPricing {
  const pricing = asRecord(raw)
  const prompt = asNumber(pricing.prompt)
  const completion = asNumber(pricing.completion)
  const cacheRead = asNumber(pricing.input_cache_read)
  return cacheRead > 0 ? { prompt, completion, promptCacheRead: cacheRead } : { prompt, completion }
}

/** Normalisiert ein Element aus `/models` zu unserem Modell-Objekt. */
export function isReasoningModel(m: ModelInfo): boolean {
  const id = m.id.toLowerCase()
  const name = m.name.toLowerCase()
  return (
    id.includes('reasoning') ||
    id.includes('r1') ||
    id.includes('o1') ||
    id.includes('o3') ||
    id.includes('o4') ||
    name.includes('reasoning') ||
    (m.supportedParameters ?? []).includes('reasoning')
  )
}

export function normalizeModel(raw: unknown): ModelInfo {
  const record = asRecord(raw)
  const pricing = parsePricing(record.pricing)
  return {
    id: typeof record.id === 'string' ? record.id : '',
    name: typeof record.name === 'string' ? record.name : '',
    isFree: pricing.prompt === 0 && pricing.completion === 0,
    pricing,
    contextLength: typeof record.context_length === 'number' ? record.context_length : undefined,
    supportedParameters: Array.isArray(record.supported_parameters)
      ? record.supported_parameters.filter((p): p is string => typeof p === 'string')
      : undefined,
  }
}

export function filterModels(models: ModelInfo[], onlyFree: boolean): ModelInfo[] {
  return onlyFree ? models.filter((m) => m.isFree) : models
}

/** Kostenlos zuerst, dann günstiger nach Eingabepreis, dann alphabetisch. */
export function sortModelsForDisplay(models: ModelInfo[]): ModelInfo[] {
  return [...models].sort(
    (a, b) =>
      Number(b.isFree) - Number(a.isFree) ||
      a.pricing.prompt - b.pricing.prompt ||
      a.name.localeCompare(b.name, 'de'),
  )
}