import { useCallback, useState } from 'react'
import { createOpenRouter } from '../providers/openrouter'
import { MicButton } from './MicButton'
import { TtsButton } from './TtsButton'
import type { AppSettings } from '../lib/types'
import {
  FOCUS_LABELS,
  LENGTH_LABELS,
  nachrichtBereinigen,
  summarizeUserMessage,
  type DocumentType,
  type SummarizeFocus,
  type SummarizeLength,
} from '../lib/prompts'
import {
  ZusammenfassungFehler,
  estimateAnfragen,
  paidFallbackWarning,
  zusammenfassen,
  type ZusammenfassungProgress,
} from '../lib/zusammenfassen'
import type { ModelInfo } from '../lib/types'

interface Props {
  settings: AppSettings
  availableModels?: ModelInfo[]
}

export function NachrichtScreen({ settings, availableModels = [] }: Props) {
  const [input, setInput] = useState('')
  const [ergebnis, setErgebnis] = useState('')
  const [vorher, setVorher] = useState('')
  const [bearbeitung, setBearbeitung] = useState<'bereinigen' | 'umformulieren' | 'zusammenfassen' | 'anweisung' | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [fortschritt, setFortschritt] = useState<ZusammenfassungProgress | null>(null)
  const [zusammenfassungFehler, setZusammenfassungFehler] = useState<ZusammenfassungFehler | null>(null)
  const [zusammenfassenKostenWarnung, setZusammenfassenKostenWarnung] = useState<string | null>(null)
  const [ton, setTon] = useState('freundlich')
  const [zielSprache, setZielSprache] = useState('Deutsch')
  const [anweisung, setAnweisung] = useState('')
  const [länge, setLänge] = useState<SummarizeLength>('mittel')
  const [fokus, setFokus] = useState<SummarizeFocus>('kernaussagen')
  const [dokumentTyp, setDokumentTyp] = useState<DocumentType>('message')
  const [mapReduceGrenzwert, setMapReduceGrenzwert] = useState(3000)

  const provider = settings.apiKey
    ? createOpenRouter({
        apiKey: settings.apiKey,
        modelId: settings.modelId,
        fallbackModelIds: settings.fallbackModelIds,
        useReasoningParam: settings.useReasoningParam,
      })
    : null

  const refreshAngebotsWarnung = useCallback(() => {
    if (!availableModels.length) {
      setZusammenfassenKostenWarnung(null)
      return
    }
    setZusammenfassenKostenWarnung(
      paidFallbackWarning(availableModels, settings.fallbackModelIds),
    )
  }, [availableModels, settings.fallbackModelIds])

  const run = async (systemPrompt: string, text: string) => {
    if (!provider) { setError('Bitte erst API-Key in Einstellungen eingeben.'); return }
    if (!text.trim()) { setError('Bitte Text eingeben.'); return }
    setLoading(true); setError('')
    setZusammenfassungFehler(null)
    setFortschritt(null)
    try {
      const result = await provider.chat({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: summarizeUserMessage(text) },
        ],
        maxTokens: settings.maxTokensText ?? 2048,
      })
      setErgebnis(result.content)
      setVorher(text)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fehler')
    } finally {
      setLoading(false)
    }
  }

  const handleBereinigen = () => {
    setBearbeitung('bereinigen')
    run(nachrichtBereinigen(), input)
  }

  const handleUmformulieren = () => {
    setBearbeitung('umformulieren')
    run(
      `Du bist ein Assistent, der Texte umformuliert.\nREGELN:\n- Formuliere den Text im Tonfall "${ton}" um.\n- Zielsprache: ${zielSprache}.\n- Verändere keine Fakten, Daten, Namen oder Zusagen. Erfinde nichts.\n- Gib NUR den umformulierten Text zurück, ohne Einleitung.`,
      input,
    )
  }

  const handleAnweisung = () => {
    setBearbeitung('anweisung')
    run(
      `Du bist ein Assistent, der einen Text nach folgender Anweisung bearbeitet:\n"${anweisung}"\nREGELN:\n- Halte dich strikt an die Anweisung.\n- Erfinde keine zusätzlichen Fakten, Namen, Zahlen oder Zusagen.\n- Gib NUR das Ergebnis zurück.`,
      input,
    )
  }

  const startZusammenfassen = useCallback(
    async (resume?: { sectionIndex: number; partialTexts: string[] }) => {
      if (!provider) {
        setError('Bitte erst API-Key in Einstellungen eingeben.')
        return
      }
      if (!input.trim()) {
        setError('Bitte Text eingeben.')
        return
      }
      setLoading(true)
      setError('')
      setZusammenfassungFehler(null)
      setFortschritt({ phase: 'map', calls: 0, estimatedCalls: estimateAnfragen(input, { mapReduceMinWords: mapReduceGrenzwert }), partialText: '' })

      const maxTokensPerCall = Math.max(2048, settings.maxTokensText ?? 2048)
      try {
        const result = await zusammenfassen(provider, {
          text: input,
          length: länge,
          focus: fokus,
          documentType: dokumentTyp,
          maxTokensPerCall,
          mapReduceMinWords: mapReduceGrenzwert,
          resumeFrom: resume,
          onProgress: (progress) => setFortschritt(progress),
        })
        setErgebnis(result.text)
        setVorher(input)
        setBearbeitung('zusammenfassen')
      } catch (e) {
        if (e instanceof ZusammenfassungFehler) {
          setZusammenfassungFehler(e)
          setError(`Abschnitt ${e.failedSectionIndex} von ${e.totalSections} konnte nicht zusammengefasst werden.`)
        } else {
          setError(e instanceof Error ? e.message : 'Fehler')
        }
      } finally {
        setLoading(false)
      }
    },
    [provider, input, länge, fokus, dokumentTyp, settings.maxTokensText, mapReduceGrenzwert],
  )

  const handleZusammenfassen = () => {
    refreshAngebotsWarnung()
    void startZusammenfassen()
  }

  const tryContinue = () => {
    if (!zusammenfassungFehler) return
    if (zusammenfassungFehler.phase === 'merge') {
      void startZusammenfassen({ sectionIndex: zusammenfassungFehler.totalSections + 1, partialTexts: zusammenfassungFehler.partialTexts })
    } else {
      void startZusammenfassen({ sectionIndex: zusammenfassungFehler.failedSectionIndex, partialTexts: zusammenfassungFehler.partialTexts })
    }
  }

  const shareCurrent = async () => {
    const text = ergebnis
    if (!text.trim()) return
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Zusammenfassung', text })
      } else {
        await navigator.clipboard.writeText(text)
        alert('In Zwischenablage kopiert.')
      }
    } catch {
      /* abgebrochen */
    }
  }

  const copyCurrent = async () => {
    const text = ergebnis
    if (!text.trim()) return
    try {
      await navigator.clipboard.writeText(text)
      alert('Kopiert.')
    } catch {
      alert('Zwischenablage nicht verfügbar.')
    }
  }

  const handleShareInput = async () => {
    const text = input
    if (!text.trim()) return
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Diktat', text })
      } else {
        await navigator.clipboard.writeText(text)
        alert('In Zwischenablage kopiert.')
      }
    } catch { /* abgebrochen */ }
  }

  const handleCopyInput = async () => {
    const text = input
    if (!text.trim()) return
    try {
      await navigator.clipboard.writeText(text)
      alert('Kopiert.')
    } catch {
      alert('Zwischenablage nicht verfügbar.')
    }
  }

  const vorherWortzahl = vorher ? vorher.trim().split(/\s+/).length : 0
  const nachherWortzahl = ergebnis ? ergebnis.trim().split(/\s+/).length : 0

  return (
    <div className="p-4 space-y-4 max-w-2xl mx-auto">
      <h2 className="text-xl font-bold">Nachricht</h2>

      <div className="space-y-2">
        <label className="block text-sm font-medium">Text (Diktat oder Tippen)</label>
        <div className="flex gap-2 items-start">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={4}
            className="flex-grow p-2 bg-gray-900 text-white rounded border border-gray-700"
            placeholder="Nachrichtentext eingeben oder diktieren…"
          />
          <div className="flex flex-col gap-2">
            <MicButton lang="de-DE" onText={(t) => setInput((p) => (p ? p + ' ' + t : t))} />
            <button
              onClick={handleCopyInput}
              disabled={!input.trim()}
              title="Eingabe kopieren"
              className="p-2 bg-gray-800 hover:bg-gray-700 disabled:bg-gray-700/50 disabled:text-gray-500 rounded text-xs"
            >
              📋
            </button>
            <button
              onClick={handleShareInput}
              disabled={!input.trim()}
              title="Eingabe teilen"
              className="p-2 bg-gray-800 hover:bg-gray-700 disabled:bg-gray-700/50 disabled:text-gray-500 rounded text-xs"
            >
              🔗
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button onClick={handleBereinigen} disabled={loading || !input.trim()} className="px-3 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 text-white rounded text-sm">
          Bereinigen
        </button>
        <button onClick={handleZusammenfassen} disabled={loading || !input.trim()} className="px-3 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 text-white rounded text-sm">
          Zusammenfassen
        </button>
        <button onClick={handleUmformulieren} disabled={loading || !input.trim()} className="px-3 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 text-white rounded text-sm">
          Umformulieren
        </button>
        <button onClick={handleAnweisung} disabled={loading || !input.trim() || !anweisung.trim()} className="px-3 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 text-white rounded text-sm">
          Eigene Anweisung
        </button>
      </div>

      {bearbeitung === 'umformulieren' && (
        <div className="space-y-2 p-3 bg-gray-900 rounded border border-gray-700">
          <label className="block text-xs text-gray-400">Tonfall</label>
          <select value={ton} onChange={(e) => setTon(e.target.value)} className="w-full p-2 bg-gray-800 text-white rounded border border-gray-600 text-sm">
            <option value="freundlich">Freundlich</option>
            <option value="formell">Formell</option>
            <option value="locker">Locker</option>
            <option value="entschuldigend">Entschuldigend</option>
            <option value="bestimmend">Bestimmend</option>
          </select>
          <label className="block text-xs text-gray-400 mt-2">Zielsprache</label>
          <select value={zielSprache} onChange={(e) => setZielSprache(e.target.value)} className="w-full p-2 bg-gray-800 text-white rounded border border-gray-600 text-sm">
            <option value="Deutsch">Deutsch</option>
            <option value="Englisch">Englisch</option>
            <option value="Spanisch">Spanisch</option>
          </select>
        </div>
      )}

      {bearbeitung === 'anweisung' && (
        <div className="space-y-2 p-3 bg-gray-900 rounded border border-gray-700">
          <label htmlFor="anweisung-feld" className="block text-xs text-gray-400">
            Deine Anweisung
          </label>
          <textarea
            id="anweisung-feld"
            value={anweisung}
            onChange={(e) => setAnweisung(e.target.value)}
            rows={3}
            placeholder="z. B. „Nenne nur die drei wichtigsten Punkte“ oder „Schreibe eine kurze E-Mail-Antwort“."
            className="w-full p-2 bg-gray-950 text-white rounded border border-gray-700"
          />
        </div>
      )}

      <div className="space-y-2 p-3 bg-gray-900 rounded border border-gray-700">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-gray-400">Zusammenfassen:</span>
          <select value={länge} onChange={(e) => setLänge(e.target.value as SummarizeLength)} className="p-1 bg-gray-800 text-white rounded border border-gray-600 text-xs">
            <option value="kurz">{LENGTH_LABELS.kurz}</option>
            <option value="mittel">{LENGTH_LABELS.mittel}</option>
            <option value="ausfuehlrlich">{LENGTH_LABELS.ausfuehlrlich}</option>
          </select>
          <select value={fokus} onChange={(e) => setFokus(e.target.value as SummarizeFocus)} className="p-1 bg-gray-800 text-white rounded border border-gray-600 text-xs">
            <option value="kernaussagen">{FOCUS_LABELS.kernaussagen}</option>
            <option value="entscheidungen">{FOCUS_LABELS.entscheidungen}</option>
            <option value="offene-fragen">{FOCUS_LABELS['offene-fragen']}</option>
          </select>
          <select value={dokumentTyp} onChange={(e) => setDokumentTyp(e.target.value as DocumentType)} className="p-1 bg-gray-800 text-white rounded border border-gray-600 text-xs">
            <option value="message">Nachricht</option>
            <option value="transcript">Transkript</option>
          </select>
        </div>
        <label className="flex items-center gap-2 text-xs text-gray-400">
          <input
            type="number"
            min={3000}
            step={500}
            value={mapReduceGrenzwert}
            onChange={(e) => setMapReduceGrenzwert(Math.max(3000, Number(e.target.value) || 3000))}
            className="w-20 p-1 bg-gray-800 text-white rounded border border-gray-600"
            aria-label="Ab dieser Wortzahl wird Map-Reduce genutzt"
          />
          Wörtern ab Map-Reduce (mind. 3.000)
        </label>
        {zusammenfassenKostenWarnung && (
          <p className="text-xs text-yellow-300 bg-yellow-950/50 border border-yellow-900 rounded p-2">
            {zusammenfassenKostenWarnung}
          </p>
        )}
        <p className="text-xs text-gray-500">
          Ab {mapReduceGrenzwert.toLocaleString('de-DE')} Wörtern werden die Abschnitte einzeln zusammengefasst und dann zusammengeführt (Anfragen nacheinander). Vorher zeigt die App die Zahl der Anfragen an.
        </p>
      </div>

      {error && <p className="text-red-400 text-sm">{error}</p>}
      {loading && <p className="text-sm text-gray-400">Bearbeite…</p>}
      {fortschritt && fortschritt.currentSection && (
        <p className="text-sm text-gray-400">
          Abschnitt {fortschritt.currentSection} von {fortschritt.totalSections}
          {' · '}Anfragen {fortschritt.calls} von ca. {fortschritt.estimatedCalls}
        </p>
      )}

      {zusammenfassungFehler && (
        <div className="p-3 bg-red-950/40 rounded border border-red-900 space-y-2">
          <p className="text-sm text-red-300">
            {zusammenfassungFehler.phase === 'merge'
              ? 'Die Zusammenführung der Teilergebnisse konnte nicht erfolgen.'
              : `Abschnitt ${zusammenfassungFehler.failedSectionIndex} von ${zusammenfassungFehler.totalSections} konnte nicht zusammengefasst werden.`}
          </p>
          {zusammenfassungFehler.partialTexts.length > 0 && (
            <details>
              <summary className="text-xs text-gray-400 cursor-pointer">
                Bereits erreichte Teilergebnisse ({zusammenfassungFehler.partialTexts.length})
              </summary>
              <div className="mt-2 space-y-2">
                {zusammenfassungFehler.partialTexts.map((part, i) => (
                  <div key={i} className="p-2 bg-gray-950 rounded border border-gray-800 whitespace-pre-wrap text-sm">
                    {part}
                  </div>
                ))}
              </div>
            </details>
          )}
          <button onClick={tryContinue} className="px-3 py-1 bg-gray-800 hover:bg-gray-700 rounded text-sm">
            Erneut versuchen
          </button>
        </div>
      )}

      <div className="border border-gray-700 rounded bg-gray-900 p-4 space-y-4">
        <div className="flex gap-2 text-xs font-bold text-gray-400 uppercase tracking-wider">
          <span>Vorher</span>
          <span className="flex-grow border-t border-gray-700"></span>
          <span>Nachher</span>
        </div>
        <div className="flex gap-2">
          <div className="flex-grow">
            <p className="text-xs text-gray-500 mb-1">
              Vorher {vorherWortzahl > 0 ? `(${vorherWortzahl} Wörter)` : ''}
            </p>
            <textarea
              value={vorher}
              readOnly
              className="w-full p-2 bg-gray-950 text-gray-400 rounded border border-gray-800"
              rows={4}
            />
          </div>
          <div className="flex-grow">
            <p className="text-xs text-gray-500 mb-1">
              Nachher {nachherWortzahl > 0 ? `(${nachherWortzahl} Wörter)` : ''}
            </p>
            <textarea
              value={ergebnis}
              onChange={(e) => setErgebnis(e.target.value)}
              placeholder="Ergebnis erscheint hier… (bearbeitbar)"
              className="w-full p-2 text-white rounded border border-gray-600"
              rows={4}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <TtsButton text={ergebnis} label="Ergebnis vorlesen" />
          <button
            onClick={copyCurrent}
            disabled={!ergebnis.trim()}
            className="px-3 py-1 bg-gray-800 hover:bg-gray-700 disabled:bg-gray-700/50 disabled:text-gray-500 rounded text-sm"
          >
            Kopieren
          </button>
          <button
            onClick={shareCurrent}
            disabled={!ergebnis.trim()}
            className="px-3 py-1 bg-gray-800 hover:bg-gray-700 disabled:bg-gray-700/50 disabled:text-gray-500 rounded text-sm"
          >
            Teilen
          </button>
        </div>
      </div>
    </div>
  )
}