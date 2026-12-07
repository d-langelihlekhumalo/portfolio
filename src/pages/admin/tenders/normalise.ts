import type { Tender, TenderDocument } from './types'

/*
 * GovPosts documents its query parameters but not every response field name
 * (the OpenAPI spec lives at /api/v1/tenders/openapi.json). So this reads the
 * likely names defensively, and the drawer also shows every raw field — once
 * a real response has been seen, tighten these to the exact names.
 */

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

function str(...vals: unknown[]): string | undefined {
  for (const v of vals) {
    if (typeof v === 'string' && v.trim()) return v.trim()
    if (typeof v === 'number') return String(v)
  }
  return undefined
}

/** A string, or the readable part of a {name|label|slug} object. */
function label(v: unknown): string | undefined {
  if (isObj(v)) return str(v.name, v.label, v.title, v.slug, v.id)
  return str(v)
}

function num(...vals: unknown[]): number | undefined {
  for (const v of vals) {
    if (typeof v === 'number' && Number.isFinite(v)) return v
    if (isObj(v)) {
      const n = num(v.amount, v.value)
      if (n !== undefined) return n
    }
    if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v)
  }
  return undefined
}

function documents(raw: Obj, tender: Obj): TenderDocument[] {
  const list = [raw.documents, raw.document_links, raw.docs, tender.documents].find(Array.isArray) as
    unknown[] | undefined
  if (!list) return []
  return list
    .map((d) => {
      if (typeof d === 'string') return { title: 'Document', url: d }
      if (!isObj(d)) return null
      const url = str(d.url, d.href, d.link, d.download_url)
      if (!url) return null
      return { title: str(d.title, d.name, d.description, d.filename) ?? 'Document', url }
    })
    .filter((d): d is TenderDocument => !!d && /^https?:\/\//i.test(d.url))
}

export function normaliseTender(input: unknown): Tender | null {
  if (!isObj(input)) return null
  const raw = input
  const tender = isObj(raw.tender) ? raw.tender : {}
  const period = isObj(tender.tenderPeriod) ? tender.tenderPeriod : {}
  const ocid = str(raw.ocid, raw.id, tender.id)
  if (!ocid) return null
  const links = isObj(raw.links) ? raw.links : {}
  const sourceUrl = str(
    raw.url,
    raw.source_url,
    raw.etenders_url,
    raw.official_url,
    links.etenders,
    links.official,
    links.source,
  )
  return {
    ocid,
    title: str(raw.title, tender.title) ?? 'Untitled tender',
    description: str(raw.description, raw.summary, tender.description),
    buyer: label(raw.buyer) ?? str(raw.buyer_name, raw.organ_of_state, raw.department),
    buyerId: isObj(raw.buyer) ? str(raw.buyer.id, raw.buyer.slug) : str(raw.buyer_id),
    province: label(raw.province) ?? str(raw.province_name),
    category: label(raw.category) ?? str(raw.category_name, raw.category_slug),
    status: label(raw.status) ?? str(tender.status),
    closingAt: str(raw.closing_at, raw.closes_at, raw.closing, raw.closing_date, raw.closing_time, period.endDate),
    publishedAt: str(raw.published_at, raw.date_published, raw.published, raw.first_seen_at),
    briefing: raw.briefing ?? raw.briefing_session,
    contact: raw.contact ?? raw.contact_person,
    documents: documents(raw, tender),
    value: num(raw.value, raw.estimated_value, raw.amount, tender.value),
    sourceUrl: sourceUrl && /^https?:\/\//i.test(sourceUrl) ? sourceUrl : undefined,
    raw,
  }
}

/** Whole days from today until the closing date (negative once closed). */
export function daysUntil(iso?: string, now = new Date()): number | null {
  if (!iso) return null
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return null
  return Math.floor((t.getTime() - now.getTime()) / 86_400_000)
}

export function formatClosing(iso?: string): string {
  if (!iso) return 'No closing date'
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return iso
  return t.toLocaleString('en-ZA', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Johannesburg',
  })
}

/** Render any briefing/contact value (string, object, list) as readable lines. */
export function readable(v: unknown): string[] {
  if (v === null || v === undefined || v === '') return []
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return [String(v)]
  if (Array.isArray(v)) return v.flatMap(readable)
  if (isObj(v))
    return Object.entries(v)
      .filter(([, val]) => val !== null && val !== undefined && val !== '')
      .map(([k, val]) => `${k.replace(/_/g, ' ')}: ${typeof val === 'object' ? JSON.stringify(val) : String(val)}`)
  return []
}
