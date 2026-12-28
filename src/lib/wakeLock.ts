/**
 * Wake Lock – hält den Bildschirm nur während der Aufnahme/Diktat wach.
 * Graceful Degradation: auf Geräten ohne Wake Lock API wird still ignoriert.
 */

let wakeLock: WakeLockSentinel | null = null

export async function requestWakeLock(): Promise<void> {
  if (!(navigator as any).wakeLock) return
  if (wakeLock) return
  try {
    wakeLock = await (navigator as any).wakeLock.request('screen')
  } catch {
    // Nicht verfügbar oder verweigert – still ignorieren (App muss offen bleiben reicht).
    wakeLock = null
  }
}

export async function releaseWakeLock(): Promise<void> {
  if (wakeLock) {
    try { await wakeLock.release() } catch { /* ignore */ }
    wakeLock = null
  }
}

export function isWakeLockActive(): boolean {
  return wakeLock !== null
}
