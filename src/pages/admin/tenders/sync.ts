import { normaliseTender } from './normalise'
import { normaliseRelease } from './ocds'
import type { Dataset } from './store'
import type { Tender } from './types'

/*
 * Pulling the eTenders feed into the browser.
 *
 * The upstream API is slow and returns HTTP 500 for any page that contains a
 * broken release. So: fetch one release day at a time, a few days in
 * parallel; when a page fails with 500, re-fetch the same records in smaller
 * pages (10, then 1) and skip only the broken ones. Days that fail for other
 * reasons (timeouts) aren't marked as synced, so the next sync retries them.
 */

export interface PageResult {
  releases: unknown[]
  hasNext: boolean
}

/** Fetches one page of releases; throws HttpError on failure. Injected so it can be tested. */
export type FetchPage = (day: string, page: number, size: number) => Promise<PageResult>

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export interface SyncProgress {
  daysDone: number
  daysTotal: number
  releases: number
  skipped: number
  failedDays: string[]
}

export const PAGE_SIZE = 50
const CONCURRENCY = 4
/** Treasury sometimes publishes releases dated a few days back, so recent days are always re-fetched. */
const REFETCH_RECENT_DAYS = 3

export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Days in the window that still need fetching, newest first. */
export function daysToSync(windowDays: number, synced: string[], today = new Date()): string[] {
  const done = new Set(synced)
  const out: string[] = []
  for (let i = 0; i < windowDays; i++) {
    const d = new Date(today)
    d.setDate(d.getDate() - i)
    const day = isoDay(d)
    if (i < REFETCH_RECENT_DAYS || !done.has(day)) out.push(day)
  }
  return out
}

export const fetchPageViaProxy: FetchPage = async (day, page, size) => {
  const qs = new URLSearchParams({ dateFrom: day, dateTo: day, PageNumber: String(page), PageSize: String(size) })
  const res = await fetch(`/api/admin/etenders/releases?${qs}`, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new HttpError(res.status, `eTenders ${res.status}`)
  const body = (await res.json()) as { releases?: unknown[]; links?: { next?: string } }
  const releases = Array.isArray(body.releases) ? body.releases : []
  return { releases, hasNext: !!body.links?.next || releases.length >= size }
}

/**
 * Records [from, from+count) fetched in pages of `size`, splitting further on
 * 500s. Returns the releases it could get and how many it had to skip.
 */
async function fetchRange(
  fetchPage: FetchPage,
  day: string,
  from: number,
  count: number,
  size: number,
): Promise<{ releases: unknown[]; skipped: number }> {
  const out: unknown[] = []
  let skipped = 0
  for (let offset = from; offset < from + count; offset += size) {
    const page = offset / size + 1
    try {
      const r = await fetchPage(day, page, size)
      out.push(...r.releases)
      if (r.releases.length < size) break
    } catch (e) {
      if (!(e instanceof HttpError) || e.status !== 500) throw e
      if (size === 1) {
        skipped++
        continue
      }
      const smaller = size > 10 ? 10 : 1
      const sub = await fetchRange(fetchPage, day, offset, size, smaller)
      out.push(...sub.releases)
      skipped += sub.skipped
    }
  }
  return { releases: out, skipped }
}

/** Every release for one day. */
export async function fetchDay(
  fetchPage: FetchPage,
  day: string,
  size = PAGE_SIZE,
): Promise<{ releases: unknown[]; skipped: number }> {
  const releases: unknown[] = []
  let skipped = 0
  for (let page = 1; page <= 200; page++) {
    try {
      const r = await fetchPage(day, page, size)
      releases.push(...r.releases)
      if (!r.hasNext || r.releases.length < size) break
    } catch (e) {
      if (!(e instanceof HttpError) || e.status !== 500) throw e
      // A broken release somewhere in this page: fetch the same records in smaller pages.
      const sub = await fetchRange(fetchPage, day, (page - 1) * size, size, 10)
      releases.push(...sub.releases)
      skipped += sub.skipped
      // Can't know if there's a next page without the response; assume yes unless this page came up short.
      if (sub.releases.length + sub.skipped < size) break
    }
  }
  return { releases, skipped }
}

/** Keep the newest release per ocid; drop tenders closed more than `keepClosedDays` ago. */
export function merge(existing: Tender[], incoming: Tender[], keepClosedDays = 14, now = new Date()): Tender[] {
  const byId = new Map(existing.map((t) => [t.ocid, t]))
  for (const t of incoming) {
    const cur = byId.get(t.ocid)
    const newer =
      !cur || String((t.raw as { date?: string }).date ?? '') >= String((cur.raw as { date?: string }).date ?? '')
    if (newer) byId.set(t.ocid, t)
  }
  const cutoff = now.getTime() - keepClosedDays * 86_400_000
  return [...byId.values()].filter(
    (t) => !t.closingAt || Number.isNaN(Date.parse(t.closingAt)) || Date.parse(t.closingAt) >= cutoff,
  )
}

export async function syncEtenders(
  dataset: Dataset,
  windowDays: number,
  onProgress: (p: SyncProgress, partial: Dataset) => void,
  fetchPage: FetchPage = fetchPageViaProxy,
  signal?: AbortSignal,
): Promise<Dataset> {
  const days = daysToSync(windowDays, dataset.syncedDays)
  const progress: SyncProgress = { daysDone: 0, daysTotal: days.length, releases: 0, skipped: 0, failedDays: [] }
  let current = dataset
  const queue = [...days]

  const worker = async () => {
    while (queue.length && !signal?.aborted) {
      const day = queue.shift()!
      try {
        const r = await fetchDay(fetchPage, day)
        const tenders = r.releases.map((x) => normaliseRelease(x)).filter((t): t is Tender => !!t)
        current = {
          ...current,
          tenders: merge(current.tenders, tenders),
          syncedDays: [...new Set([...current.syncedDays, day])].sort(),
          lastSyncAt: new Date().toISOString(),
        }
        progress.releases += r.releases.length
        progress.skipped += r.skipped
      } catch {
        progress.failedDays.push(day)
      }
      progress.daysDone++
      onProgress({ ...progress }, current)
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, days.length) }, worker))
  // Forget synced days that have fallen out of the window.
  const all = daysToSync(windowDays, [], new Date())
  const oldest = all[all.length - 1] ?? ''
  return { ...current, syncedDays: current.syncedDays.filter((d) => d >= oldest) }
}

/** GovPosts: all open tenders (or changes since the last sync), following next_cursor. */
export async function syncGovposts(
  dataset: Dataset,
  onProgress: (p: SyncProgress, partial: Dataset) => void,
  signal?: AbortSignal,
): Promise<Dataset> {
  const progress: SyncProgress = { daysDone: 0, daysTotal: 0, releases: 0, skipped: 0, failedDays: [] }
  let current = dataset
  let cursor: string | null = null
  const started = new Date().toISOString()
  for (let i = 0; i < 100 && !signal?.aborted; i++) {
    const qs = new URLSearchParams({ status: 'all', limit: '100' })
    qs.set('updated_since', dataset.lastSyncAt ?? new Date(Date.now() - 60 * 86_400_000).toISOString())
    if (cursor) qs.set('cursor', cursor)
    const res = await fetch(`/api/admin/govposts/tenders?${qs}`, { headers: { Accept: 'application/json' } })
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null
      throw new HttpError(res.status, body?.error?.code ?? `GovPosts ${res.status}`)
    }
    const body = (await res.json()) as { data?: unknown[]; next_cursor?: string | null }
    const tenders = (body.data ?? [])
      .map(normaliseTender)
      .filter((t): t is Tender => !!t)
      .map((t) => ({ ...t, source: 'govposts' as const }))
    current = { ...current, tenders: merge(current.tenders, tenders) }
    progress.releases += tenders.length
    progress.daysDone++
    onProgress({ ...progress }, current)
    cursor = body.next_cursor ?? null
    if (!cursor) break
  }
  return { ...current, lastSyncAt: started }
}
