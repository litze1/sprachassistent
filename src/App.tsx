import { useState } from 'react'

export function App() {
  const [activeTab, setActiveTab] = useState<'home' | 'settings'>('home')

  return (
    <div className="min-h-screen bg-gray-950 text-white flex flex-col">
      <header className="flex justify-between items-center p-4 bg-gray-900">
        <h1 className="font-bold text-lg">Sprachassistent</h1>
        <button
          onClick={() => setActiveTab(activeTab === 'home' ? 'settings' : 'home')}
          className="text-sm px-3 py-1 bg-gray-800 rounded"
        >
          {activeTab === 'home' ? '⚙️' : '←'}
        </button>
      </header>
      <main className="flex-grow">
        {activeTab === 'home' ? (
          <div className="p-4 text-center">Modus-Auswahl folgt in Phase 2/3</div>
        ) : (
          <div className="p-4">Einstellungen-Platzhalter</div>
        )}
      </main>
    </div>
  )
}