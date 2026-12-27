export interface SttOptions {
  lang: string
  /** Steuert, ob das Ergebnis final ist oder Zwischenstände kommen. */
  interimResults?: boolean
  /** Mindestdauer der Stille, bis der Vorschlag als fertig gilt. */
  silenceMs?: number
}

export interface SttEvent {
  text: string
  final: boolean
}

export interface SttProvider {
  /** Ist die Web-Spracherkennung auf diesem Gerät/Browser verfügbar? */
  isSupported(): boolean
  /** Startet eine Diktat-Einheit; `onEvent` liefert Zwischen- und Endergebnisse. */
  start(options: SttOptions, onEvent: (event: SttEvent) => void): Promise<void>
  /** Bricht das laufende Diktat ab. */
  stop(): void
  /** Kurz: ist eine Sprache überhaupt installiert? */
  isLanguageAvailable(lang: string): Promise<boolean>
}