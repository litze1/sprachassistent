import { useState } from 'react'
import { createOpenRouter } from '../providers/openrouter'
import { MicButton } from './MicButton'
import { TtsButton } from './TtsButton'
import type { AppSettings } from '../lib/types'
import { SYSTEM_PROMPTS } from '../lib/prompts'

interface Props {
  settings: AppSettings
}

export function NachrichtScreen({ settings }: Props) {
  const [input, setInput] = useState('')
  const [vorher, setVorher] = useState('')
  const [nachher, setNachher] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [bearbeitung, setBearbeitung] = useState<'bereinigen' | 'umformulieren' | 'kuerzen' | 'anweisung' | null>(null)
  const [ton, setTon] = useState('freundlich')
  const [zielSprache, setZielSprache] = useState('Deutsch')
  const [anweisung, setAnweisung] = useState('')

  const provider = settings.apiKey
    ? createOpenRouter({
        apiKey: settings.apiKey,
        modelId: settings.modelId,
        fallbackModelIds: settings.fallbackModelIds,
        useReasoningParam: settings.useReasoningParam,
      })
    : null

  const run = async (systemPrompt: string, text: string) => {
    if (!provider) { setError('Bitte erst API-Key in Einstellungen eingeben.'); return }
    if (!text.trim()) { setError('Bitte Text eingeben.'); return }
    setLoading(true); setError('')
    try {
      const result = await provider.chat({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: text },
        ],
        maxTokens: settings.maxTokensText ?? 2048,
      })
      setNachher(result.content)
      setVorher(text)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fehler')
    } finally {
      setLoading(false)
    }
  }

  const handleBereinigen = () => { setBearbeitung('bereinigen'); run(SYSTEM_PROMPTS.nachrichtBereinigen, input) }
  const handleKuerzen = () => { setBearbeitung('kuerzen'); run(SYSTEM_PROMPTS.nachrichtKuerzen, input) }
  const handleUmformulieren = () => { setBearbeitung('umformulieren'); run(SYSTEM_PROMPTS.nachrichtUmformulieren(ton, zielSprache), input) }
  const handleAnweisung = () => { setBearbeitung('anweisung'); run(SYSTEM_PROMPTS.nachrichtAnweisung(anweisung), input) }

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
          <MicButton lang="de-DE" onText={(t) => setInput((p) => (p ? p + ' ' + t : t))} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button onClick={handleBereinigen} disabled={loading || !input.trim()} className="px-3 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 text-white rounded text-sm">
          Bereinigen
        </button>
        <button onClick={handleKuerzen} disabled={loading || !input.trim()} className="px-3 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 text-white rounded text-sm">
          Kürzen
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
          <label className="block text-xs text-gray-400">Deine Anweisung an die KI</label>
          <textarea
            value={anweisung}
            onChange={(e) => setAnweisung(e.target.value)}
            rows={2}
            className="w-full p-2 bg-gray-800 text-white rounded border border-gray-600 text-sm"
            placeholder="z. B. „Mache den Text höflicher und kürzer.“"
          />
        </div>
      )}

      {error && <p className="text-red-400 text-sm">{error}</p>}
      {loading && <p className="text-sm text-gray-400">Bearbeite…</p>}

      {nachher && (
        <div className="border border-gray-700 rounded bg-gray-900 p-4 space-y-4">
          <div className="flex gap-2 text-xs font-bold text-gray-400 uppercase tracking-wider">
            <span>Vorher</span>
            <span className="flex-grow border-t border-gray-700"></span>
            <span>Nachher</span>
          </div>
          <div className="flex gap-2">
            <div className="flex-grow">
              <p className="text-xs text-gray-500 mb-1">Vorher</p>
              <textarea value={vorher} readOnly className="w-full p-2 bg-gray-950 text-gray-400 rounded border border-gray-800" rows={4} />
            </div>
            <div className="flex-grow">
              <p className="text-xs text-gray-500 mb-1">Nachher</p>
              <div className="flex gap-2 items-end">
                <textarea value={nachher} readOnly className="w-full p-2 text-white rounded border border-gray-600" rows={4} />
                <TtsButton text={nachher} label="Übersetzung vorlesen" />
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => navigator.clipboard.writeText(nachher).then(() => alert('Kopiert.'))}
              className="px-3 py-1 bg-gray-800 rounded text-sm"
            >
              Nachher kopieren
            </button>
            <button
              onClick={async () => {
                try {
                  if (navigator.share) {
                    await navigator.share({ title: 'Nachricht', text: nachher })
                  } else {
                    await navigator.clipboard.writeText(nachher)
                    alert('In Zwischenablage kopiert.')
                  }
                } catch { /* abgebrochen */ }
              }}
              className="px-3 py-1 bg-gray-800 rounded text-sm"
            >
              Teilen
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
