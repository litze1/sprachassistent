/**
 * Provider-Interface für die Sprachsteuerung (OpenRouter LLM).
 * Ein Tausch gegen einen anderen LLM-Anbieter sollte nur dieses Modul und eine
 * Implementierung unter `providers/` berühren.
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface Usage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
  /** Tokens, die aus dem Cache gelesen wurden (falls der Anbieter meldet). */
  promptCacheReadTokens?: number
}

export interface ChatResult {
  /** Rohtext aus dem Modell. */
  content: string
  modelId: string
  usage: Usage
}

export interface ChatRequest {
  messages: ChatMessage[]
  /** `max_tokens` bewusst klein halten; die Modelle antworten kurz. */
  maxTokens?: number
  temperature?: number
  /** Structured Outputs: JSON-Schema mit strict:true. */
  jsonSchema?: { name: string; schema: unknown; strict?: boolean }
  /** Wenn gesetzt, wird response_format=json_object genutzt (Fallback). */
  jsonObject?: boolean
  /** Reasoning-Aufwand (low/medium/high), falls das Modell es unterstützt. */
  reasoningEffort?: 'low' | 'medium' | 'high'
  /** Reasoning aus der Antwort ausschließen, falls unterstützt. */
  excludeReasoning?: boolean
}

export interface LlmProvider {
  /** Listet alle verfügbaren Modelle (mit Preisen) aus OpenRouter. */
  listModels(onlyFree: boolean): Promise<ModelInfo[]>
  /** Antwortet mit Text und Token-/Kosten-Information. */
  chat(request: ChatRequest): Promise<ChatResult>
}

export interface ModelInfo {
  id: string
  name: string
  isFree: boolean
  pricing: { prompt: number; completion: number; promptCacheRead?: number }
  contextLength?: number
}