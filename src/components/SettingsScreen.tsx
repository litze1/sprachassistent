import { useState } from 'react'
import type { AppSettings, ModelInfo, Theme } from '../lib/types'
import { getDiagnostics, clearDiagnostics } from '../providers/openrouter'
import { isReasoningModel } from '../lib/models'
import { formatModelPrice } from '../lib/cost'
import { sortModelsForDisplay, filterModels } from '../lib/models'

interface SettingsScreenProps {
  settings: AppSettings
  onUpdate: (s: AppSettings) => void
  onTestConnection: () => Promise<void>
  availableModels: ModelInfo[]
  isLoadingModels: boolean
  sessionCost: string
}

export function SettingsScreen({
  settings,
  onUpdate,
  onTestConnection,
  availableModels,
  isLoadingModels,
  sessionCost,
}: SettingsScreenProps) {
  const [testStatus, setTestStatus] = useState<{ msg: string; type: 'success' | 'error' | 'none' }>({
    msg: '',
    type: 'none',
  })
  const [isTesting, setIsTesting] = useState(false)
  const [diag, setDiag] = useState(getDiagnostics())
  const [expanded, setExpanded] = useState<Record<number, boolean>>({})
  const refreshDiag = () => setDiag(getDiagnostics())
  const copyDiag = async () => {
    const text = JSON.stringify(diag, null, 2)
    try { await navigator.clipboard.writeText(text) } catch { /* ignore */ }
  }

  const handleTest = async () => {
    setIsTesting(true)
    setTestStatus({ msg: 'Verbindung wird geprüft (3 Tests)...', type: 'none' })
    try {
      await onTestConnection()
      setTestStatus({ msg: 'Alle 3 Tests erfolgreich! ✅', type: 'success' })
    } catch (err) {
      setTestStatus({
        msg: `Fehler: ${err instanceof Error ? err.message : 'Unbekannter Fehler'}`,
        type: 'error',
      })
    } finally {
      setIsTesting(false)
      refreshDiag()
    }
  }

  const sortedModels = sortModelsForDisplay(filterModels(availableModels, settings.onlyFreeModels))

  return (
    <div className="p-4 space-y-6 max-w-2xl mx-auto pb-20">
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <span>⚙️</span> Einstellungen
        </h2>

        {/* API Key */}
        <div className="space-y-2">
          <label className="block text-sm font-medium text-gray-300">OpenRouter API-Key</label>
          <div className="flex gap-2">
            <input
              type="password"
              value={settings.apiKey}
              onChange={(e) => onUpdate({ ...settings, apiKey: e.target.value })}
              className="flex-grow p-2 bg-gray-900 text-white rounded border border-gray-700 focus:border-blue-500 outline-none transition-colors"
              placeholder="sk-or-..."
            />
            <button
              onClick={handleTest}
              disabled={isTesting || !settings.apiKey}
              className="px-3 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 disabled:text-gray-500 text-white rounded text-sm font-medium transition-colors whitespace-nowrap"
            >
              {isTesting ? 'Lädt...' : 'Testen'}
            </button>
          </div>
          {testStatus.type !== 'none' && (
            <p className={`text-xs ${testStatus.type === 'success' ? 'text-green-400' : 'text-red-400'}`}>
              {testStatus.msg}
            </p>
          )}
          <p className="text-xs text-gray-500 italic">
            Der Key wird nur lokal in deinem Browser gespeichert.
          </p>
        </div>
      </section>

      {/* Modell-Auswahl */}
      <section className="space-y-4 border-t border-gray-800 pt-6">
        <h3 className="text-lg font-semibold text-white">KI-Modell</h3>

        <div className="flex items-center gap-2">
          <input
            type="checkbox"
            id="onlyFree"
            checked={settings.onlyFreeModels}
            onChange={(e) => onUpdate({ ...settings, onlyFreeModels: e.target.checked })}
            className="w-4 h-4 rounded border-gray-700 bg-gray-900 text-blue-600"
          />
          <label htmlFor="onlyFree" className="text-sm text-gray-300 select-none cursor-pointer">
            Nur kostenlose Modelle anzeigen
          </label>
        </div>

        <div className="space-y-2">
          <label className="block text-sm font-medium text-gray-300">Haupt-Modell</label>
          <select
            value={settings.modelId}
            onChange={(e) => onUpdate({ ...settings, modelId: e.target.value })}
            disabled={isLoadingModels || sortedModels.length === 0}
            className="w-full p-2 bg-gray-900 text-white rounded border border-gray-700 outline-none focus:border-blue-500 disabled:text-gray-600"
          >
            {isLoadingModels ? (
              <option>Modelle werden geladen...</option>
            ) : sortedModels.length === 0 ? (
              <option>Keine Modelle verfügbar (Key prüfen)</option>
            ) : (
              <>
                <option value="">-- Modell wählen --</option>
                {sortedModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({formatModelPrice(m)}){isReasoningModel(m) ? ' [R]' : ''}{(m.supportedParameters ?? []).includes('response_format') || (m.supportedParameters ?? []).includes('structured_outputs') ? ' [SO]' : ''}
                  </option>
                ))}
              </>
            )}
          </select>
        </div>

        {/* Fallback Info */}
        <div className="p-3 bg-gray-900 rounded border border-gray-800 space-y-2">
          <h4 className="text-sm font-medium text-gray-300 flex items-center gap-1">
            <span>🛡️</span> Automatischer Fallback
          </h4>
          <p className="text-xs text-gray-400">
            Bei Fehlern (z.B. Limit erreicht) wird automatisch das nächste Modell in der Liste probiert.
          </p>
        </div>

        {/* Hinweis zu Tageslimit */}
        <div className="p-3 bg-yellow-950/40 rounded border border-yellow-900 space-y-2">
          <h4 className="text-sm font-medium text-yellow-300 flex items-center gap-1">
            <span>⚠️</span> Tageslimit der Free-Modelle
          </h4>
          <p className="text-xs text-yellow-200/80">
            Ohne Guthaben sind 50 Anfragen pro Tag möglich. Bei OpenRouter-Guthaben steigt das Limit deutlich.
            Alle kostenlosen Modelle teilen sich ein Minuten-Kontingent pro Konto.
          </p>
        </div>

        {/* Warnung bei bezahlten Modellen */}
        {availableModels.some((m) => settings.fallbackModelIds.includes(m.id) && !m.isFree) && (
          <div className="p-3 bg-red-950/40 rounded border border-red-900 space-y-2">
            <h4 className="text-sm font-medium text-red-300 flex items-center gap-1">
              <span>💳</span> Bezahlte Modelle in der Fallback-Liste
            </h4>
            <p className="text-xs text-red-200/80">
              Enthält die Liste ein bezahltes Modell, wird bei Fehlern abgerechnet.
            </p>
          </div>
        )}
      </section>

      {/* Kosten & Sitzung */}
      <section className="space-y-4 border-t border-gray-800 pt-6">
        <h3 className="text-lg font-semibold text-white">Sitzung & Kosten</h3>
        <div className="grid grid-cols-2 gap-4">
          <div className="p-3 bg-gray-900 rounded border border-gray-800">
            <span className="block text-xs text-gray-500 uppercase">Aktuelle Sitzung</span>
            <span className="text-lg font-mono text-blue-400">{sessionCost}</span>
          </div>
          <div className="p-3 bg-gray-900 rounded border border-gray-800">
            <span className="block text-xs text-gray-500 uppercase">Limitierung</span>
            <span className="text-xs text-gray-400">In OpenRouter einstellen</span>
          </div>
        </div>
      </section>

      {/* App-Info & Version */}
      <section className="space-y-4 border-t border-gray-800 pt-6">
        <h3 className="text-lg font-semibold text-white">App-Informationen</h3>
        <div className="p-3 bg-gray-900 rounded border border-gray-800 space-y-1 text-xs text-gray-300">
          <p><strong>Version:</strong> v0.1.0-alpha</p>
          <p><strong>Build-Datum:</strong> 2026-12-29 13:08 CET</p>
          <p><strong>Aktualisierung:</strong> Service Worker (autoUpdate) aktiv</p>
        </div>
      </section>

      {/* Erscheinungsbild */}
      <section className="space-y-4 border-t border-gray-800 pt-6">
        <h3 className="text-lg font-semibold text-white">Erscheinungsbild</h3>
        <div className="flex bg-gray-900 p-1 rounded-lg border border-gray-800">
          {(['system', 'dark', 'light'] as Theme[]).map((t) => (
            <button
              key={t}
              onClick={() => onUpdate({ ...settings, theme: t })}
              className={`flex-1 py-2 text-sm font-medium rounded-md transition-all ${
                settings.theme === t
                  ? 'bg-blue-600 text-white shadow-lg'
                  : 'text-gray-500 hover:text-gray-300'
              }`}
            >
              {t === 'system' ? '💻 System' : t === 'dark' ? '🌙 Dunkel' : '☀️ Hell'}
            </button>
          ))}
        </div>
      </section>

      {/* Erweitert */}
      <section className="space-y-4 border-t border-gray-800 pt-6">
        <h3 className="text-lg font-semibold text-white">Erweitert</h3>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-gray-400 mb-1">max_tokens Text/Nachricht</label>
            <input
              type="number"
              value={settings.maxTokensText ?? 2048}
              onChange={(e) => onUpdate({ ...settings, maxTokensText: Number(e.target.value) })}
              className="w-full p-2 bg-gray-900 text-white rounded border border-gray-700"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">max_tokens Liste/Termin</label>
            <input
              type="number"
              value={settings.maxTokensList ?? 2048}
              onChange={(e) => onUpdate({ ...settings, maxTokensList: Number(e.target.value) })}
              className="w-full p-2 bg-gray-900 text-white rounded border border-gray-700"
            />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-300">
          <input
            type="checkbox"
            checked={settings.useReasoningParam ?? true}
            onChange={(e) => onUpdate({ ...settings, useReasoningParam: e.target.checked })}
          />
          Reasoning-Parameter senden (wenn Modell ihn unterstützt)
        </label>
      </section>

      {/* Diagnose */}
      <section className="space-y-2 border-t border-gray-800 pt-6">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-white">Diagnose (letzte 20 Anfragen)</h3>
          <div className="flex gap-2">
            <button onClick={refreshDiag} className="text-xs px-2 py-1 bg-gray-800 rounded">Aktualisieren</button>
            <button onClick={copyDiag} className="text-xs px-2 py-1 bg-gray-800 rounded">Kopieren</button>
            <button onClick={() => { clearDiagnostics(); refreshDiag() }} className="text-xs px-2 py-1 bg-gray-800 rounded">Leeren</button>
          </div>
        </div>
        <div className="max-h-64 overflow-auto text-[10px] font-mono bg-gray-950 border border-gray-800 rounded p-2 space-y-1">
          {diag.length === 0 ? (
            <p className="text-gray-500">Noch keine Anfragen.</p>
          ) : (
            diag.map((d, i) => (
              <div key={i} className={d.success ? 'text-green-400' : 'text-red-400'}>
                <div>
                  {d.at} | {d.usedModel ?? d.requestedModel} | HTTP {d.httpStatus ?? '-'} | {d.finishReason ?? '-'} | {d.completionTokens ?? 0} Tok{d.reasoningTokens ? ` (${d.reasoningTokens} Reasoning)` : (d.hasReasoning ? ' (Reasoning vermutet)' : '')}
                  {' '}
                  <button onClick={() => setExpanded((e) => ({ ...e, [i]: !e[i] }))} className="underline">
                    {expanded[i] ? 'Weniger' : 'Details'}
                  </button>
                </div>
                {expanded[i] && (
                  <pre className="whitespace-pre-wrap text-gray-300 mt-1">
{JSON.stringify({ requestedModel: d.requestedModel, usedModel: d.usedModel, finishReason: d.finishReason, contentLength: d.contentLength, contentType: d.contentType, hasReasoning: d.hasReasoning, completionTokens: d.completionTokens, reasoningTokens: d.reasoningTokens, maxTokens: d.maxTokens, errorCode: d.errorCode, errorMessage: d.errorMessage, errorMetadata: d.errorMetadata, rawSnippet: d.rawSnippet }, null, 2)}
                  </pre>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      <div className="text-[10px] text-gray-600 text-center space-y-1 py-4">
        <p>KI-Services senden Texte an Drittanbieter (OpenRouter/Modell-Provider).</p>
        <p>Keine Passwörter oder private Daten in die KI-Modi eingeben.</p>
      </div>
    </div>
  )
}