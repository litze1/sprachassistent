import { useState, useCallback } from 'react'
import { createBrowserTts } from '../providers/browserTts'

interface Props {
  text: string
  lang?: string
  disabled?: boolean
  label?: string
}

export function TtsButton({ text, lang = 'de-DE', disabled = false, label }: Props) {
  const [speaking, setSpeaking] = useState(false)
  const tts = createBrowserTts()

  const speak = useCallback(async () => {
    if (speaking) { tts.stop(); setSpeaking(false); return }
    if (!text.trim()) return
    setSpeaking(true)
    try {
      await tts.speak(text, lang)
    } catch {
      // Fehler still ignorieren (Browser-TTS nicht verfügbar etc.)
    } finally {
      setSpeaking(false)
    }
  }, [text, lang, speaking, tts])

  if (!text.trim() || disabled) return null

  return (
    <button
      type="button"
      onClick={speak}
      className="px-2 py-1 bg-gray-800 hover:bg-gray-700 text-xs text-white rounded transition-colors"
      title={label ?? 'Vorlesen'}
      aria-label={label ?? 'Text vorlesen'}
    >
      {speaking ? '⏹' : '🔊'}
    </button>
  )
}
