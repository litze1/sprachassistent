import { describe, it, expect } from 'vitest'
import {
  nachrichtZusammenfassen,
  nachrichtZusammenfassenMerge,
  nachrichtBereinigen,
  summarizeUserMessage,
  SYSTEM_PROMPTS,
} from './prompts'

describe('System-Prompts (prompts.ts)', () => {
  it('enthält die Antierfindungsregel in allen Prompts', () => {
    expect(SYSTEM_PROMPTS.liste).toContain('Erfinde keine')
    expect(SYSTEM_PROMPTS.nachrichtBereinigen).toContain('Erfinde nichts')
    expect(SYSTEM_PROMPTS.nachrichtUmformulieren('formell', 'Deutsch')).toContain('Erfinde nichts')
    expect(SYSTEM_PROMPTS.nachrichtAnweisung('Test')).toContain('Erfinde keine')
    expect(SYSTEM_PROMPTS.termin('2026-12-27T10:00:00', 'Europe/Berlin')).toContain('Erfinde keine')
    expect(SYSTEM_PROMPTS.uebersetzen('Spanisch')).toContain('Do not invent anything')
  })

  it('prüft Zusammenfassen-Prompt (einzeln)', () => {
    const prompt = nachrichtZusammenfassen({
      length: 'mittel',
      focus: 'kernaussagen',
      documentType: 'message',
    })
    expect(prompt).toContain('Summarize the text inside the <text>...</text>')
    expect(prompt).toContain('Do not add facts, names, numbers, dates or commitments')
    expect(prompt).toContain('repeat this core instruction to yourself')
  })

  it('prüft Zusammenfassen-Prompt (Abschnitt)', () => {
    const prompt = nachrichtZusammenfassen({
      length: 'kurz',
      focus: 'entscheidungen',
      documentType: 'transcript',
      sectionIndex: 2,
      sectionTotal: 5,
    })
    expect(prompt).toContain('section 2 of 5')
    expect(prompt).toContain('transcript of a spoken conversation')
  })

  it('prüft Zusammenfassen-Merge-Prompt', () => {
    const prompt = nachrichtZusammenfassenMerge({
      length: 'ausfuehlrlich',
      focus: 'offene-fragen',
      documentType: 'message',
    })
    expect(prompt).toContain('without repetitions')
    expect(prompt).toContain('open questions')
    expect(prompt).toContain('bullet points grouped by topic')
  })

  it('prüft Bereinigen-Prompt', () => {
    const prompt = nachrichtBereinigen()
    expect(prompt).toContain('<text>...</text>')
    expect(prompt).toContain('filler words, repetitions and stutters')
  })

  it('hüllt User-Nachricht in Delimiter ein', () => {
    expect(summarizeUserMessage('Hallo')).toBe('<text>\nHallo\n</text>')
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