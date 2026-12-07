import { PROVINCES } from './data'
import type { Tender, TenderDocument } from './types'

/*
 * National Treasury eTenders publishes OCDS 1.1 releases. The standard
 * fields are reliable (tender.title, description, status, tenderPeriod,
 * documents, buyer); South African extras (province, category, briefing
 * session, contact person) vary, so they're read defensively and the raw
 * release is always kept.
 *
 * Known quirks: most titles are bare reference codes, contact blocks are
 * often stripped, and values are usually zero.
 */

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (...vals: unknown[]): string | undefined => {
  for (const v of vals) {
    if (typeof v === 'string' && v.trim()) return v.trim()
    if (typeof v === 'number') return String(v)
  }
  return undefined
}
const name = (v: unknown) => (isObj(v) ? str(v.name, v.description, v.label) : str(v))

/** "RFX 60000003542", "DOH/2026/14", "BID NO: 12/2026" … */
export function looksLikeReference(title: string): boolean {
  const t = title.trim()
  if (t.length > 60) return false
  const words = t.split(/\s+/)
  const digits = (t.match(/\d/g) ?? []).length
  return words.length <= 6 && digits >= 3 && digits / t.replace(/\s/g, '').length > 0.3
}

function firstSentence(text: string, max = 140): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  const cut = clean.split(/(?<=[.;:])\s/)[0]
  const s = cut.length >= 25 ? cut : clean
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s
}

export function provinceSlug(v?: string): string | undefined {
  if (!v) return undefined
  const k = v.toLowerCase().replace(/[^a-z]/g, '')
  const hit = PROVINCES.find(
    (p) => p.value.replace(/-/g, '') === k || p.label.toLowerCase().replace(/[^a-z]/g, '') === k,
  )
  if (hit) return hit.value
  if (k === 'kzn') return 'kwazulu-natal'
  if (k === 'national') return 'national'
  return v
}

function documents(tender: Obj): TenderDocument[] {
  const list = Array.isArray(tender.documents) ? tender.documents : []
  return list
    .map((d) => {
      if (!isObj(d)) return null
      const url = str(d.url)
      if (!url || !/^https?:\/\//i.test(url)) return null
      return { title: str(d.title, d.description, d.documentType) ?? 'Document', url }
    })
    .filter((d): d is TenderDocument => !!d)
}

/** Normalise one OCDS release into a Tender. */
export function normaliseRelease(input: unknown, now = new Date()): Tender | null {
  if (!isObj(input)) return null
  const r = input
  const ocid = str(r.ocid)
  if (!ocid) return null
  const tender = isObj(r.tender) ? r.tender : {}
  const period = isObj(tender.tenderPeriod) ? tender.tenderPeriod : {}
  const parties = Array.isArray(r.parties) ? r.parties.filter(isObj) : []
  const buyerParty = parties.find(
    (p) => Array.isArray(p.roles) && (p.roles.includes('buyer') || p.roles.includes('procuringEntity')),
  )

  const rawTitle = str(tender.title) ?? ''
  const description = str(tender.description)
  const isRef = !!rawTitle && looksLikeReference(rawTitle)
  const title =
    isRef && description
      ? firstSentence(description)
      : rawTitle || (description ? firstSentence(description) : 'Untitled tender')
  const reference = isRef ? rawTitle : str(tender.id, tender.tenderNumber, tender.bidNumber)

  const closingAt = str(period.endDate)
  const closingTime = closingAt ? new Date(closingAt).getTime() : NaN
  const ocdsStatus = str(tender.status)?.toLowerCase()
  const status =
    ocdsStatus === 'cancelled' || ocdsStatus === 'withdrawn'
      ? 'cancelled'
      : ocdsStatus === 'complete' && Array.isArray(r.awards) && r.awards.length
        ? 'awarded'
        : !Number.isNaN(closingTime) && closingTime < now.getTime()
          ? 'closed'
          : 'open'

  const value =
    isObj(tender.value) && typeof tender.value.amount === 'number' && tender.value.amount > 0
      ? tender.value.amount
      : undefined
  const delivery = isObj(tender.deliveryLocation) ? tender.deliveryLocation : {}

  return {
    ocid,
    title,
    reference: reference && reference !== title ? reference : undefined,
    source: 'etenders',
    description,
    buyer: name(r.buyer) ?? name(buyerParty) ?? name(tender.procuringEntity),
    buyerId: isObj(r.buyer) ? str(r.buyer.id) : undefined,
    province: provinceSlug(
      str(
        tender.province,
        delivery.province,
        delivery.region,
        isObj(buyerParty?.address) ? (buyerParty!.address as Obj).region : undefined,
      ),
    ),
    category: str(tender.category, tender.mainProcurementCategory),
    status,
    closingAt,
    publishedAt: str(period.startDate, r.date),
    briefing: tender.briefingSession ?? tender.briefing,
    contact:
      tender.contactPerson ??
      (isObj(buyerParty?.contactPoint) && Object.keys(buyerParty!.contactPoint as Obj).length
        ? buyerParty!.contactPoint
        : undefined),
    documents: documents(tender),
    value,
    sourceUrl: undefined,
    raw: r,
  }
}

/* ── Tech detection ─────────────────────────────────────────────────────── */

const TECH_TERMS = [
  'software',
  'system development',
  'information technology',
  'information system',
  'ict',
  'website',
  'web site',
  'web portal',
  'portal',
  'web-based',
  'web based',
  'application development',
  'mobile app',
  'app development',
  'cloud',
  'hosting',
  'microsoft',
  'azure',
  'office 365',
  'm365',
  'database',
  'data analytics',
  'business intelligence',
  'power bi',
  'erp',
  'sap',
  'crm',
  'cyber',
  'networking',
  'wi-fi',
  'servers',
  'data centre',
  'digital transformation',
  'digitisation',
  'digitization',
  'programming',
  'systems integration',
  'artificial intelligence',
  'machine learning',
  'computer',
  'laptops',
  'it support',
  'it services',
  'it infrastructure',
  'helpdesk',
  'service desk',
]

function wordMatch(text: string, term: string): boolean {
  const t = term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^a-z0-9])${t}([^a-z0-9]|$)`, 'i').test(text)
}

export function searchableText(t: Tender): string {
  return [t.title, t.reference, t.description, t.buyer, t.category].filter(Boolean).join(' \n ').toLowerCase()
}

/** Which tech terms a tender mentions (empty = probably not tech work). */
export function techHits(t: Tender): string[] {
  const text = searchableText(t)
  const hits = TECH_TERMS.filter((term) => wordMatch(text, term))
  if (t.category && /software|ict|information technology|it\b/i.test(t.category)) hits.unshift(t.category)
  return [...new Set(hits)]
}

/** Your contract keywords that a tender mentions. */
export function conflictHits(t: Tender, keywords: string[]): string[] {
  const text = searchableText(t)
  return keywords.map((k) => k.trim()).filter((k) => k.length > 1 && wordMatch(text, k))
}

/** All words must match (case-insensitive, prefix match). */
export function matchesQuery(t: Tender, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const text = searchableText(t)
  return words.every((w) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(text))
}
