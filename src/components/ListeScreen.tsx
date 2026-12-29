import { useState } from 'react'
import { createOpenRouter } from '../providers/openrouter'
import { MicButton } from './MicButton'
import type { AppSettings } from '../lib/types'
import { SYSTEM_PROMPTS } from '../lib/prompts'
import { formatListForShare } from '../lib/shareList'
import type { ShareListFormat } from '../lib/shareList'

interface Props {
  settings: AppSettings
  onHistory?: (prompt: string, result: string) => void
}

export function ListeScreen({ settings, onHistory }: Props) {
  const [input, setInput] = useState('')
  const [items, setItems] = useState<string[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleGenerate = async () => {
    if (!settings.apiKey) { setError('Bitte erst API-Key in Einstellungen eingeben.'); return }
    if (!input.trim()) { setError('Bitte Text eingeben.'); return }
    setLoading(true); setError('')
    try {
      const provider = createOpenRouter({ apiKey: settings.apiKey, modelId: settings.modelId, fallbackModelIds: settings.fallbackModelIds, useReasoningParam: settings.useReasoningParam })
      const result = await provider.chat({
        messages: [
          { role: 'system', content: SYSTEM_PROMPTS.liste },
          { role: 'user', content: input },
        ],
        maxTokens: settings.maxTokensList ?? 2048,
        jsonSchema: { name: 'liste', strict: true, schema: { type: 'array', items: { type: 'string' } } },
      })
      let parsed: string[] = []
      try { parsed = JSON.parse(result.content) } catch { throw new Error('Antwort war kein gültiges JSON. Rohtext: ' + result.content.slice(0, 200)) }
      if (!Array.isArray(parsed)) throw new Error('Antwort war kein Array.')
      setItems(parsed)
      onHistory?.(input, result.content)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fehler')
    } finally {
      setLoading(false)
    }
  }

  const [format, setFormat] = useState<ShareListFormat>(settings.shareListFormat ?? 'dash')
  const [preview, setPreview] = useState(false)

  const shareText = formatListForShare({ title: 'Liste', items, format })

  const handleShare = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: 'Liste', text: shareText }) } catch { /* cancelled */ }
    } else {
      await navigator.clipboard.writeText(shareText)
      alert('In Zwischenablage kopiert.')
    }
  }

  const handleCopy = async () => {
    await navigator.clipboard.writeText(shareText)
    alert('Kopiert.')
  }

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = 'liste.json'; a.click()
    URL.revokeObjectURL(url)
  }

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result))
        if (Array.isArray(parsed)) setItems(parsed.map(String))
      } catch { setError('Import fehlgeschlagen: ungültiges JSON') }
    }
    reader.readAsText(file)
  }

  return (
    <div className="p-4 space-y-4 max-w-2xl mx-auto">
      <h2 className="text-xl font-bold">Listen</h2>
      <div className="flex gap-2 items-start">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={4}
          className="flex-grow p-2 bg-gray-900 text-white rounded border border-gray-700"
          placeholder="Diktiere oder tippe deine Liste…"
        />
        <div className="flex flex-col gap-2">
          <MicButton lang="de-DE" onText={(t) => setInput((prev) => (prev ? prev + ' ' + t : t))} />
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
                  await navigator.share({ title: 'Eingabe Liste', text: input })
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
      <button
        onClick={handleGenerate}
        disabled={loading}
        className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 text-white rounded"
      >
        {loading ? 'Lädt…' : 'Liste erstellen'}
      </button>
      {error && <p className="text-red-400 text-sm">{error}</p>}
      {items.length > 0 && (
        <div className="space-y-2">
          <ul className="list-disc pl-6 space-y-1">
            {items.map((it, i) => (
              <li key={i}>
                <input
                  value={it}
                  onChange={(e) => {
                    const next = [...items]; next[i] = e.target.value; setItems(next)
                  }}
                  className="bg-transparent border-b border-gray-700 w-full"
                />
              </li>
            ))}
          </ul>
          <div className="space-y-2">
            <label className="block text-xs text-gray-400">Format</label>
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as ShareListFormat)}
              className="p-2 bg-gray-900 text-white rounded border border-gray-700"
            >
              <option value="dash">- Eintrag (Standard)</option>
              <option value="checkbox">☐ Eintrag (Checkbox)</option>
              <option value="numbered">1. Eintrag (nummeriert)</option>
            </select>
            <div className="flex gap-2 flex-wrap">
              <button onClick={handleShare} className="px-3 py-1 bg-gray-800 rounded text-sm">Teilen</button>
              <button onClick={handleCopy} className="px-3 py-1 bg-gray-800 rounded text-sm">Als Text kopieren</button>
              <button onClick={() => setPreview((p) => !p)} className="px-3 py-1 bg-gray-800 rounded text-sm">{preview ? 'Vorschau ausblenden' : 'Vorschau'}</button>
              <button onClick={handleExport} className="px-3 py-1 bg-gray-800 rounded text-sm">Export JSON</button>
              <label className="px-3 py-1 bg-gray-800 rounded text-sm cursor-pointer">
                Import JSON <input type="file" accept="application/json" onChange={handleImport} className="hidden" />
              </label>
            </div>
            {preview && (
              <pre className="whitespace-pre-wrap text-xs bg-gray-950 border border-gray-800 rounded p-2">{shareText}</pre>
            )}
          </div>
        </div>
      )}
    </div>
  )
}