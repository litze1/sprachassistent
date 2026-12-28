export type Mode = 'liste' | 'nachricht' | 'termin' | 'uebersetzen'

export type Theme = 'system' | 'dark' | 'light'

export interface ModelPricing {
  /** Preis pro Token in USD (0 = kostenlos/unbekannt). */
  prompt: number
  completion: number
  promptCacheRead?: number
}

export interface ModelInfo {
  id: string
  name: string
  /** Kostet das Modell nichts (OpenRouter-Modell mit 0 Preis). */
  isFree: boolean
  pricing: ModelPricing
  contextLength?: number
  /** Vom Modell unterstützte Parameter (z.B. response_format, structured_outputs). */
  supportedParameters?: string[]
}

export interface DiagEntry {
  at: string
  requestedModel: string
  usedModel?: string
  httpStatus?: number
  errorCode?: string | number
  errorMessage?: string
  errorMetadata?: unknown
  finishReason?: string
  contentLength?: number
  contentType?: string
  hasReasoning?: boolean
  completionTokens?: number
  reasoningTokens?: number
  maxTokens?: number
  rawSnippet?: string
  success: boolean
}

export interface AppSettings {
  /** OpenRouter API-Key – bleibt NUR lokal, nie in Exports, nie im Log. */
  apiKey: string
  modelId: string
  /** Geordneter Fallback: erst `modelId`, dann diese IDs. */
  fallbackModelIds: string[]
  /** Nur kostenlose Modelle in der Auswahl anzeigen (standardmäßig an). */
  onlyFreeModels: boolean
  theme: Theme
  /** Zuletzt verwendeter Modus. */
  lastMode: Mode
  /** Erweitert: max_tokens pro Anfrage (Text/Nachricht/Übersetzen/Liste/Termin). */
  maxTokensText?: number
  maxTokensList?: number
  /** Reasoning-Parameter senden, wenn das Modell ihn unterstützt. */
  useReasoningParam?: boolean
  /** Format für geteilte Listen. */
  shareListFormat?: 'dash' | 'checkbox' | 'numbered'
}

export interface HistoryEntry {
  id: string
  at: string
  mode: Mode
  prompt: string
  result: string
  modelId: string
  /** Tokens/geschätzte Kosten, falls verfügbar. */
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number; estimatedCostUsd: number }
}

export const STORAGE_KEYS = {
  settings: 'sprachassistent.settings',
  history: 'sprachassistent.history',
} as const

export const DEFAULT_SETTINGS: AppSettings = {
  apiKey: '',
  modelId: '',
  fallbackModelIds: [],
  onlyFreeModels: true,
  theme: 'system',
  lastMode: 'liste',
  maxTokensText: 2048,
  maxTokensList: 2048,
  useReasoningParam: true,
}