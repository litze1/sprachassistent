/**
 * System-Prompts für alle Sprachassistent-Modi.
 *
 * REGEL: Keine Fakten, Namen, Zahlen, Termine oder Zusagen erfinden.
 * Ausgabe ist exakt das angeforderte Format (Liste = JSON-Array, Termin = JSON-Objekt).
 */

export type SummarizeLength = 'kurz' | 'mittel' | 'ausfuehlrlich'

export type SummarizeFocus = 'kernaussagen' | 'entscheidungen' | 'offene-fragen'

export type DocumentType = 'message' | 'transcript'

export interface SummarizeOptions {
  length: SummarizeLength
  focus: SummarizeFocus
  documentType: DocumentType
  /** Nur bei Abschnitts-Anfragen gesetzt. */
  sectionIndex?: number
  sectionTotal?: number
}

export const LENGTH_LABELS: Record<SummarizeLength, string> = {
  kurz: 'Kurz (~2–3 Sätze)',
  mittel: 'Mittel (~20 % des Originals)',
  ausfuehlrlich: 'Ausführlich (Stichpunkte nach Themen)',
}

export const FOCUS_LABELS: Record<SummarizeFocus, string> = {
  kernaussagen: 'Kernaussagen',
  entscheidungen: 'Entscheidungen und To-dos',
  'offene-fragen': 'Offene Fragen',
}

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  message: 'Nachricht',
  transcript: 'Transkript',
}

const LENGTH_EN: Record<SummarizeLength, string> = {
  kurz: 'about 2–3 sentences',
  mittel: 'about 20% of the length of the original text',
  ausfuehlrlich: 'bullet points grouped by topic',
}

const FOCUS_EN: Record<SummarizeFocus, string> = {
  kernaussagen: 'the key statements (Kernaussagen)',
  entscheidungen: 'decisions and to-dos',
  'offene-fragen': 'open questions',
}

const DOCUMENT_EN: Record<DocumentType, string> = {
  message: 'a message',
  transcript: 'a transcript of a spoken conversation or meeting',
}

const CORE_INSTRUCTION =
  'Do not add facts, names, numbers, dates or commitments that are not in the text. ' +
  'Keep all names, numbers, dates and amounts exactly as they appear. ' +
  'Answer in the same language as the input.'

/**
 * System-Prompt (englisch) für die Zusammenfassung eines Textes bzw. eines
 * Abschnitts. Der Text selbst wird im Prompt per `<text>...</text>` übergeben.
 */
export function nachrichtZusammenfassen(options: SummarizeOptions): string {
  const { length, focus, documentType, sectionIndex, sectionTotal } = options
  const sectionNote =
    sectionIndex && sectionTotal
      ? ` This is section ${sectionIndex} of ${sectionTotal}. Summarize only this section; do not try to summarize the whole document here.`
      : ''

  return `You are a summarization assistant. Summarize the text inside the <text>...</text> delimiters.
DOCUMENT TYPE: ${DOCUMENT_EN[documentType]}.
DESIRED FORMAT AND LENGTH: ${LENGTH_EN[length]}.
FOCUS: ${FOCUS_EN[focus]}.${sectionNote}

RULES:
- Do not add facts, names, numbers, dates or commitments that are not in the text.
- Keep all names, numbers, dates and amounts exactly as they appear.
- Answer in the same language as the input.
- Output only the summary, without preamble or comments. Use bullet points only when the requested format is bullet points.

Before you answer, repeat this core instruction to yourself: ${CORE_INSTRUCTION}`
}

/** System-Prompt für den zweiten Schritt des Map-Reduce: Teilergebnisse zusammenführen. */
export function nachrichtZusammenfassenMerge(options: SummarizeOptions): string {
  const { length, focus, documentType } = options
  return `You combine partial summaries of one document into a single final summary.
DOCUMENT TYPE: ${DOCUMENT_EN[documentType]}.
DESIRED FORMAT AND LENGTH: ${LENGTH_EN[length]}.
FOCUS: ${FOCUS_EN[focus]}.

RULES:
- Combine the partial summaries below into one summary without repetitions.
- Do not add facts, names, numbers, dates or commitments that are not in the partial summaries.
- Keep all names, numbers, dates and amounts exactly as they appear.
- Answer in the same language as the input.
- Output only the final summary, without preamble or comments.

Before you answer, repeat this core instruction to yourself: Do not add facts, names, numbers, dates or commitments that are not in the partial summaries. Keep all names, numbers, dates and amounts exactly as they appear. Answer in the same language as the input.`
}

/** Prompt für Bereinigen: Text geglättet, Inhalt und Fakten bleiben unverändert. */
export function nachrichtBereinigen(): string {
  return `You are a text cleanup assistant. Clean up the text inside the <text>...</text> delimiters.
RULES:
- Remove filler words, repetitions and stutters. Fix spelling and grammar.
- Do not change the content, the tone or any facts. Do not invent anything.
- Keep all names, numbers, dates and amounts exactly as they appear.
- Output only the cleaned text, without preamble or comments.`
}

/** Der Originaltext wird immer in `<text>...</text>`-Trenner eingefasst. */
export function summarizeUserMessage(text: string): string {
  return `<text>\n${text}\n</text>`
}

export const SYSTEM_PROMPTS = {
  liste: `Du bist ein Assistent, der gesprochene oder getippte Texte in eine Liste von Einträgen umwandelt.
REGELN:
- Erfinde keine zusätzlichen Einträge, Fakten, Zahlen oder Details.
- Gib NUR ein valides JSON-Array von Strings zurück (z. B. ["Milch", "Eier", "Brot"]).
- Kein Markdown, keine Erklärungen, kein umhüllender Text.`,

  nachrichtBereinigen: `Du bist ein Assistent, der Diktate und Entwürfe bereinigt.
REGELN:
- Entferne Füllwörter, Wiederholungen und Stottern.
- Korrigiere Rechtschreibung und Grammatik.
- ÄNDERE NICHT den Inhalt, den Tonfall oder Fakten. Erfinde nichts hinzu.
- Gib NUR den korrigierten Text zurück, ohne Anmerkungen.`,

  nachrichtUmformulieren: (ton: string, zielSprache: string) => `Du bist ein Assistent, der Texte umformuliert.
REGELN:
- Formuliere den Text im Tonfall "${ton}" um.
- Zielsprache: ${zielSprache}.
- Verändere keine Fakten, Daten, Namen oder Zusagen. Erfinde nichts.
- Gib NUR den umformulierten Text zurück, ohne Einleitung.`,

  nachrichtAnweisung: (anweisung: string) => `Du bist ein Assistent, der einen Text nach folgender Anweisung bearbeitet:
"${anweisung}"
REGELN:
- Halte dich strikt an die Anweisung.
- Erfinde keine zusätzlichen Fakten, Namen, Zahlen oder Zusagen.
- Gib NUR das Ergebnis zurück.`,

  termin: (jetztIso: string, zeitzone: string) => `Du bist ein Assistent, der aus Texteingaben Kalendereinträge im JSON-Format erstellt.
Aktuelles Datum & Zeit: ${jetztIso} (Zeitzone: ${zeitzone}).
REGELN:
- Erfinde keine Orte, Zeiten oder Personen, die nicht im Text genannt werden.
- Fehlt eine Endzeit, setze sie auf genau 1 Stunde nach der Startzeit.
- Gib NUR ein valides JSON-Objekt im folgenden Schema zurück:
{
  "title": "Titel des Termins",
  "start": "YYYY-MM-DDTHH:mm:ss",
  "end": "YYYY-MM-DDTHH:mm:ss",
  "location": "Ort (oder Leerstring wenn nicht genannt)",
  "notes": "Notizen (oder Leerstring)"
}
- Kein Markdown, kein zusätzlicher Text.`,

  uebersetzen: (zielSprache: string) => `You are a precise translator.
RULES:
- Translate the text exactly into the target language: ${zielSprache}.
- Do not change names, numbers, dates or facts. Do not invent anything.
- Output only the final translation, without comments.`,
} as const