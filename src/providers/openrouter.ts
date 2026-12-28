/**
 * OpenRouter-LLM-Provider.
 *
 * - Modellliste wird zur Laufzeit von `/models` geladen (nie aus dem Code).
 * - Fallback nutzt OpenRouters eingebauten Mechanismus: eine einzelne Anfrage
 *   mit `models`-Array in Prioritätsreihenfolge. Keine mehrfachen schnellen
 *   Wiederholungen, um das gemeinsame Minutenlimit der Free-Modelle nicht zu
 *   verbrauchen.
 * - Bei HTTP 429 wird genau EIN Wiederholungsversuch mit Wartezeit aus dem
 *   Antwort-Header (X-RateLimit-Reset) unternommen.
 * - Fehler werden in Deutsch verständlich formuliert, nie rohe Technikmeldungen.
 * - Der API-Key wird nur als Header gesendet und nie geloggt.
 */

import type { ChatRequest, ChatResult, LlmProvider, Usage } from './llm'
import type { ModelInfo, ModelPricing } from '../lib/types'
import { estimateCostUsd, formatCostUsd, formatTokens } from '../lib/cost'
import { normalizeModel } from '../lib/models'

const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1'
const MODEL_LIST_TIMEOUT_MS = 20_000
const CHAT_TIMEOUT_MS = 60_000
const MAX_MODELS = 8

export interface OpenRouterConfig {
  apiKey: string
  modelId: string
  fallbackModelIds: string[]
  onlyFreeModels?: boolean
  baseUrl?: string
  /** Für Tests: ersetzt die fetch-Funktion. */
  fetchImpl?: typeof fetch
  /** Wird nach jedem erfolgreichen Modellaufruf mit Token-Usage aufgerufen. */
  onUsage?: (result: ChatResult, price: ModelPricing | undefined) => void
}

export interface ChatOptions extends ChatRequest {
  /** Optional: Preise pro Modell aus `/models`, für die Kostenanzeige. */
  pricesByModelId?: Record<string, ModelPricing | undefined>
}

export interface OpenRouterLlm extends LlmProvider {
  /** Lädt/aktualisiert die Modellliste aus OpenRouter. */
  refreshModels(onlyFree?: boolean): Promise<ModelInfo[]>
  /** Gesamtkosten der bisherigen Sitzung. */
  sessionCostUsd(): number
}

export function createOpenRouter(config: OpenRouterConfig): OpenRouterLlm {
  const fetchImpl = config.fetchImpl ?? fetch
  const baseUrl = config.baseUrl ?? DEFAULT_BASE_URL
  let models: ModelInfo[] = []
  let sessionCostUsd = 0

  function orderedModels(modelIds: string[]): string[] {
    const seen = new Set<string>()
    const out: string[] = []
    for (const id of modelIds) {
      if (!id || seen.has(id)) continue
      seen.add(id)
      out.push(id)
    }
    return out.slice(0, MAX_MODELS)
  }

  async function fetchModels(onlyFree: boolean): Promise<ModelInfo[]> {
    const response = await withTimeout(
      fetchImpl(`${baseUrl}/models`, {
        headers: {
          'Authorization': `Bearer ${config.apiKey}`,
          'Content-Type': 'application/json',
        },
      }),
      MODEL_LIST_TIMEOUT_MS,
    )
    if (!response.ok) throw new Error(`Modellliste konnte nicht geladen werden (HTTP ${response.status}).`)
    const payload = (await response.json()) as { data?: unknown }
    if (!payload || !Array.isArray(payload.data)) throw new Error('Modellliste hatte unerwarteten Inhalt.')
    return (payload.data as unknown[])
      .map((raw) => normalizeModel(raw))
      .filter((m) => m.id.length > 0)
      .filter((m) => !onlyFree || m.isFree)
  }

  async function requestChat(modelsToTry: string[], request: ChatRequest): Promise<ChatResult> {
    const body = {
      models: modelsToTry,
      messages: request.messages,
      ...(request.maxTokens !== undefined ? { max_tokens: request.maxTokens } : {}),
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
    }
    const response = await withTimeout(
      fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${config.apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': window.location.origin,
          'X-Title': 'Sprachassistent',
        },
        body: JSON.stringify(body),
      }),
      CHAT_TIMEOUT_MS,
    )

    if (!response.ok) {
      const bodyText = await safeText(response)
      const retryAfter = parseRetryAfter(response)
      throw new OpenRouterHttpError(response.status, bodyText, retryAfter)
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string | null; reasoning?: string | null; reasoning_content?: string | null } }>
      model?: string
      usage?: {
        prompt_tokens?: number
        completion_tokens?: number
        total_tokens?: number
        prompt_tokens_details?: { cached_tokens?: number }
      }
      error?: { message?: string }
    }
    if (payload?.error?.message) throw new Error(payload.error.message)
    const msg = payload.choices?.[0]?.message
    const content = msg?.content || msg?.reasoning || msg?.reasoning_content
    if (!content) throw new Error('Das Modell lieferte keinen Text.')

    const usedModelId = payload.model || modelsToTry[0]
    const promptTokens = payload.usage?.prompt_tokens ?? 0
    const completionTokens = payload.usage?.completion_tokens ?? 0
    const usage: Usage = {
      promptTokens,
      completionTokens,
      totalTokens: payload.usage?.total_tokens ?? promptTokens + completionTokens,
      promptCacheReadTokens: payload.usage?.prompt_tokens_details?.cached_tokens ?? 0,
    }
    return { content, modelId: usedModelId, usage }
  }

  async function run(modelsToTry: string[], options: ChatOptions): Promise<ChatResult> {
    let lastError: unknown = null
    let attempts = 0
    const maxAttempts = 2 // Erstversuch + maximal ein Wiederholungsversuch

    while (attempts < maxAttempts) {
      attempts++
      try {
        const result = await requestChat(modelsToTry, {
          messages: options.messages,
          maxTokens: options.maxTokens,
          temperature: options.temperature,
        })
        const price = options.pricesByModelId?.[result.modelId]
        sessionCostUsd += estimateCostUsd(
          result.usage.promptTokens,
          result.usage.completionTokens,
          price,
        )
        config.onUsage?.(result, price)
        return result
      } catch (error) {
        lastError = error
        const is429 = error instanceof OpenRouterHttpError && error.status === 429
        const isEmptyContent = error instanceof Error && error.message.includes('lieferte keinen Text')
        // 429: einmal mit Wartezeit wiederholen. Leere Antwort: einmal kurz
        // wiederholen, da openrouter/free bei jedem Aufruf ein anderes freies
        // Modell wählt und manche leer antworten.
        if ((is429 || isEmptyContent) && attempts < maxAttempts) {
          if (is429) {
            const waitMs = ((error as OpenRouterHttpError).retryAfter ?? 5) * 1000
            await sleep(waitMs)
          } else {
            await sleep(800)
          }
          continue
        }
        break
      }
    }
    throw new Error(toGermanError(lastError))
  }

  return {
    async listModels(onlyFree) {
      models = await fetchModels(onlyFree)
      return models
    },
    async refreshModels(onlyFree = true) {
      models = await fetchModels(onlyFree)
      return models
    },
    async chat(options) {
      const modelIds = orderedModels([config.modelId, ...config.fallbackModelIds])
      if (modelIds.length === 0) throw new Error('Es wurde noch kein Modell ausgewählt.')
      const request: ChatRequest = {
        messages: options.messages,
        maxTokens: options.maxTokens,
        temperature: options.temperature,
      }
      return run(modelIds, { ...options, ...request })
    },
    sessionCostUsd() {
      return sessionCostUsd
    },
  }
}

export function formatSessionCost(usd: number): string {
  return formatCostUsd(usd)
}

export function formatUsageTokens(usage: Usage): string {
  return `${formatTokens(usage.totalTokens)} Token`
}

class OpenRouterHttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
    readonly retryAfter?: number,
  ) {
    super(`HTTP ${status}`)
    this.name = 'OpenRouterHttpError'
  }
}

function parseRetryAfter(response: Response): number | undefined {
  const reset = response.headers.get('X-RateLimit-Reset')
  if (reset) {
    const resetMs = parseInt(reset, 10) * 1000
    if (!isNaN(resetMs)) {
      const waitSec = Math.ceil((resetMs - Date.now()) / 1000)
      return Math.max(1, Math.min(waitSec, 60))
    }
  }
  const retryAfter = response.headers.get('Retry-After')
  if (retryAfter) {
    const sec = parseInt(retryAfter, 10)
    if (!isNaN(sec)) return Math.max(1, Math.min(sec, 60))
  }
  return undefined
}

function toGermanError(error: unknown): string {
  if (error instanceof OpenRouterHttpError) return httpErrorText(error.status, error.body, error.retryAfter)
  if (error instanceof Error && error.message) return error.message
  return 'Unbekannter Fehler beim Anfragen des Sprachassistenten.'
}

function httpErrorText(status: number, body: string, retryAfter?: number): string {
  const raw = extractOpenRouterMessage(body)
  const detail = raw ? ` Details: ${raw}` : ''
  const wait = retryAfter ? ` Bitte in ${retryAfter} Sekunden erneut versuchen.` : ''
  switch (status) {
    case 429:
      if (raw.toLowerCase().includes('daily') || raw.toLowerCase().includes('tag')) {
        return `Das Tageslimit der kostenlosen Modelle ist erreicht (50 Anfragen pro Tag ohne Guthaben).${detail}${wait} Tipp: Bei OpenRouter Guthaben aufladen erhöht das Limit.`
      }
      return `Das Minutenlimit ist kurz erschöpft (alle kostenlosen Modelle teilen sich ein Kontingent).${detail}${wait}`
    case 401:
      return 'Der API-Key ist falsch oder wurde abgeleitet. Bitte in den Einstellungen prüfen.'
    case 402:
      return 'Die Kreditkarte/das Guthaben reicht nicht (HTTP 402). Bitte im OpenRouter-Konto prüfen.'
    case 403:
      return 'Keine Berechtigung für dieses Modell (HTTP 403). Bitte Modelle/Freischaltung prüfen.'
    case 404:
      return 'Das angeforderte Modell existiert nicht mehr (HTTP 404). Bitte ein anderes Modell wählen.'
    case 408:
      return `Die Anfrage hat zu lange gewartet (HTTP 408).${detail}`
    case 400:
      return `Ungültige Anfrage (HTTP 400).${detail}`
    default:
      if (status >= 500) return `Der Anbieter hat den Dienst kurz gestört (HTTP ${status}).${detail}`
      return `Fehler beim Kontakt mit dem Anbieter (HTTP ${status}).${detail}`
  }
}

function extractOpenRouterMessage(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } }
    return parsed.error?.message?.slice(0, 300) ?? ''
  } catch {
    return ''
  }
}

async function safeText(response: Response): Promise<string> {
  try {
    return await response.text()
  } catch {
    return ''
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Zeitüberschreitung beim Kontakt mit dem Anbieter.')),
      ms,
    )
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}