export interface TtsVoice {
  /** Browser-Identität, z. B. de-DE... */
  lang: string
  name: string
  local?: boolean
}

export interface TtsProvider {
  /** Verfügbare Stimmen (nativer TTS des Geräts). */
  listVoices(lang: string): Promise<TtsVoice[]>
  /** Liest Text vor; `signal` bricht die Wiedergabe ab. */
  speak(text: string, lang: string, opts?: { rate?: number; signal?: AbortSignal }): Promise<void>
  /** Stoppt die aktuelle Wiedergabe. */
  stop(): void
  /** Entscheidet die Sprache, die TTS wirklich spricht. */
  resolveVoice(lang: string): Promise<TtsVoice | null>
}