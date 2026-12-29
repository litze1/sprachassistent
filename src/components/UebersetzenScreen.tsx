import { useState } from 'react'
import { createOpenRouter, getDiagnostics } from '../providers/openrouter'
import { MicButton } from './MicButton'
import { TtsButton } from './TtsButton'
import type { AppSettings, DiagEntry } from '../lib/types'
import { SYSTEM_PROMPTS } from '../lib/prompts'

function DiagnoseBlock() {
  const diag: DiagEntry[] = getDiagnostics()
  const last = diag[0]
  if (!last) return <p className="text-xs text-gray-500">Noch keine Diagnose-Einträge.</p>

  return (
    <div className="space-y-1 text-xs">
      <div className="flex gap-2">
        <span className={`font-bold ${last.success ? 'text-green-400' : 'text-red-400'}`}>
          {last.success ? 'Erfolg' : 'Fehler'}
        </span>
        <span>{last.requestedModel}</span>
        {last.usedModel && <span>→ {last.usedModel}</span>}
        <span>{last.httpStatus ?? '–'}</span>
      </div>
      {last.finishReason !== undefined && <div>Finish: {last.finishReason}</div>}
      {last.contentLength !== undefined && <div>Content-Length: {last.contentLength}</div>}
      {last.completionTokens !== undefined && <div>Token: {last.completionTokens} (max {last.maxTokens ?? '–'})</div>}
      {last.errorMessage && <div className="text-red-400">{last.errorMessage}</div>}
      {last.rawSnippet && (
        <div className="bg-gray-950 border border-gray-800 rounded p-1 overflow-x-auto text-[10px] text-gray-400 break-all">
          {last.rawSnippet}
        </div>
      )}
    </div>
  )
}

interface Props {
  settings: AppSettings
}

export function UebersetzenScreen({ settings }: Props) {
  const [input, setInput] = useState('')
  const [output, setOutput] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [zielSprache, setZielSprache] = useState('Englisch')

  const ttsLang: Record<string, string> = {
    Englisch: 'en-GB',
    Spanisch: 'es-ES',
    Deutsch: 'de-DE',
    Französisch: 'fr-FR',
    Italienisch: 'it-IT',
  }

  const provider = settings.apiKey
    ? createOpenRouter({
        apiKey: settings.apiKey,
        modelId: settings.modelId,
        fallbackModelIds: settings.fallbackModelIds,
        useReasoningParam: settings.useReasoningParam,
      })
    : null

  const handleUebersetzen = async () => {
    if (!provider) { setError('Bitte erst API-Key in Einstellungen eingeben.'); return }
    if (!input.trim()) { setError('Bitte Text eingeben.'); return }
    setLoading(true); setError('')
    try {
      const result = await provider.chat({
        messages: [
          { role: 'system', content: SYSTEM_PROMPTS.uebersetzen(zielSprache) },
          { role: 'user', content: input },
        ],
        maxTokens: settings.maxTokensText ?? 2048,
      })
      setOutput(result.content)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fehler')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="p-4 space-y-4 max-w-2xl mx-auto">
      <h2 className="text-xl font-bold">Übersetzen</h2>

      <div className="space-y-2">
        <label className="block text-sm font-medium">Quelltext (Diktat oder Tippen)</label>
        <div className="flex gap-2 items-start">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={4}
            className="flex-grow p-2 bg-gray-900 text-white rounded border border-gray-700"
            placeholder="Text eingeben oder diktieren…"
          />
          <div className="flex flex-col gap-2">
            <MicButton lang="de-DE" onText={(t) => setInput((p) => (p ? p + ' ' + t : t))} />
            <button
              onClick={() => {
                if (!input.trim()) return
                navigator.clipboard.writeText(input).then(() => alert('Kopiert.'))
              }}
              disabled={!input.trim()}
              title="Eingabe kopieren"
              className="p-2 bg-gray-800 hover:bg-gray-700 disabled:bg-gray-700/50 disabled:text-gray-500 rounded text-xs"
            >
              📋
            </button>
            <button
              onClick={async () => {
                if (!input.trim()) return
                try {
                  if (navigator.share) {
                    await navigator.share({ title: 'Quelltext', text: input })
                  } else {
                    await navigator.clipboard.writeText(input)
                    alert('In Zwischenablage kopiert.')
                  }
                } catch { /* ignore */ }
              }}
              disabled={!input.trim()}
              title="Eingabe teilen"
              className="p-2 bg-gray-800 hover:bg-gray-700 disabled:bg-gray-700/50 disabled:text-gray-500 rounded text-xs"
            >
              🔗
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-2 p-3 bg-gray-900 rounded border border-gray-700">
        <label className="block text-xs text-gray-400">Zielsprache</label>
        <select value={zielSprache} onChange={(e) => setZielSprache(e.target.value)} className="w-full p-2 bg-gray-800 text-white rounded border border-gray-600 text-sm">
          <option value="Englisch">Englisch</option>
          <option value="Spanisch">Spanisch</option>
          <option value="Deutsch">Deutsch</option>
          <option value="Französisch">Französisch</option>
          <option value="Italienisch">Italienisch</option>
        </select>
      </div>

      <button
        onClick={handleUebersetzen}
        disabled={loading || !input.trim()}
        className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 text-white rounded"
      >
        {loading ? 'Übersetzt…' : 'Übersetzen'}
      </button>
      {error && <p className="text-red-400 text-sm">{error}</p>}

      {output && (
        <>
          <div className="border border-gray-700 rounded bg-gray-900 p-4 space-y-3">
          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Übersetzung ({zielSprache})</p>
          <div className="flex gap-2 items-end">
            <textarea value={output} readOnly className="w-full p-2 text-white rounded border border-gray-600" rows={4} />
            <TtsButton text={output} lang={ttsLang[zielSprache]} label="Übersetzung vorlesen" />
          </div>
          <button
            onClick={() => navigator.clipboard.writeText(output).then(() => alert('Kopiert.'))}
            className="px-3 py-1 bg-gray-800 rounded text-sm"
          >
            Übersetzung kopieren
          </button>
          <button
            onClick={async () => {
              try {
                if (navigator.share) {
                  await navigator.share({ title: 'Übersetzung', text: output })
                } else {
                  await navigator.clipboard.writeText(output)
                  alert('In Zwischenablage kopiert.')
                }
              } catch { /* abgebrochen */ }
            }}
            className="px-3 py-1 bg-gray-800 rounded text-sm"
          >
            Teilen
          </button>
        </div>

        <details className="mt-3 p-3 bg-gray-900 rounded border border-gray-700">
          <summary className="text-xs font-bold text-gray-400 uppercase tracking-wider cursor-pointer">
            Letzte Diagnose (Übersetzen)
          </summary>
          <DiagnoseBlock />
        </details>
        </>
      )}
    </div>
  )
}
