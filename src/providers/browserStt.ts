import type { SttProvider } from './stt'

export function createBrowserStt(): SttProvider {
  const SR: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
  let rec: any = null
  return {
    isSupported() { return !!SR },
    async isLanguageAvailable(_lang: string) {
      return !!SR
    },
    async start(options, onEvent) {
      if (!SR) throw new Error('Spracherkennung wird in diesem Browser nicht unterstützt.')
      rec = new SR()
      rec.lang = options.lang
      rec.interimResults = options.interimResults ?? true
      rec.continuous = true
      rec.onresult = (e: any) => {
        let final = ''
        let interim = ''
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const t = e.results[i][0].transcript
          if (e.results[i].isFinal) final += t
          else interim += t
        }
        if (final) onEvent({ text: final, final: true })
        else if (interim) onEvent({ text: interim, final: false })
      }
      rec.onerror = (e: any) => {
        const code = e?.error
        let msg = 'Fehler bei der Spracherkennung.'
        if (code === 'not-allowed' || code === 'service-not-allowed') msg = 'Mikrofonzugriff verweigert. Bitte in den Browser-Einstellungen erlauben.'
        else if (code === 'no-speech') msg = 'Keine Sprache erkannt.'
        else if (code === 'network') msg = 'Netzwerkfehler bei der Spracherkennung.'
        else if (code === 'language-not-supported') msg = 'Sprache wird nicht unterstützt.'
        throw new Error(msg)
      }
      rec.start()
    },
    stop() {
      try { rec?.stop() } catch { /* ignore */ }
      rec = null
    },
  }
}