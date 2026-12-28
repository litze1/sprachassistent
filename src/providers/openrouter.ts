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
import type { ModelInfo, ModelPricing, DiagEntry } from '../lib/types'
import { estimateCostUsd, formatCostUsd, formatTokens } from '../lib/cost'
import { normalizeModel } from '../lib/models'

const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1'
const MODEL_LIST_TIMEOUT_MS = 20_000
const CHAT_TIMEOUT_MS = 60_000
const MAX_MODELS = 8
const DIAG_MAX = 20

// Globaler Ringpuffer der letzten Diagnose-Einträge (ohne API-Key).
const diagBuffer: DiagEntry[] = []
export function getDiagnostics(): DiagEntry[] {
  return [...diagBuffer]
}
export function clearDiagnostics(): void {
  diagBuffer.length = 0
}

export interface OpenRouterConfig {
  apiKey: string
  modelId: string
  fallbackModelIds: string[]
  onlyFreeModels?: boolean
  useReasoningParam?: boolean
  baseUrl?: string
  /** Für Tests: ersetzt die fetch-Funktion. */
  fetchImpl?: typeof fetch
  /** Wird nach jedem erfolgreichen Modellaufruf mit Token-Usage aufgerufen. */
  onUsage?: (result: ChatResult, price: ModelPricing | undefined) => void
}

export interface ChatOptions extends ChatRequest {
  /** Optional: Preise pro Modell aus `/models`, für die Kostenanzeige. */
  pricesByModelId?: Record<string, ModelPricing | undefined>
  reasoningEffort?: 'low' | 'medium' | 'high'
  excludeReasoning?: boolean
  jsonSchema?: { name: string; schema: unknown; strict?: boolean }
  jsonObject?: boolean
}

export interface OpenRouterLlm extends LlmProvider {
  /** Lädt/aktualisiert die Modellliste aus OpenRouter. */
  refreshModels(onlyFree?: boolean): Promise<ModelInfo[]>
  /** Gesamtkosten der bisherigen Sitzung. */
  sessionCostUsd(): number
  /** Letzte Diagnose-Einträge (ohne API-Key). */
  diagnostics(): DiagEntry[]
  /** Testet den Key per GET /api/v1/key. */
  testKey(): Promise<{ label: string; limitRemaining?: number; usage?: number }>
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
    const maxTokens = request.maxTokens ?? 1024
    const body: Record<string, unknown> = {
      models: modelsToTry,
      messages: request.messages,
      max_tokens: maxTokens,
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
    }
    // Reasoning-Parameter nur senden, wenn das gewählte Modell ihn unterstützt.
    // Wir prüfen anhand der Modellliste; wenn unbekannt, nicht senden (kein 400/404).
    const modelSupportsReasoning = models.find((m) => m.id === modelsToTry[0])?.supportedParameters?.includes('reasoning')
    if (config.useReasoningParam && modelSupportsReasoning) {
      if (request.reasoningEffort) {
        body.reasoning = { effort: request.reasoningEffort }
      } else if (request.excludeReasoning) {
        body.reasoning = { exclude: true }
      }
    }
    if (request.jsonSchema) {
      body.response_format = {
        type: 'json_schema',
        json_schema: {
          name: request.jsonSchema.name,
          strict: request.jsonSchema.strict ?? true,
          schema: request.jsonSchema.schema,
        },
      }
    } else if (request.jsonObject) {
      body.response_format = { type: 'json_object' }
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

    const rawBody = await safeText(response)
    let payload: any = null
    try { payload = rawBody ? JSON.parse(rawBody) : null } catch { payload = null }

    if (!response.ok) {
      const retryAfter = parseRetryAfter(response)
      const err = payload?.error ?? {}
      const code = err?.code ?? err?.type
      const msg = err?.message ?? ''
      recordDiag({ requestedModel: modelsToTry[0], usedModel: undefined, httpStatus: response.status, errorCode: code, errorMessage: msg, errorMetadata: err?.metadata, success: false })
      throw new OpenRouterHttpError(response.status, rawBody, retryAfter, code, msg, err?.metadata)
    }

    // Fehler auch bei HTTP 200 prüfen
    if (payload?.error) {
      const err = payload.error
      recordDiag({ requestedModel: modelsToTry[0], usedModel: payload?.model, httpStatus: response.status, errorCode: err?.code ?? err?.type, errorMessage: err?.message, errorMetadata: err?.metadata, success: false })
      throw new OpenRouterHttpError(200, rawBody, undefined, err?.code ?? err?.type, err?.message, err?.metadata)
    }
    const choices = payload?.choices
    if (!Array.isArray(choices) || choices.length === 0) {
      recordDiag({ requestedModel: modelsToTry[0], usedModel: payload?.model, httpStatus: response.status, errorCode: 'no_choices', errorMessage: 'Keine choices in der Antwort.', errorMetadata: null, success: false })
      throw new Error('Das Modell lieferte keine Antwort (keine choices).')
    }
    const choice0 = choices[0]
    if (choice0?.error) {
      const err = choice0.error
      recordDiag({ requestedModel: modelsToTry[0], usedModel: payload?.model, httpStatus: response.status, errorCode: err?.code ?? err?.type, errorMessage: err?.message, errorMetadata: err?.metadata, success: false })
      throw new OpenRouterHttpError(200, rawBody, undefined, err?.code ?? err?.type, err?.message, err?.metadata)
    }
    const msg = choice0?.message
    const rawContent = msg?.content
    let content: string | null = null
    let contentType = 'unknown'
    if (typeof rawContent === 'string') {
      content = rawContent
      contentType = 'string'
    } else if (Array.isArray(rawContent)) {
      content = rawContent
        .map((part: any) => (typeof part === 'string' ? part : part?.text ?? part?.content ?? ''))
        .join('')
      contentType = 'array'
    } else if (rawContent === null || rawContent === undefined) {
      contentType = String(rawContent)
    }
    const hasReasoning = !!(msg?.reasoning || msg?.reasoning_content)
    const finishReason = choice0?.finish_reason
    const completionTokens = payload.usage?.completion_tokens ?? 0
    const reasoningTokens = payload.usage?.completion_tokens_details?.reasoning_tokens
    if (!content || !content.trim()) {
      let msg2 = 'Das Modell lieferte keinen Text.'
      if (finishReason === 'length') {
        msg2 = 'Das Modell hat sein Token-Limit zum Nachdenken verbraucht.'
      }
      recordDiag({
        requestedModel: modelsToTry[0],
        usedModel: payload?.model,
        httpStatus: response.status,
        errorCode: 'empty_content',
        errorMessage: msg2,
        errorMetadata: null,
        finishReason,
        contentLength: content?.length ?? 0,
        contentType,
        hasReasoning,
        completionTokens,
        reasoningTokens,
        maxTokens,
        rawSnippet: rawBody.slice(0, 300),
        success: false,
      })
      throw new Error(msg2)
    }

    const usedModelId = payload.model || modelsToTry[0]
    const promptTokens = payload.usage?.prompt_tokens ?? 0
    const usage: Usage = {
      promptTokens,
      completionTokens,
      totalTokens: payload.usage?.total_tokens ?? promptTokens + completionTokens,
      promptCacheReadTokens: payload.usage?.prompt_tokens_details?.cached_tokens ?? 0,
    }
    recordDiag({
      requestedModel: modelsToTry[0],
      usedModel: usedModelId,
      httpStatus: response.status,
      errorCode: undefined,
      errorMessage: undefined,
      errorMetadata: undefined,
      finishReason,
      contentLength: content.length,
      contentType,
      hasReasoning,
      completionTokens,
      reasoningTokens,
      maxTokens,
      rawSnippet: rawBody.slice(0, 300),
      success: true,
    })
    return { content: content!, modelId: usedModelId, usage }
  }

  async function run(modelsToTry: string[], options: ChatOptions): Promise<ChatResult> {
    let lastError: unknown = null
    let attempts = 0
    const maxAttempts = 2 // Erstversuch + maximal ein Wiederholungsversuch

    // Nur bei leerem Inhalt: nächstes Modell aus der Fallback-Liste probieren.
    let triedModels = [...modelsToTry]

    while (attempts < maxAttempts) {
      attempts++
      try {
        const result = await requestChat(triedModels, {
          messages: options.messages,
          maxTokens: options.maxTokens,
          temperature: options.temperature,
          reasoningEffort: options.reasoningEffort,
          excludeReasoning: options.excludeReasoning,
          jsonSchema: options.jsonSchema,
          jsonObject: options.jsonObject,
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
        const isEmptyContent = error instanceof Error && (error.message.includes('lieferte keinen Text') || error.message.includes('Token-Limit zum Nachdenken'))
        if (is429 && attempts < maxAttempts) {
          const waitMs = ((error as OpenRouterHttpError).retryAfter ?? 5) * 1000
          await sleep(waitMs)
          continue
        }
        // Leere Antwort: einmal mit dem nächsten Modell aus der Fallback-Liste.
        if (isEmptyContent && attempts < maxAttempts && triedModels.length > 1) {
          triedModels = triedModels.slice(1)
          await sleep(400)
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
    diagnostics() {
      return getDiagnostics()
    },
    async testKey() {
      const response = await withTimeout(
        fetchImpl(`${baseUrl}/auth/key`, {
          headers: {
            'Authorization': `Bearer ${config.apiKey}`,
            'Content-Type': 'application/json',
          },
        }),
        MODEL_LIST_TIMEOUT_MS,
      )
      if (!response.ok) {
        const text = await safeText(response)
        const retryAfter = parseRetryAfter(response)
        throw new OpenRouterHttpError(response.status, text, retryAfter)
      }
      const payload = (await response.json()) as { data?: { label?: string; limit_remaining?: number; usage?: number } }
      return {
        label: payload?.data?.label ?? '',
        limitRemaining: payload?.data?.limit_remaining,
        usage: payload?.data?.usage,
      }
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
    readonly code?: string | number,
    readonly apiMessage?: string,
    readonly metadata?: unknown,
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
      if (raw.toLowerCase().includes('no endpoints found')) {
        return `Das Modell unterstützt die angefragten Parameter nicht (No endpoints found).${detail}`
      }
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

function recordDiag(entry: Omit<DiagEntry, 'at'> & { at?: string }): void {
  const full: DiagEntry = { at: entry.at ?? new Date().toISOString(), ...entry } as DiagEntry
  diagBuffer.unshift(full)
  if (diagBuffer.length > DIAG_MAX) diagBuffer.length = DIAG_MAX
}