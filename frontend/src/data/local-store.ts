import { SEED_ROWS } from './seed'
import type { EntryRow } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
const STORAGE_KEY = 'lab-analysis-desk:entries'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function readStorage(): Record<string, EntryRow[]> {
  const fallback = clone(SEED_ROWS)
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, EntryRow[]>
    return { ...fallback, ...parsed }
  } catch {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
}

let cache: Record<string, EntryRow[]> | null = null

// 跨标签页/窗口同步：补登记在另一个窗口发生时，本窗口的缓存与订阅者也要刷新。
type StorageListener = (rows: Record<string, EntryRow[]>) => void
const storageListeners = new Set<StorageListener>()
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY || !event.newValue) return
    try {
      const parsed = JSON.parse(event.newValue) as Record<string, EntryRow[]>
      cache = { ...clone(SEED_ROWS), ...parsed }
      storageListeners.forEach((listener) => listener(cache as Record<string, EntryRow[]>))
    } catch {
      // 忽略无法解析的跨窗口写入
    }
  })
}

export function subscribeEntryChanges(listener: StorageListener): () => void {
  storageListeners.add(listener)
  return () => storageListeners.delete(listener)
}

// 同标签页内任意 saveRows 都会通知订阅者（例如通用登记/动作流转写入仪器行后，
// 检定复核面板需要立即重算，而不必等刷新或跨窗口 storage 事件）。
type RowChangeListener = () => void
const rowChangeListeners = new Set<RowChangeListener>()

export function subscribeRowChanges(listener: RowChangeListener): () => void {
  rowChangeListeners.add(listener)
  return () => rowChangeListeners.delete(listener)
}

export function allRows(): Record<string, EntryRow[]> {
  if (cache === null) {
    cache = readStorage()
  }
  return cache
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

export function saveRows(key: string, rows: EntryRow[]): void {
  const next = { ...allRows(), [key]: rows }
  cache = next
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }
  rowChangeListeners.forEach((listener) => listener())
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  return rows
}

export function storageKey(): string {
  return STORAGE_KEY
}
