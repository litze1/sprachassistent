import { openDB } from 'idb'
import type { AppSettings, HistoryEntry } from './types'
import { DEFAULT_SETTINGS, STORAGE_KEYS } from './types'

const DB_NAME = 'sprachassistent'
const DB_VERSION = 1

function openDb() {
  return openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv')
      if (!db.objectStoreNames.contains('history')) {
        const store = db.createObjectStore('history', { keyPath: 'id' })
        store.createIndex('at', 'at')
      }
    },
  })
}

let dbPromise: ReturnType<typeof openDb> | null = null

function getDb() {
  if (!dbPromise) dbPromise = openDb()
  return dbPromise
}

export async function loadSettings(): Promise<AppSettings> {
  const db = await getDb()
  const saved = (await db.get('kv', STORAGE_KEYS.settings)) as AppSettings | undefined
  if (!saved) return { ...DEFAULT_SETTINGS }
  return { ...DEFAULT_SETTINGS, ...saved }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await getDb()
  await db.put('kv', settings, STORAGE_KEYS.settings)
}

/** Der API-Key wird separat und nie im Export gespeichert/angezeigt. */
export async function saveApiKey(apiKey: string): Promise<void> {
  const db = await getDb()
  const existing = (await db.get('kv', STORAGE_KEYS.settings)) as AppSettings | undefined
  const next: AppSettings = { ...(existing ?? DEFAULT_SETTINGS), apiKey }
  await db.put('kv', next, STORAGE_KEYS.settings)
}

export async function clearApiKey(): Promise<void> {
  const db = await getDb()
  const existing = (await db.get('kv', STORAGE_KEYS.settings)) as AppSettings | undefined
  if (!existing) return
  await db.put('kv', { ...existing, apiKey: '' }, STORAGE_KEYS.settings)
}

export async function loadHistory(): Promise<HistoryEntry[]> {
  const db = await getDb()
  const all = (await db.getAll('history')) as HistoryEntry[]
  return all.sort((a, b) => (a.at < b.at ? 1 : -1))
}

export async function addHistoryEntry(entry: HistoryEntry): Promise<void> {
  const db = await getDb()
  await db.put('history', entry)
}

/** Export ohne API-Key. */
export async function exportAllData(): Promise<string> {
  const db = await getDb()
  const settings = (await db.get('kv', STORAGE_KEYS.settings)) as AppSettings | undefined
  const history = (await db.getAll('history')) as HistoryEntry[]
  const safeSettings = settings ? { ...settings, apiKey: '' } : null
  const payload = {
    app: 'Sprachassistent',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: safeSettings,
    history,
  }
  return JSON.stringify(payload, null, 2)
}

export async function importAllData(json: string): Promise<{ history: number; settings: boolean }> {
  const parsed = JSON.parse(json) as { app?: string; settings?: AppSettings; history?: HistoryEntry[] }
  if (parsed.app !== 'Sprachassistent') {
    throw new Error('Diese Datei gehört nicht zu Sprachassistent.')
  }
  const db = await getDb()
  let settingsImported = false
  if (parsed.settings) {
    const settings = { ...DEFAULT_SETTINGS, ...parsed.settings, apiKey: '' }
    await db.put('kv', settings, STORAGE_KEYS.settings)
    settingsImported = true
  }
  let count = 0
  for (const entry of parsed.history ?? []) {
    if (entry?.id && entry?.result) {
      await db.put('history', entry)
      count++
    }
  }
  return { history: count, settings: settingsImported }
}

export async function clearAllData(): Promise<void> {
  const db = await getDb()
  await db.delete('kv', STORAGE_KEYS.settings)
  await db.clear('history')
}