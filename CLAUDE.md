# Sprachassistent

Eine private PWA (Android, installiert über Chrome „Zum Startbildschirm hinzufügen“).
Deutsches UI, Inhalte Deutsch/Englisch/Spanisch, dark mode (System + manueller Schalter).

## Stack (nicht ohne Absprache ändern)
React 19 + Vite 8 + TypeScript (strict), Tailwind CSS 4, vite-plugin-pwa (Manifest, Service Worker, Offline-Shell),
IndexedDB über `idb`, Vitest 5 + jsdom, Provider-Interfaces für LLM/TTS/STT (OpenRouter als LLM,
Browser-`speechSynthesis` als TTS, Web Speech API `SpeechRecognition` als STT).

## Ordner
```
src/
  components/  UI-Komponenten (Tabs, Settings, Mode-Screens, ShareButton)
  providers/   LlmProvider / TtsProvider / SttProvider + Implementierungen (OpenRouter, Browser)
  lib/         Storage (IndexedDB), Prompt-Bausteine, Kostenrechnung, Teilen, Formatierung
  App.tsx      Router (Hash) + Layout + Modus-Tabs
  main.tsx     Einstieg
public/        PWA-Icons (icon.svg, maskable.svg)
```

## Befehle (Bedeutung in Klammern)
- `npm install` – Pakete installieren (erst nach Klonen/Clone)
- `npm run dev` – Entwicklungsserver starten (lokale URL, ggf. `--host` für Handy im Heimnetz; HTTPS nötig für Sprache/Service Worker)
- `npm run build` – Produktions-Build in `dist/` erstellen (inkl. Typ-Check)
- `npm test` – Vitest-Unit-Tests einmal ausführen
- `npm run test:watch` – Tests bei jeder Änderung automatisch neu
- `npm run typecheck` – nur TypeScript-Prüfung
- `npm run preview` – Build lokal testen (`dist/` vorher mit `npm run build` erzeugen)
- `npm run deploy` – Build erzeugen und Git pushen (GitHub Actions deployt danach nach GitHub Pages)

## Regeln (Leitplanken)
- Provider-Abstraktion: `LlmProvider`, `TtsProvider`, `SttProvider`. Ein Tausch muss nur ein Modul berühren.
- **Kein Invent erfinden:** Alle LLM-Prompts verbieten das Hinzufügen/Ändern/Verfinden von Fakten, Namen, Zahlen, Daten oder Zusagen; Ausgabe nur das Gewünschte (Liste: JSON-Array, Termin: JSON mit schema).
- Review vor Gebrauch: Ergebnis immer im editierbaren Feld zeigen, erst dann teilen/exportieren.
- API-Key: nur lokal (IndexedDB/Storage), nie im Code, nie in Logs, nie in Exporte, nie in Git. Settings-Karte: „Monatliche Ausgabenlimit in OpenRouter einstellen“.
- Fallback-Kette: bei 429/5xx das nächste Modell probieren, deutsche Fehlermeldungen, keine rohen Technikfehler.
- Kosten: Tokens und geschätzte Kosten pro Sitzung aus der Modell-Preisliste; Modellpreise werden zur Laufzeit von `/models` geladen.
- PWA kann nicht im Hintergrund aufnehmen: App muss offen bleiben (Wake Lock nur während Aufnahme/Diktat).
- KI-Services senden Text/Audio an Dritte (OpenRouter + Modelle, ggf. Server von Chrome für Web Speech). Hinweis in den Settings.
- **Keine neuen Dependencies oder Stack-Wechsel ohne Rückfrage.**
- UI-Sprache: Deutsch (Buttons, Fehlermeldungen, Hinweise). Kein Englisch in der Oberfläche.

## Phasenplan
- [x] Phase 1 – Foundation: Projekt, Git, CLAUDE.md, PWA/Manifest, GitHub Actions, UI-Shell, OpenRouter-Provider mit Fallback, Tests
- [ ] Phase 2 – Listen + Teilen (Web Share API), JSON Export/Import
- [ ] Phase 3 – Sprachausgabe, Diktat, Wake Lock, Nachricht, Übersetzen, Termin (.ics), Kostenblocker
- [ ] Phase 4 – Audio-Datei-Transkription, Share Target (Datei aus anderen Apps), Shortcuts, optional Extras

## Sicherheit / API-Key
- Key wird im Settings-Screen eingegeben, in `localStorage`/`IndexedDB` gespeichert (nicht im Export).
- Keine Secrets im Code, in Testdaten oder im Commit. Wenn ein Key committet wird: sofort keyumbauen in OpenRouter.
- GitHub: nur dein Repo, keine öffentlichen Keys. Der Dienst braucht HTTPS (GitHub Pages) für Service Worker.