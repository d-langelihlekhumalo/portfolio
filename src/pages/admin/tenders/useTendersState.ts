import { useCallback, useEffect, useRef, useState } from 'react'
import type { ConflictSettings, ReadinessEntry, TendersState, TrackedTender } from './types'

/*
 * Tender shortlist, pipeline and readiness live in two places (same pattern as the roadmap):
 *
 * 1. localStorage — always written, so nothing is lost offline or in
 *    `npm run dev` (where there are no Pages Functions).
 * 2. Cloudflare KV via /api/admin/tenders/state — when the ADMIN_KV binding
 *    exists, so it follows you between laptop and phone. That route
 *    sits under /api/admin/*, so the existing Access-JWT middleware guards it.
 *
 * Single user, so conflict handling is simply "newest updatedAt wins".
 */

const LOCAL_KEY = 'tenders-state-v1'
const ENDPOINT = '/api/admin/tenders/state'

const emptyState = (): TendersState => ({
  version: 1,
  updatedAt: new Date(0).toISOString(),
  items: {},
  readiness: {},
  conflict: { keywords: [], notes: '' },
})
const SAVE_DELAY_MS = 1000

export type SyncMode = 'loading' | 'cloud' | 'local'
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

function isState(v: unknown): v is TendersState {
  return (
    typeof v === 'object' &&
    v !== null &&
    (v as TendersState).version === 1 &&
    typeof (v as TendersState).items === 'object'
  )
}

const withDefaults = (s: TendersState): TendersState => ({
  ...emptyState(),
  ...s,
  readiness: s.readiness ?? {},
  conflict: { ...{ keywords: [] as string[], notes: '' }, ...s.conflict },
})

function readLocal(): TendersState | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return isState(parsed) ? withDefaults(parsed) : null
  } catch {
    return null
  }
}

function writeLocal(state: TendersState) {
  try {
    window.localStorage.setItem(LOCAL_KEY, JSON.stringify(state))
  } catch {
    /* storage full or blocked — cloud copy (if any) still saves */
  }
}

/** null = endpoint unavailable (no KV binding, dev server, network). */
async function fetchRemote(): Promise<{ state: TendersState | null } | null> {
  try {
    const res = await fetch(ENDPOINT, { headers: { Accept: 'application/json' } })
    if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return null
    const body: unknown = await res.json()
    return { state: isState(body) ? withDefaults(body) : null }
  } catch {
    return null
  }
}

async function pushRemote(state: TendersState): Promise<boolean> {
  try {
    const res = await fetch(ENDPOINT, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    })
    return res.ok
  } catch {
    return false
  }
}

export function useTendersState() {
  const [state, setState] = useState<TendersState>(emptyState)
  const [mode, setMode] = useState<SyncMode>('loading')
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const dirty = useRef(false)
  const timer = useRef<number | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const local = readLocal()
      const remote = await fetchRemote()
      if (cancelled) return

      if (remote === null) {
        setState(local ?? emptyState())
        setMode('local')
        return
      }

      const r = remote.state
      const newest = r && (!local || r.updatedAt >= local.updatedAt) ? r : local
      setState(newest ?? emptyState())
      setMode('cloud')
      // Local copy was newer (edited offline) — bring the cloud up to date.
      if (local && newest === local && local !== r) {
        dirty.current = true
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // Persist after every change once loaded.
  useEffect(() => {
    if (mode === 'loading' || !dirty.current) return
    writeLocal(state)
    if (mode !== 'cloud') {
      setSaveStatus('saved')
      return
    }
    setSaveStatus('saving')
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      const ok = await pushRemote(state)
      setSaveStatus(ok ? 'saved' : 'error')
      if (ok) dirty.current = false
    }, SAVE_DELAY_MS)
  }, [state, mode])

  // Flush a pending save if the tab is hidden mid-debounce.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && dirty.current && mode === 'cloud') {
        navigator.sendBeacon?.(ENDPOINT, new Blob([JSON.stringify(state)], { type: 'application/json' }))
      }
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [state, mode])

  const touch = (fn: (s: TendersState) => TendersState) => {
    dirty.current = true
    setState((s) => ({ ...fn(s), updatedAt: new Date().toISOString() }))
  }

  /** Add, change or (with null) remove a tracked tender. */
  const updateTracked = useCallback((ocid: string, fn: (t: TrackedTender | undefined) => TrackedTender | null) => {
    touch((s) => {
      const next = fn(s.items[ocid])
      const items = { ...s.items }
      if (next) items[ocid] = { ...next, updatedAt: new Date().toISOString() }
      else delete items[ocid]
      return { ...s, items }
    })
  }, [])

  const updateReadiness = useCallback((id: string, patch: Partial<ReadinessEntry>) => {
    touch((s) => ({
      ...s,
      readiness: { ...s.readiness, [id]: { ...{ done: false, note: '' }, ...s.readiness[id], ...patch } },
    }))
  }, [])

  const updateConflict = useCallback((patch: Partial<ConflictSettings>) => {
    touch((s) => ({ ...s, conflict: { ...s.conflict, ...patch } }))
  }, [])

  return { state, mode, saveStatus, updateTracked, updateReadiness, updateConflict }
}
