import { useCallback, useEffect, useRef, useState } from 'react'
import { techHits } from './ocds'
import { loadDataset, saveDataset, writeSummary, emptyDataset, type Dataset } from './store'
import { syncEtenders, syncGovposts, HttpError, type SyncProgress } from './sync'
import type { Source } from './types'

const SOURCE_KEY = 'tenders-source-v1'
const WINDOW_KEY = 'tenders-window-v1'
/** Auto-refresh on visit when the last sync is older than this. */
const STALE_MS = 6 * 3600_000

export function readSource(): Source {
  try {
    return window.localStorage.getItem(SOURCE_KEY) === 'govposts' ? 'govposts' : 'etenders'
  } catch {
    return 'etenders'
  }
}

function readWindow(): number {
  try {
    const n = Number(window.localStorage.getItem(WINDOW_KEY))
    return [14, 30, 60].includes(n) ? n : 30
  } catch {
    return 30
  }
}

function summarise(d: Dataset) {
  const now = Date.now()
  const open = d.tenders.filter((t) => t.status === 'open' && (!t.closingAt || Date.parse(t.closingAt) >= now))
  writeSummary({
    source: d.source,
    total: open.length,
    openTech: open.filter((t) => techHits(t).length > 0).length,
    syncedAt: d.lastSyncAt,
  })
}

export function useDataset() {
  const [source, setSourceState] = useState<Source>(readSource)
  const [windowDays, setWindowState] = useState(readWindow)
  const [dataset, setDataset] = useState<Dataset>(() => emptyDataset(source))
  const [loaded, setLoaded] = useState(false)
  const [progress, setProgress] = useState<SyncProgress | null>(null)
  const [error, setError] = useState<{ code: string; message: string } | null>(null)
  const [syncing, setSyncing] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const autoSynced = useRef(false)

  useEffect(() => {
    let cancelled = false
    setLoaded(false)
    loadDataset(source).then((d) => {
      if (cancelled) return
      setDataset(d)
      setLoaded(true)
    })
    return () => {
      cancelled = true
    }
  }, [source])

  const sync = useCallback(async () => {
    if (abort.current) return
    const ctrl = new AbortController()
    abort.current = ctrl
    setSyncing(true)
    setError(null)
    setProgress({ daysDone: 0, daysTotal: 0, releases: 0, skipped: 0, failedDays: [] })
    let lastSave = 0
    const onProgress = (p: SyncProgress, partial: Dataset) => {
      setProgress(p)
      setDataset(partial)
      // Persist as we go, so closing the tab mid-sync keeps what's done.
      if (Date.now() - lastSave > 3000) {
        lastSave = Date.now()
        void saveDataset(partial)
      }
    }
    try {
      const base = await loadDataset(source)
      const next =
        source === 'etenders'
          ? await syncEtenders(base, windowDays, onProgress, undefined, ctrl.signal)
          : await syncGovposts(base, onProgress, ctrl.signal)
      setDataset(next)
      await saveDataset(next)
      summarise(next)
    } catch (e) {
      const code = e instanceof HttpError ? e.message : 'network'
      setError({
        code,
        message:
          code === 'not_configured'
            ? 'GovPosts key not set — switch to the National Treasury feed or add GOVPOSTS_API_KEY.'
            : e instanceof HttpError && e.status === 404
              ? 'The tenders proxy isn’t available here (local dev has no Pages Functions).'
              : 'Sync failed. Try again in a minute.',
      })
    } finally {
      abort.current = null
      setSyncing(false)
      setProgress((p) => (p ? { ...p } : p))
      window.setTimeout(() => setProgress(null), 4000)
    }
  }, [source, windowDays])

  const stop = useCallback(() => abort.current?.abort(), [])

  // Refresh automatically when the copy is stale (but never the very first, long sync).
  useEffect(() => {
    if (!loaded || autoSynced.current) return
    autoSynced.current = true
    const last = dataset.lastSyncAt ? Date.parse(dataset.lastSyncAt) : 0
    if (dataset.tenders.length > 0 && Date.now() - last > STALE_MS) void sync()
  }, [loaded, dataset, sync])

  const setSource = (s: Source) => {
    try {
      window.localStorage.setItem(SOURCE_KEY, s)
    } catch {
      /* ignore */
    }
    autoSynced.current = false
    setSourceState(s)
  }
  const setWindowDays = (n: number) => {
    try {
      window.localStorage.setItem(WINDOW_KEY, String(n))
    } catch {
      /* ignore */
    }
    setWindowState(n)
  }

  return { source, setSource, windowDays, setWindowDays, dataset, loaded, progress, syncing, error, sync, stop }
}
