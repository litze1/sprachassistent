import { describe, it, expect } from 'vitest'
import {
  ZusammenfassungFehler,
  buildSections,
  countWords,
  estimateAnfragen,
  paidFallbackWarning,
  zusammenfassen,
  ZUSAMMENFASSEN_DEFAULTS,
  type ZusammenfassenOptions,
} from './zusammenfassen'
import type { ChatRequest, ChatResult, LlmProvider } from '../providers/llm'

/** Ein Provider, der jede Anfrage mit einer festen Antwort beantwortet. */
class FakeProvider implements LlmProvider {
  readonly requests: ChatRequest[] = []
  private answers: string[]
  /** 1-basierte Indizes der Anfragen, die mit einem Fehler abbrechen. */
  private failAt: Set<number>

  constructor(answers: string[] | string = 'Kurze Antwort', failAt: number[] = []) {
    this.answers = typeof answers === 'string' ? answers.split('|') : answers
    this.failAt = new Set(failAt)
  }

  async chat(request: ChatRequest): Promise<ChatResult> {
    // Die Anfrage wird zuerst protokolliert, auch wenn sie danach scheitert,
    // damit der Reihenfolge- und Längen-Test alle Aufrufe sieht.
    this.requests.push(request)
    const index = this.requests.length
    if (this.failAt.has(index)) throw new Error('Serverfehler 500 (test)')
    const answer = this.answers[index - 1] ?? 'Antwort'
    return { content: answer, modelId: 'fake', usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 } }
  }

  async listModels(): Promise<never[]> {
    return []
  }
}

function wiederholterText(absatz: string, anzahl: number): string {
  return Array.from({ length: anzahl }, (_, i) => `${absatz} (${i + 1})`).join('\n\n')
}

// Beispieltext 1: kurz (unter 3.000 Wörtern)
const KURZ_TEXT =
  'Das Treffen am Montag wurde auf Dienstag um 10 Uhr verschoben. Maria bringt den Protokollführer mit. ' +
  'Wir entscheiden, dass der neue Ort im dritten Stock ist. Nächstes Treffen ist am Mittwoch.'

// Beispieltext 2: mittel (unter der Map-Reduce-Grenze von 3.000 Wörtern)
const MITTEL_TEXT = wiederholterText(
  'Das Team überlegt eine neue Software für den Kundenkontakt, weil die alte Anwendung langsam wird und viele Fehler produziert.',
  40,
)

// Beispieltext 3: sehr lang (rund 5.000 Wörter) – erzwingt Map-Reduce
const SEHR_LANG_TEXT = wiederholterText(
  'Die Firma plant im Frühjahr eine neue Filiale in München, weil die Nachfrage in Süddeutschland stark wächst. ' +
    'Die Budgetierung für das laufende Quartal erfolgt bis Ende Monat und wird vom Finanzamt geprüft. ' +
    'Mitarbeiterinnen und Mitarbeiter erhalten Schulungen zur neuen Software, die erst im März starten. ' +
    'Zugangsdaten werden zentral verwaltet und nach drei Tagen ohne Anmeldung automatisch gesperrt.',
  400,
)

const MITTEL_ANGEBOT: ZusammenfassenOptions = {
  text: SEHR_LANG_TEXT,
  length: 'mittel',
  focus: 'kernaussagen',
  documentType: 'message',
  pauseMs: 0,
}

describe('Wort- und Abschnitts-Zählung', () => {
  it('zählt Wörter korrekt', () => {
    expect(countWords('Hallo Welt')).toBe(2)
    expect(countWords(' ')).toBe(0)
    expect(countWords('eins\ttwo\nthree')).toBe(3)
  })

  it('teilt lange Texte in mehrere Abschnitte', () => {
    const sections = buildSections(SEHR_LANG_TEXT, 1250, 120)
    expect(sections.length).toBeGreaterThan(3)
    for (const s of sections) {
      expect(s.text.length).toBeGreaterThan(0)
      expect(s.index).toBe(sections.indexOf(s) + 1)
      expect(s.words).toBeGreaterThan(0)
    }
    // Abschnitte sind lückenlos über die Absätze verteilt.
    expect(sections[0]?.startParagraph).toBe(0)
    expect(sections.at(-1)?.endParagraph).toBeGreaterThan(0)
    // Kleiner Überlapp: der nächste Abschnitt beginnt bei oder vor dem
    // Ende des vorigen (die letzten Absätze werden wiederholt).
    expect((sections[1]?.startParagraph ?? 0)).toBeLessThanOrEqual((sections[0]?.endParagraph ?? 0) + 1)
    expect((sections[1]?.startParagraph ?? 0)).toBeGreaterThan((sections[0]?.endParagraph ?? 0) - 3)
  })

  it('keine Abschnitte bei leerem Text', () => {
    expect(buildSections('', 1250, 120)).toEqual([])
  })

  it('nutzt Standardwerte aus den Defaults', () => {
    expect(ZUSAMMENFASSEN_DEFAULTS.mapReduceMinWords).toBe(3000)
    expect(ZUSAMMENFASSEN_DEFAULTS.sectionTargetWords).toBeGreaterThanOrEqual(1000)
    expect(ZUSAMMENFASSEN_DEFAULTS.sectionTargetWords).toBeLessThanOrEqual(1500)
    expect(ZUSAMMENFASSEN_DEFAULTS.minMaxTokensPerCall).toBeGreaterThanOrEqual(2048)
  })
})

describe('Anfragen-Schätzung und Kostenwarnung', () => {
  it('schätzt eine Anfrage für kurze Texte', () => {
    expect(estimateAnfragen(KURZ_TEXT)).toBe(1)
    expect(estimateAnfragen(MITTEL_TEXT)).toBe(1)
  })

  it('schätzt Map-Reduce-Anfragen für den langen Text', () => {
    const schätzung = estimateAnfragen(SEHR_LANG_TEXT)
    expect(schätzung).toBeGreaterThan(1)
    const sections = buildSections(SEHR_LANG_TEXT, 1250, 120)
    expect(schätzung).toBe(sections.length + 1)
  })

  it('warnt bei bezahlten Modellen in der Fallback-Liste', () => {
    const modelle = [
      { id: 'free/modell', isFree: true },
      { id: 'gebaelt/modell', isFree: false },
    ]
    expect(paidFallbackWarning(modelle, ['free/modell'])).toBeNull()
    const warnung = paidFallbackWarning(modelle, ['free/modell', 'gebaelt/modell'])
    expect(warnung).toContain('bezahltes Modell')
  })
})

describe('Zusammenfassen – kurzer Text', () => {
  it('nutzt bei kurzen Texten eine einzige Anfrage', async () => {
    const provider = new FakeProvider('Kurze Zusammenfassung des Textes.')
    const result = await zusammenfassen(provider, {
      text: KURZ_TEXT,
      length: 'mittel',
      focus: 'kernaussagen',
      documentType: 'message',
      pauseMs: 0,
    })
    expect(result.mode).toBe('direct')
    expect(result.sections).toBe(0)
    expect(result.calls).toBe(1)
    expect(result.text).toBe('Kurze Zusammenfassung des Textes.')
    expect(provider.requests).toHaveLength(1)
    expect(provider.requests[0]?.maxTokens).toBeGreaterThanOrEqual(2048)
    expect(provider.requests[0]?.reasoningEffort).toBe('low')
    expect(provider.requests[0]?.messages[0]?.content).toContain('Do not add facts')
  })
})

describe('Zusammenfassen – mittel und lang (Map-Reduce)', () => {
  it('verwendet bei mittleren Texten eine einzige Anfrage', async () => {
    const provider = new FakeProvider('Zusammenfassung.')
    const result = await zusammenfassen(provider, {
      text: MITTEL_TEXT,
      length: 'kurz',
      focus: 'entscheidungen',
      documentType: 'transcript',
      pauseMs: 0,
    })
    expect(result.mode).toBe('direct')
    expect(provider.requests).toHaveLength(1)
  })

  it('verarbeitet den sehr langen Text mit Map-Reduce in Reihenfolge', async () => {
    // Antworten: pro Abschnitt (1..n) plus die finale Zusammenführung.
    const abschnitte = buildSections(SEHR_LANG_TEXT, 1250, 120)
    const antworten = Array.from({ length: abschnitte.length + 1 }, (_, i) => `Teil ${i + 1}`)
    const provider = new FakeProvider(antworten)
    const result = await zusammenfassen(provider, MITTEL_ANGEBOT)
    expect(result.mode).toBe('map-reduce')
    expect(result.sections).toBeGreaterThan(1)
    expect(result.calls).toBe(result.sections + 1) // Map + Zusammenführung
    expect(provider.requests).toHaveLength(result.sections + 1)

    const anfragen = provider.requests
    // Erste Anfrage = erster Abschnitt, letzte = Zusammenführung
    expect(anfragen[0]?.messages[1]?.content).toContain('<text>')
    expect(anfragen.at(-1)?.messages[1]?.content).toContain('<partials>')
    // Jede Abschnitts-Anfrage kennt ihren Abschnittsindex
    expect(anfragen[0]?.messages[0]?.content).toContain('section 1 of')
    expect(anfragen[result.sections - 1]?.messages[0]?.content).toContain(
      `section ${result.sections} of`,
    )
    expect(anfragen[0]?.messages[0]?.content).toContain('Do not add facts')
    // Ergebnis ist die Antwort der Zusammenführung
    expect(result.text).toBe('Teil ' + (abschnitte.length + 1))
    expect(result.totalWords).toBe(countWords(SEHR_LANG_TEXT))
  })

  it('kennt den Fortschritt (Abschnitt x von y)', async () => {
    const provider = new FakeProvider('Teil')
    const fortsaetz: Array<{ currentSection?: number; totalSections?: number; phase: string }> = []
    await zusammenfassen(provider, { ...MITTEL_ANGEBOT, onProgress: (p) => fortsaetz.push(p) })
    const abschnitte = fortsaetz.filter((p) => p.phase === 'map')
    expect(abschnitte.length).toBeGreaterThan(1)
    expect(abschnitte[0]?.currentSection).toBe(1)
    expect(abschnitte.at(-1)?.currentSection).toBe(abschnitte.at(-1)?.totalSections)
  })

  it('erzwingt mindestens 2048 max_tokens pro Anfrage', async () => {
    const provider = new FakeProvider('Antwort')
    await zusammenfassen(provider, { ...MITTEL_ANGEBOT, maxTokensPerCall: 512 })
    for (const request of provider.requests) {
      expect(request.maxTokens).toBeGreaterThanOrEqual(2048)
    }
  })
})

describe('Zusammenfassen – Fehler und Fortsetzung', () => {
  it('behält fertige Teile beim Fehler in Abschnitt 2 (echter Lauf)', async () => {
    const sections = buildSections(SEHR_LANG_TEXT, 1250, 120)
    const provider = new FakeProvider(['Teil 1', 'Teil 2', 'Teil 3'], [2])
    const fehler = await zusammenfassen(provider, MITTEL_ANGEBOT).catch((e: unknown) => e)
    expect(fehler).toBeInstanceOf(ZusammenfassungFehler)
    if (!(fehler instanceof ZusammenfassungFehler)) return
    expect(fehler.phase).toBe('map')
    expect(fehler.failedSectionIndex).toBe(2)
    expect(fehler.totalSections).toBe(sections.length)
    expect(fehler.partialTexts).toEqual(['Teil 1'])
    expect(fehler.usedCalls).toBe(1)
    expect(fehler.failedSectionText).toBe(sections[1]?.text)
  })

  it('setzt nach einem Fehler beim Zusammenführen ab und wiederholt nur die Zusammenführung', async () => {
    const sections = buildSections(SEHR_LANG_TEXT, 1250, 120)
    const antworten = Array.from({ length: sections.length }, (_, i) => `Teil ${i + 1}`)

    // Lauf 1: alle Abschnitte ok, Zusammenführung scheitert.
    const erster = new FakeProvider([...antworten, 'Zusammenführung fehlgeschlagen'], [
      sections.length + 1,
    ])
    const fehler = await zusammenfassen(erster, MITTEL_ANGEBOT).catch((e: unknown) => e)
    expect(fehler).toBeInstanceOf(ZusammenfassungFehler)
    if (!(fehler instanceof ZusammenfassungFehler)) return
    expect(fehler.phase).toBe('merge')
    expect(fehler.failedSectionIndex).toBe(sections.length + 1)
    expect(fehler.partialTexts).toHaveLength(sections.length)
    expect(erster.requests).toHaveLength(sections.length + 1) // Map ok + Merge versucht

    // „Erneut versuchen": nur die Zusammenführung, mit den vorhandenen Teilen.
    const zweiter = new FakeProvider('Neue Zusammenführung.')
    const resultat = await zusammenfassen(zweiter, {
      ...MITTEL_ANGEBOT,
      resumeMerge: { partialTexts: fehler.partialTexts },
    })
    expect(resultat.mode).toBe('map-reduce')
    expect(resultat.text).toBe('Neue Zusammenführung.')
    expect(zweiter.requests).toHaveLength(1) // nur die Zusammenführung
    expect(zweiter.requests[0]?.messages[1]?.content).toContain('<partials>')
    expect(zweiter.requests[0]?.messages[1]?.content).toContain('Teil 1')
  })

  it('setzt nach einem Fehler beim Abschnitt ab und wiederholt ab diesem Abschnitt', async () => {
    const sections = buildSections(SEHR_LANG_TEXT, 1250, 120)
    const start = 2

    // Lauf 1: Abschnitt 2 scheitert.
    const erstes = new FakeProvider(['Teil 1', 'SCHLAG', 'Teil 3'], [2])
    const fehler = await zusammenfassen(erstes, MITTEL_ANGEBOT).catch((e: unknown) => e)
    expect(fehler).toBeInstanceOf(ZusammenfassungFehler)
    if (!(fehler instanceof ZusammenfassungFehler)) return
    expect(fehler.failedSectionIndex).toBe(start)
    expect(fehler.partialTexts).toEqual(['Teil 1'])

    // Lauf 2 ("Erneut versuchen"): ab Abschnitt 2 mit den vorhandenen Teilen.
    const zweiteAntworten = Array.from(
      { length: sections.length - start + 1 },
      (_, i) => `Neu ${i + 1}`,
    )
    const zweiter = new FakeProvider([...zweiteAntworten, 'Zusammenfassung'])
    const resultat = await zusammenfassen(zweiter, {
      ...MITTEL_ANGEBOT,
      resumeFrom: { sectionIndex: start, partialTexts: fehler.partialTexts },
    })
    expect(resultat.mode).toBe('map-reduce')
    expect(resultat.text).toBe('Zusammenfassung')
    // Rest der Abschnitte (ab Abschnitt 2) + Zusammenführung
    expect(zweiter.requests).toHaveLength(sections.length - start + 1 + 1)
    // Die erste Anfrage des zweiten Laufs ist Abschnitt 2, nicht Abschnitt 1.
    expect(zweiter.requests[0]?.messages[0]?.content).toContain(`section ${start} of`)
    // Zusammenführung bekommt alle Teile, inklusive des bereits vorhandenen.
    const mergeAnfrage = zweiter.requests.at(-1)?.messages[1]?.content ?? ''
    expect(mergeAnfrage).toContain('Teil 1')
    expect(mergeAnfrage).toContain('Neu 1')
    expect(zweiter.requests[1]?.messages[0]?.content).toContain(`section ${start + 1} of`)
  })
})