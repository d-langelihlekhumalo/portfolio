import type { Source, Tender } from './types'

/*
 * The synced tender feed lives in IndexedDB in this browser (it's a few MB —
 * too big for localStorage, and it's public data that's quick to re-sync, so
 * it isn't sent to KV). A small summary goes to localStorage for the dashboard.
 */

export interface Dataset {
  version: 1
  source: Source
  tenders: Tender[]
  /** eTenders: release days (YYYY-MM-DD) fully fetched. */
  syncedDays: string[]
  /** GovPosts: last successful sync time, for updated_since. */
  lastSyncAt: string | null
}

export interface DatasetSummary {
  source: Source
  total: number
  openTech: number
  syncedAt: string | null
}

const DB = 'admin-tenders'
const STORE = 'kv'
const SUMMARY_KEY = 'tenders-summary-v1'

export const emptyDataset = (source: Source): Dataset => ({
  version: 1,
  source,
  tenders: [],
  syncedDays: [],
  lastSyncAt: null,
})

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function loadDataset(source: Source): Promise<Dataset> {
  try {
    const db = await open()
    return await new Promise((resolve) => {
      const req = db.transaction(STORE).objectStore(STORE).get(`dataset:${source}`)
      req.onsuccess = () => {
        const d = req.result as Dataset | undefined
        resolve(d?.version === 1 ? d : emptyDataset(source))
      }
      req.onerror = () => resolve(emptyDataset(source))
    })
  } catch {
    return emptyDataset(source)
  }
}

export async function saveDataset(d: Dataset): Promise<void> {
  try {
    const db = await open()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(d, `dataset:${d.source}`)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    /* private mode or quota — the page still works from memory */
  }
}

export function writeSummary(s: DatasetSummary) {
  try {
    window.localStorage.setItem(SUMMARY_KEY, JSON.stringify(s))
  } catch {
    /* not critical */
  }
}

export function readSummary(): DatasetSummary | null {
  try {
    const raw = window.localStorage.getItem(SUMMARY_KEY)
    return raw ? (JSON.parse(raw) as DatasetSummary) : null
  } catch {
    return null
  }
}
