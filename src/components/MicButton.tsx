import { useState } from 'react'
import { createBrowserStt } from '../providers/browserStt'
import { requestWakeLock, releaseWakeLock } from '../lib/wakeLock'

interface Props {
  lang: string
  onText: (text: string) => void
  disabled?: boolean
}

export function MicButton({ lang, onText, disabled }: Props) {
  const [listening, setListening] = useState(false)
  const [error, setError] = useState('')
  const stt = createBrowserStt()

  const toggle = async () => {
    if (listening) {
      stt.stop(); setListening(false)
      await releaseWakeLock()
      return
    }
    if (!stt.isSupported()) { setError('Spracherkennung nicht unterstützt.'); return }
    setError('')
    setListening(true)
    await requestWakeLock()
    try {
      await stt.start({ lang, interimResults: true }, (ev) => {
        if (ev.final) onText(ev.text)
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fehler')
      setListening(false)
      await releaseWakeLock()
    }
  }

  return (
    <div className="inline-flex flex-col items-start">
      <button
        type="button"
        onClick={toggle}
        disabled={disabled}
        className={`px-3 py-2 rounded text-sm font-medium ${listening ? 'bg-red-600 text-white' : 'bg-gray-800 text-white'}`}
      >
        {listening ? '⏹ Stoppen' : '🎤 Diktieren'}
      </button>
      {listening && <span className="text-xs text-green-400 mt-1">Ich höre zu…</span>}
      {error && <span className="text-xs text-red-400 mt-1">{error}</span>}
    </div>
  )
}