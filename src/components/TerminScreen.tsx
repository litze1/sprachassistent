import { useState } from 'react'
import { createOpenRouter } from '../providers/openrouter'
import { MicButton } from './MicButton'
import type { AppSettings } from '../lib/types'
import { SYSTEM_PROMPTS } from '../lib/prompts'

interface Termin { title: string; start: string; end: string; location: string; notes: string }

export function TerminScreen({ settings }: { settings: AppSettings }) {
  const [input, setInput] = useState('')
  const [termin, setTermin] = useState<Termin | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleGenerate = async () => {
    if (!settings.apiKey) { setError('Bitte erst API-Key einrichten.'); return }
    if (!input.trim()) { setError('Bitte Text eingeben.'); return }
    setLoading(true); setError('')
    try {
      const provider = createOpenRouter({ apiKey: settings.apiKey, modelId: settings.modelId, fallbackModelIds: settings.fallbackModelIds, useReasoningParam: settings.useReasoningParam })
      const jetzt = new Date().toISOString()
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
      const result = await provider.chat({
        messages: [
          { role: 'system', content: SYSTEM_PROMPTS.termin(jetzt, tz) },
          { role: 'user', content: input },
        ],
        maxTokens: settings.maxTokensList ?? 2048,
        jsonSchema: { name: 'termin', strict: true, schema: { type: 'object', properties: { title: { type: 'string' }, start: { type: 'string' }, end: { type: 'string' }, location: { type: 'string' }, notes: { type: 'string' } }, required: ['title', 'start', 'end', 'location', 'notes'], additionalProperties: false } },
      })
      const parsed = JSON.parse(result.content) as Termin
      setTermin(parsed)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fehler')
    } finally {
      setLoading(false)
    }
  }

  const handleIcs = () => {
    if (!termin) return
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      `SUMMARY:${termin.title}`,
      `DTSTART:${termin.start.replace(/[-:]/g, '').replace('T', 'T')}`,
      `DTEND:${termin.end.replace(/[-:]/g, '').replace('T', 'T')}`,
      `LOCATION:${termin.location}`,
      `DESCRIPTION:${termin.notes}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n')
    const blob = new Blob([ics], { type: 'text/calendar' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = 'termin.ics'; a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="p-4 space-y-4 max-w-2xl mx-auto">
      <h2 className="text-xl font-bold">Termin</h2>
      <div className="flex gap-2 items-start">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={4}
          className="flex-grow p-2 bg-gray-900 text-white rounded border border-gray-700"
          placeholder="Beschreibe den Termin…"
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
                  await navigator.share({ title: 'Eingabe Termin', text: input })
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
      <button onClick={handleGenerate} disabled={loading} className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 text-white rounded">{loading ? 'Lädt…' : 'Termin erstellen'}</button>
      {error && <p className="text-red-400 text-sm">{error}</p>}
      {termin && (
        <div className="space-y-2 bg-gray-900 p-4 rounded border border-gray-700">
          <p><strong>{termin.title}</strong></p>
          <p>{termin.start} – {termin.end}</p>
          {termin.location && <p>Ort: {termin.location}</p>}
          {termin.notes && <p>Notizen: {termin.notes}</p>}
          <button onClick={handleIcs} className="px-3 py-1 bg-gray-800 rounded text-sm">.ics herunterladen</button>
          <button
            onClick={() => {
              const text = [
                termin.title,
                termin.start + ' – ' + termin.end,
                termin.location ? 'Ort: ' + termin.location : '',
                termin.notes ? 'Notizen: ' + termin.notes : '',
              ].filter(Boolean).join('\n')
              navigator.clipboard.writeText(text).then(() => alert('Kopiert.'))
            }}
            className="px-3 py-1 bg-gray-800 rounded text-sm"
          >
            Kopieren
          </button>
          <button
            onClick={async () => {
              const text = [
                termin.title,
                termin.start + ' – ' + termin.end,
                termin.location ? 'Ort: ' + termin.location : '',
                termin.notes ? 'Notizen: ' + termin.notes : '',
              ].filter(Boolean).join('\n')
              try {
                if (navigator.share) {
                  await navigator.share({ title: 'Termin', text })
                } else {
                  await navigator.clipboard.writeText(text)
                  alert('In Zwischenablage kopiert.')
                }
              } catch { /* abgebrochen */ }
            }}
            className="px-3 py-1 bg-gray-800 rounded text-sm"
          >
            Teilen
          </button>
        </div>
      )}
    </div>
  )
}