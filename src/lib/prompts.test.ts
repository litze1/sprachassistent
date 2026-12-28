import { describe, it, expect } from 'vitest'
import { SYSTEM_PROMPTS } from './prompts'

describe('System-Prompts (prompts.ts)', () => {
  it('enthält die Antierfindungsregel in allen Prompts', () => {
    expect(SYSTEM_PROMPTS.liste).toContain('Erfinde keine')
    expect(SYSTEM_PROMPTS.nachrichtBereinigen).toContain('Erfinde nichts')
    expect(SYSTEM_PROMPTS.nachrichtUmformulieren('formell', 'Deutsch')).toContain('Erfinde nichts')
    expect(SYSTEM_PROMPTS.nachrichtKuerzen).toContain('Erfinde keine')
    expect(SYSTEM_PROMPTS.nachrichtAnweisung('Test')).toContain('Erfinde keine')
    expect(SYSTEM_PROMPTS.termin('2026-12-27T10:00:00', 'Europe/Berlin')).toContain('Erfinde keine')
    expect(SYSTEM_PROMPTS.uebersetzen('Spanisch')).toContain('Do not invent anything')
  })

  it('verlangt für Liste valides JSON-Array', () => {
    expect(SYSTEM_PROMPTS.liste).toContain('JSON-Array')
  })

  it('verlangt für Termin ein JSON-Objekt mit Schema', () => {
    const termin = SYSTEM_PROMPTS.termin('2026-12-27T10:00:00', 'Europe/Berlin')
    expect(termin).toContain('"title"')
    expect(termin).toContain('"start"')
    expect(termin).toContain('"end"')
    expect(termin).toContain('"location"')
    expect(termin).toContain('"notes"')
  })
})