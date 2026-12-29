import { useState, useEffect, useMemo } from 'react'
import { SettingsScreen } from './components/SettingsScreen'
import { ModeTabs } from './components/ModeTabs'
import { ListeScreen } from './components/ListeScreen'
import { TerminScreen } from './components/TerminScreen'
import { NachrichtScreen } from './components/NachrichtScreen'
import { UebersetzenScreen } from './components/UebersetzenScreen'
import type { AppSettings, ModelInfo } from './lib/types'
import { DEFAULT_SETTINGS } from './lib/types'
import { loadSettings, saveSettings } from './lib/storage'
import { createOpenRouter, formatSessionCost } from './providers/openrouter'
import { estimateCostUsd } from './lib/cost'

export function App() {
  const [activeTab, setActiveTab] = useState<'home' | 'settings'>('home')
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [availableModels, setAvailableModels] = useState<ModelInfo[]>([])
  const [isLoadingModels, setIsLoadingModels] = useState(false)
  const [sessionCost, setSessionCost] = useState(0)
  const [isLoaded, setIsLoaded] = useState(false)

  // Settings laden
  useEffect(() => {
    loadSettings().then((s) => {
      setSettings(s)
      setIsLoaded(true)
    })
  }, [])

  // Dark Mode
  useEffect(() => {
    const root = window.document.documentElement
    const theme = settings.theme
    if (theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      root.classList.add('dark')
      root.style.colorScheme = 'dark'
    } else {
      root.classList.remove('dark')
      root.style.colorScheme = 'light'
    }
  }, [settings.theme])

  // Modelle laden, wenn API-Key vorhanden
  useEffect(() => {
    if (!settings.apiKey || !isLoaded) return

    const provider = createOpenRouter({
      apiKey: settings.apiKey,
      modelId: settings.modelId,
      fallbackModelIds: settings.fallbackModelIds,
      useReasoningParam: settings.useReasoningParam,
      onUsage: (result, price) => {
        setSessionCost((prev) => prev + estimateCostUsd(result.usage.promptTokens, result.usage.completionTokens, price))
      },
    })

    setIsLoadingModels(true)
    provider
      .listModels(false) // Wir filtern in der UI
      .then((models) => {
        setAvailableModels(models)
        // Fallback setzen, wenn kein Modell gewählt
        if (!settings.modelId && models.length > 0) {
          const free = models.find((m) => m.isFree)
          if (free) handleUpdateSettings({ ...settings, modelId: free.id })
        }
      })
      .catch((err) => console.error('Fehler beim Laden der Modelle:', err))
      .finally(() => setIsLoadingModels(false))
  }, [settings.apiKey, isLoaded])

  const handleUpdateSettings = (newSettings: AppSettings) => {
    setSettings(newSettings)
    saveSettings(newSettings)
  }

  const handleTestConnection = async () => {
    if (!settings.apiKey) throw new Error('Kein API-Key eingegeben.')

    const testModelId = settings.modelId || availableModels.find(m => m.isFree)?.id || 'google/gemma-2-9b-it:free'

    const provider = createOpenRouter({
      apiKey: settings.apiKey,
      modelId: testModelId,
      fallbackModelIds: [],
      useReasoningParam: settings.useReasoningParam,
    })

    // (a) Key gültig
    await provider.testKey()

    // (b) einfache Textanfrage (mit reasoning effort low, um Tokens zu sparen)
    const textResult = await provider.chat({
      messages: [{ role: 'user', content: 'Antworte nur mit "OK".' }],
      maxTokens: settings.maxTokensText ?? 2048,
      reasoningEffort: 'low',
    })
    if (!textResult.content.includes('OK')) {
      throw new Error(`Texttest: Unerwartete Antwort vom Modell (${textResult.modelId}).`)
    }

    // (c) JSON-Anfrage
    await provider.chat({
      messages: [{ role: 'user', content: 'Antworte als JSON: {"ok":true}' }],
      maxTokens: settings.maxTokensText ?? 2048,
      jsonObject: true,
      reasoningEffort: 'low',
    })
  }

  // Modell-Preise für die Kostenberechnung im Provider
  const pricesByModelId = useMemo(() => {
    const map: Record<string, any> = {}
    for (const m of availableModels) {
      map[m.id] = m.pricing
    }
    return map
  }, [availableModels])
  // pricesByModelId nutzen wir bald für Kosten in der Historie.
  void pricesByModelId

  if (!isLoaded) return null

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-white flex flex-col transition-colors">
      <header className="flex justify-between items-center p-4 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 sticky top-0 z-10">
        <div className="flex items-center gap-2">
          <span className="text-2xl">🎙️</span>
          <h1 className="font-bold text-lg tracking-tight">Sprachassistent</h1>
        </div>
        <button
          onClick={() => setActiveTab(activeTab === 'home' ? 'settings' : 'home')}
          className="w-10 h-10 flex items-center justify-center bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-full transition-colors"
          aria-label={activeTab === 'home' ? 'Einstellungen' : 'Zurück'}
        >
          {activeTab === 'home' ? '⚙️' : '✕'}
        </button>
      </header>

      <main className="flex-grow overflow-y-auto">
        {activeTab === 'home' ? (
          <div className="flex flex-col h-full">
            <ModeTabs
              active={settings.lastMode}
              onChange={(m) => handleUpdateSettings({ ...settings, lastMode: m })}
            />
            {settings.lastMode === 'liste' ? (
              <ListeScreen settings={settings} />
            ) : settings.lastMode === 'termin' ? (
              <TerminScreen settings={settings} />
            ) : settings.lastMode === 'nachricht' ? (
              <NachrichtScreen settings={settings} availableModels={availableModels} />
            ) : settings.lastMode === 'uebersetzen' ? (
              <UebersetzenScreen settings={settings} />
            ) : (
              <div className="flex-grow flex items-center justify-center p-8 text-center text-gray-500">
                <div className="space-y-4">
                  <div className="text-6xl opacity-20">✨</div>
                  <p className="max-w-xs">
                    Modus <strong>{settings.lastMode}</strong> folgt in Phase 3.
                  </p>
                  {!settings.apiKey && (
                    <button
                      onClick={() => setActiveTab('settings')}
                      className="text-blue-500 font-medium hover:underline"
                    >
                      Zuerst API-Key einrichten →
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <SettingsScreen
            settings={settings}
            onUpdate={handleUpdateSettings}
            onTestConnection={handleTestConnection}
            availableModels={availableModels}
            isLoadingModels={isLoadingModels}
            sessionCost={formatSessionCost(sessionCost)}
          />
        )}
      </main>

      {/* Footer / Status Bar */}
      <footer className="p-2 px-4 bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-800 text-[10px] text-gray-500 flex justify-between items-center">
        <span>v0.1.0-alpha · Build 2026-12-29 13:08</span>
        <div className="flex items-center gap-2">
          {settings.apiKey ? (
            <span className="flex items-center gap-1 text-green-600 dark:text-green-500">
              <span className="w-1.5 h-1.5 rounded-full bg-current"></span>
              Bereit
            </span>
          ) : (
            <span className="flex items-center gap-1 text-yellow-600 dark:text-yellow-500">
              <span className="w-1.5 h-1.5 rounded-full bg-current"></span>
              Key fehlt
            </span>
          )}
          <span className="text-gray-400">|</span>
          <span>{formatSessionCost(sessionCost)}</span>
        </div>
      </footer>
    </div>
  )
}