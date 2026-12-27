import type { Mode } from '../lib/types'
import { ModeTab } from './ModeTab'

interface ModeTabsProps {
  active: Mode
  onChange: (m: Mode) => void
}

export function ModeTabs({ active, onChange }: ModeTabsProps) {
  const modes: { id: Mode; label: string }[] = [
    { id: 'liste', label: 'Listen' },
    { id: 'nachricht', label: 'Nachricht' },
    { id: 'termin', label: 'Termin' },
    { id: 'uebersetzen', label: 'Übersetzen' },
  ]
  return (
    <div className="flex bg-gray-900 border-b border-gray-700">
      {modes.map((m) => (
        <ModeTab
          key={m.id}
          mode={m.id}
          label={m.label}
          active={active === m.id}
          onClick={() => onChange(m.id)}
        />
      ))}
    </div>
  )
}