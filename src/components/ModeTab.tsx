import type { Mode } from '../lib/types'

interface ModeTabProps {
  mode: Mode
  active: boolean
  label: string
  onClick: () => void
}

export function ModeTab({ active, label, onClick }: ModeTabProps) {
  return (
    <button
      onClick={onClick}
      className={`px-4 py-2 text-sm font-medium rounded-t-lg transition-colors ${
        active
          ? 'bg-blue-600 text-white'
          : 'bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-white'
      }`}
    >
      {label}
    </button>
  )
}