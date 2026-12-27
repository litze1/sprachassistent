import type { AppSettings } from '../lib/types'

interface SettingsProps {
  settings: AppSettings
  onUpdate: (s: AppSettings) => void
}

export function SettingsScreen({ settings, onUpdate }: SettingsProps) {
  return (
    <div className="p-4 space-y-4">
      <h2 className="text-xl font-bold text-white">Einstellungen</h2>
      <div className="space-y-2">
        <label className="block text-sm text-gray-300">OpenRouter API-Key</label>
        <input
          type="password"
          value={settings.apiKey}
          onChange={(e) => onUpdate({ ...settings, apiKey: e.target.value })}
          className="w-full p-2 bg-gray-800 text-white rounded border border-gray-600"
          placeholder="sk-or-..."
        />
        <p className="text-xs text-gray-400">
          Wird nur lokal gespeichert. Bitte monatliches Limit in OpenRouter einstellen.
        </p>
      </div>
      <div className="text-sm text-gray-400 p-3 bg-gray-900 rounded">
        Info: KI-Services senden Text an Drittanbieter. Keine sensiblen Daten.
      </div>
    </div>
  )
}