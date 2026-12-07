import { normaliseTender } from './normalise'
import { normaliseRelease } from './ocds'
import type { Filters, Tender } from './types'

/** Calls go to our own Access-gated proxy (functions/api/admin/govposts), never to GovPosts directly. */
const BASE = '/api/admin/govposts/tenders'

export const DEFAULT_ATTRIBUTION = 'Data via GovPosts, from National Treasury eTenders'

export class ApiError extends Error {
  code: string
  retryAfter?: number
  constructor(code: string, message: string, retryAfter?: number) {
    super(message)
    this.code = code
    this.retryAfter = retryAfter
  }
}

async function get(path: string, params?: URLSearchParams): Promise<Record<string, unknown>> {
  let res: Response
  try {
    res = await fetch(`${BASE}${path}${params && [...params].length ? `?${params}` : ''}`, {
      headers: { Accept: 'application/json' },
    })
  } catch {
    throw new ApiError('network', 'Couldn’t reach the tenders service. Check your connection.')
  }
  const isJson = res.headers.get('content-type')?.includes('application/json')
  const body: unknown = isJson ? await res.json().catch(() => null) : null
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string } } | null)?.error
    const retry = Number(res.headers.get('Retry-After')) || undefined
    if (res.status === 404 && !isJson)
      throw new ApiError('no_proxy', 'The tenders proxy isn’t available here (local dev has no Pages Functions).')
    throw new ApiError(
      err?.code ?? `http_${res.status}`,
      err?.message ?? `Tenders request failed (${res.status})`,
      retry,
    )
  }
  return (body ?? {}) as Record<string, unknown>
}

const attributionOf = (body: Record<string, unknown>) => {
  const meta = body.meta as { attribution?: unknown } | undefined
  return typeof meta?.attribution === 'string' ? meta.attribution : DEFAULT_ATTRIBUTION
}

function addDays(days: number) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

export function filtersToParams(f: Filters, cursor?: string | null): URLSearchParams {
  const p = new URLSearchParams()
  if (f.q.trim()) p.set('q', f.q.trim())
  if (f.category) p.set('category', f.category)
  if (f.province) p.set('province', f.province)
  if (f.status) p.set('status', f.status)
  if (f.buyer) p.set('buyer', f.buyer)
  if (f.closingWithin !== 'any') p.set('closing_before', addDays(Number(f.closingWithin)))
  p.set('limit', '50')
  if (cursor) p.set('cursor', cursor)
  return p
}

export async function listTenders(f: Filters, cursor?: string | null) {
  const body = await get('', filtersToParams(f, cursor))
  const data = Array.isArray(body.data) ? body.data : []
  return {
    tenders: data.map(normaliseTender).filter((t): t is Tender => !!t),
    nextCursor: typeof body.next_cursor === 'string' && body.next_cursor ? body.next_cursor : null,
    attribution: attributionOf(body),
  }
}

export async function getTender(ocid: string) {
  const body = await get(`/${encodeURIComponent(ocid)}`)
  const record = (body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : body) as unknown
  return { tender: normaliseTender(record), attribution: attributionOf(body) }
}

export interface CategoryCount {
  slug: string
  name: string
  open?: number
}

export async function listCategories(): Promise<CategoryCount[]> {
  const body = await get('/categories')
  const data = Array.isArray(body.data) ? body.data : Array.isArray(body) ? (body as unknown[]) : []
  return data
    .map((c): CategoryCount | null => {
      if (typeof c !== 'object' || c === null) return null
      const o = c as Record<string, unknown>
      const slug = String(o.slug ?? o.id ?? '')
      if (!slug) return null
      const open = [o.open, o.open_count, o.count].find((n) => typeof n === 'number') as number | undefined
      return { slug, name: String(o.name ?? o.label ?? slug), open }
    })
    .filter((c): c is CategoryCount => !!c)
}

export interface BuyerHit {
  id: string
  name: string
  open?: number
}

export async function searchBuyers(q: string): Promise<BuyerHit[]> {
  const body = await get('/buyers', new URLSearchParams({ q }))
  const data = Array.isArray(body.data) ? body.data : []
  return data
    .map((b): BuyerHit | null => {
      if (typeof b !== 'object' || b === null) return null
      const o = b as Record<string, unknown>
      const id = String(o.id ?? o.slug ?? '')
      if (!id) return null
      const open = [o.open, o.open_count, o.count].find((n) => typeof n === 'number') as number | undefined
      return { id, name: String(o.name ?? id), open }
    })
    .filter((b): b is BuyerHit => !!b)
}

/** One tender from the official feed, for deep links to tenders not in the local copy. */
export async function getEtendersRelease(ocid: string): Promise<Tender | null> {
  const res = await fetch(`/api/admin/etenders/release/${encodeURIComponent(ocid)}`, {
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) throw new ApiError(`http_${res.status}`, `Couldn’t load the tender (${res.status})`)
  const body = (await res.json()) as { releases?: unknown[] } & Record<string, unknown>
  const release = Array.isArray(body.releases) ? body.releases[0] : body
  return normaliseRelease(release)
}
