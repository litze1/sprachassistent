/**
 * Browser-TTS-Provider über window.speechSynthesis (native Sprachausgabe des Geräts).
 * Keine externen Dependencies, kein API-Aufruf an Dritte.
 */

export interface TtsVoice {
  lang: string
  name: string
  local?: boolean
}

export interface TtsProvider {
  listVoices(lang: string): Promise<TtsVoice[]>
  speak(text: string, lang: string, opts?: { rate?: number; signal?: AbortSignal }): Promise<void>
  stop(): void
  resolveVoice(lang: string): Promise<TtsVoice | null>
}

export function createBrowserTts(): TtsProvider {
  const synth =
    typeof window !== 'undefined' && window.speechSynthesis ? window.speechSynthesis : null

  let currentUtterance: SpeechSynthesisUtterance | null = null

  function loadVoices(): TtsVoice[] {
    if (!synth) return []
    return (synth.getVoices() as SpeechSynthesisVoice[]).map((v) => ({
      lang: v.lang,
      name: v.name,
      local: v.localService,
    }))
  }

  function pickVoice(lang: string): SpeechSynthesisVoice | null {
    if (!synth) return null
    const voices = synth.getVoices() as SpeechSynthesisVoice[]
    const exact = voices.find((v) => v.lang === lang)
    if (exact) return exact
    const startsWith = voices.find((v) => v.lang.startsWith(lang.split('-')[0]))
    if (startsWith) return startsWith
    const local = voices.find((v) => v.localService)
    return local ?? voices[0] ?? null
  }

  return {
    async listVoices(lang: string): Promise<TtsVoice[]> {
      const all = loadVoices()
      return lang ? all.filter((v) => v.lang.startsWith(lang.split('-')[0])) : all
    },

    async speak(text: string, lang: string, opts = {}): Promise<void> {
      if (!synth) throw new Error('Sprachausgabe wird von diesem Browser nicht unterstützt.')
      this.stop()
      return new Promise((resolve, reject) => {
        const utterance = new SpeechSynthesisUtterance(text)
        utterance.lang = lang
        const voice = pickVoice(lang)
        if (voice) utterance.voice = voice
        if (typeof opts.rate === 'number') utterance.rate = opts.rate
        currentUtterance = utterance

        utterance.onend = () => {
          if (currentUtterance === utterance) currentUtterance = null
          resolve()
        }
        utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
          if (currentUtterance === utterance) currentUtterance = null
          reject(new Error(`Sprachausgabe fehlgeschlagen (${event.error}).`))
        }
        if (opts.signal) {
          const abort = () => {
            try { synth.cancel() } catch { /* ignore */ }
            if (currentUtterance === utterance) currentUtterance = null
            resolve()
          }
          opts.signal.addEventListener('abort', abort, { once: true })
        }
        try {
          synth.speak(utterance)
        } catch (err) {
          if (currentUtterance === utterance) currentUtterance = null
          reject(err instanceof Error ? err : new Error('Sprachausgabe konnte nicht gestartet werden.'))
        }
      })
    },

    stop(): void {
      if (!synth) return
      try { synth.cancel() } catch { /* ignore */ }
      currentUtterance = null
    },

    async resolveVoice(lang: string): Promise<TtsVoice | null> {
      const v = pickVoice(lang)
      return v ? { lang: v.lang, name: v.name, local: v.localService } : null
    },
  }
}
