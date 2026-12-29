/**
 * Zusammenfassen langer Texte: direkte Anfrage für kurze Texte, Map-Reduce
 * (Abschnitte einzeln zusammenfassen, dann zusammenführen) für lange Texte.
 *
 * REGELN:
 * - Keine Fakten, Namen, Zahlen, Daten oder Zusagen erfinden (Prompt).
 * - Die Anfragen laufen nacheinander (kein Parallelverkehr), damit das
 *   gemeinsame Minutenlimit der Free-Modelle nicht doppelt beansprucht wird.
 * - Ein fehlgeschlagener Abschnitt verliert die bereits erreichten Teile:
 *   `ZusammenfassungFehler` enthält die fertigen Teile und der fehlgeschlagene
 *   Abschnitt; die UI bietet „Erneut versuchen“ (Fortsetzung ab diesem Abschnitt).
 * - `max_tokens` mindestens 2048 pro Anfrage; Reasoning-Aufwand „low“, wo das
 *   Modell es unterstützt (im Provider abgebildet).
 */

import type { LlmProvider } from '../providers/llm'
import {
  nachrichtZusammenfassen,
  nachrichtZusammenfassenMerge,
  summarizeUserMessage,
  type DocumentType,
  type SummarizeFocus,
  type SummarizeLength,
  type SummarizeOptions,
} from './prompts'

export const ZUSAMMENFASSEN_DEFAULTS = {
  /** Ab dieser Wortzahl wird Map-Reduce genutzt (konfigurierbar, mind. 3000). */
  mapReduceMinWords: 3000,
  /** Zielwortzahl pro Abschnitt (ca. 1.000–1.500). */
  sectionTargetWords: 1250,
  /** Überlappung zwischen Abschnitten in Wörtern (kleiner Überlapp). */
  overlapWords: 120,
  /** Kurze Pause zwischen zwei Anfragen (ms). */
  pauseMs: 1000,
  /** max_tokens pro Anfrage, mindestens 2048 (Settings-Wert darf nicht darunter gehen). */
  minMaxTokensPerCall: 2048,
} as const

export interface ZusammenfassenOptions extends SummarizeOptions {
  text: string
  /** max_tokens pro Anfrage (aus den Einstellungen, mind. 2048). */
  maxTokensPerCall?: number
  /** Ab dieser Wortzahl Map-Reduce (Standard 3000). */
  mapReduceMinWords?: number
  /** Zielwortzahl pro Abschnitt (Standard 1250). */
  sectionTargetWords?: number
  /** Überlappung in Wörtern (Standard 120). */
  overlapWords?: number
  /** Pause zwischen Anfragen in ms (Standard 1000). */
  pauseMs?: number
  /** Fortsetzung nach einem abgebrochenen Lauf. */
  resumeFrom?: { sectionIndex: number; partialTexts: string[] }
  /** Fortsetzung nach einem fehlgeschlagenen Zusammenführen (Teile schon vorhanden). */
  resumeMerge?: { partialTexts: string[] }
  /** Fortschritt für die UI (z. B. „Abschnitt 2 von 5“). */
  onProgress?: (progress: ZusammenfassungProgress) => void
}

export interface ZusammenfassungProgress {
  phase: 'map' | 'merge' | 'done'
  /** 1-basierte Abschnittsnummer während der Map-Phase. */
  currentSection?: number
  totalSections?: number
  /** Bisher verwendete Anfragen. */
  calls: number
  /** Vorab geschätzte Gesamtanzahl Anfragen. */
  estimatedCalls: number
  /** Alle bisherigen Teilergebnisse (zuletzt vollständig). */
  partialText?: string
}

export interface ZusammenfassungResult {
  text: string
  mode: 'direct' | 'map-reduce'
  /** Anzahl Abschnitte (0 bei direkter Zusammenfassung). */
  sections: number
  /** Tatsächliche Anfragen. */
  calls: number
  estimatedCalls: number
  totalWords: number
}

/** Fehler mit den bereits erreichten Teilen und dem fehlgeschlagenen Abschnitt. */
export class ZusammenfassungFehler extends Error {
  readonly partialTexts: string[]
  readonly failedSectionIndex: number
  readonly totalSections: number
  /** 'map' = Abschnitt fehlgeschlagen, 'merge' = Zusammenführung fehlgeschlagen. */
  readonly phase: 'map' | 'merge'
  readonly failedSectionText: string
  readonly usedCalls: number

  constructor(info: {
    partialTexts: string[]
    failedSectionIndex: number
    totalSections: number
    failedSectionText: string
    usedCalls: number
    phase?: 'map' | 'merge'
    cause?: unknown
  }) {
    super(
      `Abschnitt ${info.failedSectionIndex} von ${info.totalSections} konnte nicht zusammengefasst werden.`,
    )
    this.name = 'ZusammenfassungFehler'
    this.partialTexts = info.partialTexts
    this.failedSectionIndex = info.failedSectionIndex
    this.totalSections = info.totalSections
    this.phase = info.phase ?? 'map'
    this.failedSectionText = info.failedSectionText
    this.usedCalls = info.usedCalls
    if (info.cause !== undefined) (this as { cause?: unknown }).cause = info.cause
  }
}

export interface Section {
  index: number
  startParagraph: number
  endParagraph: number
  text: string
  words: number
}

/** Zählt Wörter (Leerzeichen-getrennt). */
export function countWords(text: string): number {
  const parts = text.trim().match(/\S+/g)
  return parts ? parts.length : 0
}

/**
 * Zerlegt in Absätze (leere Zeilen) bzw. Zeilen und packt sie zu Abschnitten
 * von etwa `targetWords` Wörtern. Die letzten bis zu drei Absätze der vorigen
 * Sektion werden als kleiner Überlapp erneut aufgenommen.
 */
export function buildSections(text: string, targetWords: number, overlapWords: number): Section[] {
  const paragraphs = splitParagraphs(text)
  if (paragraphs.length === 0) return []

  const sections: Section[] = []
  let start = 0
  let current: string[] = []
  let currentWords = 0

  const finalize = (endExclusive: number) => {
    sections.push({
      index: sections.length + 1,
      startParagraph: start,
      endParagraph: endExclusive - 1,
      text: current.join('\n\n'),
      words: currentWords,
    })
    current = []
    currentWords = 0
  }

  for (let i = 0; i < paragraphs.length; i++) {
    const words = countWords(paragraphs[i])
    if (current.length > 0 && currentWords + words > targetWords && currentWords >= targetWords * 0.6) {
      finalize(i)
      start = i
      if (overlapWords > 0) {
        const overlap: string[] = []
        let overlapCount = 0
        for (let k = i - 1; k >= 0 && overlap.length < 3 && overlapCount < overlapWords; k--) {
          overlap.unshift(paragraphs[k])
          overlapCount += countWords(paragraphs[k])
        }
        if (overlap.length > 0) {
          current = overlap
          currentWords = overlapCount
          start = i - overlap.length
        }
      }
    }
    current.push(paragraphs[i])
    currentWords += words
  }
  if (current.length > 0) finalize(paragraphs.length)
  return sections
}

function splitParagraphs(text: string): string[] {
  const blocks = text
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0)
  if (blocks.length > 0) return blocks
  const lines = text
    .split(/\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  return lines.length > 1 ? lines : text.trim() ? [text.trim()] : []
}

/** Schätzt die Anzahl der Anfragen, bevor eine Zusammenfassung gestartet wird. */
export function estimateAnfragen(
  text: string,
  options: { mapReduceMinWords?: number; sectionTargetWords?: number; overlapWords?: number } = {},
): number {
  const minWords = options.mapReduceMinWords ?? ZUSAMMENFASSEN_DEFAULTS.mapReduceMinWords
  if (countWords(text) < minWords) return 1
  const sections = buildSections(
    text,
    options.sectionTargetWords ?? ZUSAMMENFASSEN_DEFAULTS.sectionTargetWords,
    options.overlapWords ?? ZUSAMMENFASSEN_DEFAULTS.overlapWords,
  )
  return sections.length + 1 // Map-Anfragen + ein Zusammenführungs-Anfrage
}

/**
 * Warnung, wenn in der Fallback-Liste ein bezahltes Modell steht.
 * `models` sind die geladenen Modelle (mit isFree).
 */
export function paidFallbackWarning(
  models: { id: string; isFree: boolean }[],
  fallbackModelIds: string[],
): string | null {
  const paid = fallbackModelIds.filter((id) => {
    const model = models.find((m) => m.id === id)
    return model !== undefined && !model.isFree
  })
  if (paid.length === 0) return null
  return `Achtung: In der Fallback-Liste steht ${paid.length} bezahltes Modell${paid.length > 1 ? 'e' : ''}. Falls das Hauptmodell nicht antwortet, kann ein bezahltes Modell verwendet und berechnet werden.`
}

async function callModel(
  provider: LlmProvider,
  systemPrompt: string,
  userContent: string,
  maxTokens: number,
): Promise<string> {
  const result = await provider.chat({
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ],
    maxTokens: Math.max(ZUSAMMENFASSEN_DEFAULTS.minMaxTokensPerCall, maxTokens),
    reasoningEffort: 'low',
  })
  return result.content
}

export async function zusammenfassen(
  provider: LlmProvider,
  options: ZusammenfassenOptions,
): Promise<ZusammenfassungResult> {
  const config = {
    mapReduceMinWords: Math.max(3000, options.mapReduceMinWords ?? ZUSAMMENFASSEN_DEFAULTS.mapReduceMinWords),
    sectionTargetWords: options.sectionTargetWords ?? ZUSAMMENFASSEN_DEFAULTS.sectionTargetWords,
    overlapWords: options.overlapWords ?? ZUSAMMENFASSEN_DEFAULTS.overlapWords,
    pauseMs: options.pauseMs ?? ZUSAMMENFASSEN_DEFAULTS.pauseMs,
    maxTokensPerCall: options.maxTokensPerCall ?? ZUSAMMENFASSEN_DEFAULTS.minMaxTokensPerCall,
  }

  const totalWords = countWords(options.text)
  const useMapReduce = totalWords >= config.mapReduceMinWords
  const sections = useMapReduce ? buildSections(options.text, config.sectionTargetWords, config.overlapWords) : []
  const estimatedCalls = (useMapReduce ? sections.length : 1) + (useMapReduce ? 1 : 0)

  let calls = 0
  let partialTexts: string[] = options.resumeFrom?.partialTexts ? [...options.resumeFrom.partialTexts] : []
  let startSection = useMapReduce ? Math.max(1, options.resumeFrom?.sectionIndex ?? 1) : 1

  // Falls die Zusammenführung schon erfolgt ist, nur sie wiederholen.
  const hasMerge = useMapReduce && (options.resumeFrom?.sectionIndex === sections.length + 1)
  if (useMapReduce && hasMerge && partialTexts.length === 0) {
    // Fortsetzung ohne Teile: als eigener Lauf behandeln.
    partialTexts = []
  }
  if (options.resumeMerge) {
    partialTexts = [...options.resumeMerge.partialTexts]
  }

  const report = (progress: Omit<ZusammenfassungProgress, 'calls' | 'estimatedCalls'>) =>
    options.onProgress?.({ ...progress, calls, estimatedCalls })

  const call = (systemPrompt: string, userContent: string) =>
    callModel(provider, systemPrompt, userContent, config.maxTokensPerCall)

  if (!useMapReduce) {
    const prompt = nachrichtZusammenfassen({
      length: options.length,
      focus: options.focus,
      documentType: options.documentType,
    })
    const text = await call(prompt, summarizeUserMessage(options.text))
    calls++
    report({ phase: 'done' })
    return {
      text,
      mode: 'direct',
      sections: 0,
      calls,
      estimatedCalls,
      totalWords,
    }
  }

  // Zusammenführen kann entfallen, wenn alle Teilergebnisse schon vorliegen:
  // Fortsetzung nach Fehler in der Map-Phase (resumeFrom mit
  // sectionIndex = totalSections + 1) oder nach fehlgeschlagener
  // Zusammenführung (resumeMerge).
  const mergeOnly =
    useMapReduce &&
    (options.resumeFrom?.sectionIndex === sections.length + 1 || options.resumeMerge !== undefined) &&
    partialTexts.length === sections.length

  if (options.resumeMerge && partialTexts.length !== sections.length) {
    // Unvollständige Teilergebnisse: nicht stillschweigend verlieren.
    throw new ZusammenfassungFehler({
      partialTexts,
      failedSectionIndex: sections.length + 1,
      totalSections: sections.length,
      failedSectionText: 'Zusammenführung der Teilergebnisse',
      usedCalls: 0,
      phase: 'merge',
    })
  }

  // Map: Abschnitte nacheinander zusammenfassen (kein Parallelverkehr).
  if (!mergeOnly) {
    for (let i = startSection; i <= sections.length; i++) {
      if (i > startSection && config.pauseMs > 0) await sleep(config.pauseMs)
      const prompt = nachrichtZusammenfassen({
        length: options.length,
        focus: options.focus,
        documentType: options.documentType,
        sectionIndex: i,
        sectionTotal: sections.length,
      })
      try {
        const summary = await call(prompt, summarizeUserMessage(sections[i - 1].text))
        calls++
        partialTexts = [...partialTexts, summary]
        report({
          phase: 'map',
          currentSection: i,
          totalSections: sections.length,
          partialText: partialTexts.join('\n\n'),
        })
      } catch (error) {
        throw new ZusammenfassungFehler({
          partialTexts,
          failedSectionIndex: i,
          totalSections: sections.length,
          failedSectionText: sections[i - 1].text,
          usedCalls: calls,
          phase: 'map',
          cause: error,
        })
      }
    }
  } else {
    partialTexts = partialTexts.slice(0, sections.length)
  }

  // Reduce: alle Teilergebnisse ohne Wiederholungen zusammenführen.
  const mergePrompt = nachrichtZusammenfassenMerge({
    length: options.length,
    focus: options.focus,
    documentType: options.documentType,
  })
  try {
    const merged = await call(mergePrompt, `<partials>\n${partialTexts.join('\n\n---\n\n')}\n</partials>`)
    calls++
    report({ phase: 'merge', partialText: merged })
    return {
      text: merged,
      mode: 'map-reduce',
      sections: sections.length,
      calls,
      estimatedCalls,
      totalWords,
    }
  } catch (error) {
    throw new ZusammenfassungFehler({
      partialTexts,
      failedSectionIndex: sections.length + 1,
      totalSections: sections.length,
      failedSectionText: 'Zusammenführung der Teilergebnisse',
      usedCalls: calls,
      phase: 'merge',
      cause: error,
    })
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export type { SummarizeOptions, SummarizeLength, SummarizeFocus, DocumentType }