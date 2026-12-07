export interface TenderDocument {
  title: string
  url: string
}

/** A tender as the UI uses it, normalised from the GovPosts response (see normalise.ts). */
export interface Tender {
  ocid: string
  title: string
  description?: string
  buyer?: string
  buyerId?: string
  province?: string
  category?: string
  status?: string
  /** ISO string, SAST offset as GovPosts sends it. */
  closingAt?: string
  publishedAt?: string
  briefing?: unknown
  contact?: unknown
  documents: TenderDocument[]
  value?: number
  sourceUrl?: string
  raw: Record<string, unknown>
}

export type Stage = 'watching' | 'reviewing' | 'bidding' | 'submitted' | 'won' | 'lost' | 'no-bid'

export interface TrackedTender {
  ocid: string
  /** Enough to list it without calling the API again. */
  snapshot: Pick<Tender, 'title' | 'buyer' | 'closingAt' | 'province' | 'category' | 'status' | 'sourceUrl'>
  stage: Stage
  notes: string
  /** Go / no-go checklist ticks, keyed by BID_CHECKS id. */
  checks: Record<string, boolean>
  addedAt: string
  updatedAt: string
}

export interface ReadinessEntry {
  done: boolean
  note: string
}

export interface TendersState {
  version: 1
  updatedAt: string
  items: Record<string, TrackedTender>
  readiness: Record<string, ReadinessEntry>
}

export interface Filters {
  q: string
  category: string
  province: string
  status: string
  /** 'any' or a number of days from today. */
  closingWithin: string
  buyer: string
  buyerName: string
}
