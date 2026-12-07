import { useEffect, useState } from 'react'
import { ExternalLink, FileText, Star } from 'lucide-react'
import { cn } from '@/utils/cn'
import { Disclosure, Drawer, SelectField, focusRing, inputClass } from '../salary/ui'
import { ApiError, DEFAULT_ATTRIBUTION, getEtendersRelease, getTender } from './api'
import { BID_CHECKS, STAGES, categoryLabel, provinceLabel } from './data'
import { daysUntil, formatClosing, readable } from './normalise'
import { conflictHits, techHits } from './ocds'
import type { ConflictDecision, Source, Stage, Tender, TrackedTender } from './types'

export function ClosingBadge({ iso, status }: { iso?: string; status?: string }) {
  const d = daysUntil(iso)
  if (status && status !== 'open') return <span className="text-xs capitalize text-text-secondary">{status}</span>
  if (d === null) return null
  const urgent = d <= 7
  return (
    <span
      className={cn(
        'whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums',
        urgent ? 'border-primary/60 text-primary' : 'border-border text-text-secondary',
      )}
    >
      {d < 0 ? 'Closed' : d === 0 ? 'Closes today' : `${d} day${d === 1 ? '' : 's'} left`}
    </span>
  )
}

const DECISIONS: { value: ConflictDecision; label: string }[] = [
  { value: 'unchecked', label: 'Not checked yet' },
  { value: 'clear', label: 'Clear — no overlap with my employer' },
  { value: 'possible', label: 'Possible conflict — don’t bid' },
  { value: 'ask', label: 'Unsure — ask my employer first' },
]

function ConflictSection({
  hits,
  tech,
  hasKeywords,
  decision,
  onDecide,
}: {
  hits: string[]
  tech: string[]
  hasKeywords: boolean
  decision?: ConflictDecision
  onDecide?: (d: ConflictDecision) => void
}) {
  return (
    <section className={cn('rounded-lg border p-4', hits.length ? 'border-primary/60' : 'border-border')}>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">Contract check</h3>
      <p className="mt-2 text-sm text-text">
        {!hasKeywords
          ? 'Add words from your employment contract on the Readiness tab to flag overlaps automatically.'
          : hits.length
            ? `Mentions ${hits.map((h) => `“${h}”`).join(', ')} from your contract list — check before going further.`
            : 'None of your contract words appear. Still read the scope before deciding.'}
      </p>
      {tech.length > 0 && (
        <p className="mt-1 text-xs text-text-secondary">Tech signals: {tech.slice(0, 6).join(', ')}</p>
      )}
      {onDecide ? (
        <div className="mt-3">
          <SelectField label="Your decision" value={decision ?? 'unchecked'} onChange={onDecide} options={DECISIONS} />
        </div>
      ) : (
        <p className="mt-2 text-xs text-text-secondary">Add it to your pipeline to record a decision.</p>
      )}
    </section>
  )
}

function Lines({ title, value }: { title: string; value: unknown }) {
  const lines = readable(value)
  if (!lines.length) return null
  return (
    <section>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">{title}</h3>
      <ul className="mt-2 space-y-1 text-sm text-text">
        {lines.map((l, i) => (
          <li key={i} className="break-words">
            {l}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function TenderDrawer({
  ocid,
  initial,
  source,
  conflictKeywords,
  tracked,
  onTrack,
  onClose,
}: {
  ocid: string
  /** What the list already knows — shown immediately while the detail loads. */
  initial?: Tender
  source: Source
  conflictKeywords: string[]
  tracked?: TrackedTender
  onTrack: (fn: (t: TrackedTender | undefined) => TrackedTender | null) => void
  onClose: () => void
}) {
  const [tender, setTender] = useState<Tender | undefined>(initial)
  const [attribution, setAttribution] = useState(
    initial?.source === 'govposts' || (!initial && source === 'govposts')
      ? DEFAULT_ATTRIBUTION
      : 'National Treasury eTender Publication Portal (OCDS, public domain)',
  )
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(!initial || initial.source === 'govposts')

  useEffect(() => {
    // eTenders releases in the local copy are already complete; only fetch what we don't have.
    if (initial && initial.source !== 'govposts') return
    let cancelled = false
    const load =
      source === 'govposts' || initial?.source === 'govposts'
        ? getTender(ocid).then((r) => {
            if (!cancelled) setAttribution(r.attribution)
            return r.tender
          })
        : getEtendersRelease(ocid)
    load
      .then((t) => !cancelled && t && setTender(t))
      .catch((e: ApiError) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [ocid, initial, source])

  const snap = tender ?? (tracked ? { ...tracked.snapshot, ocid, documents: [], raw: {} } : undefined)
  const title = snap?.title ?? ocid

  const track = (stage: Stage) =>
    onTrack((t) => {
      const now = new Date().toISOString()
      return {
        ocid,
        snapshot: {
          title: snap?.title ?? ocid,
          buyer: snap?.buyer,
          closingAt: snap?.closingAt,
          province: snap?.province,
          category: snap?.category,
          status: snap?.status,
          sourceUrl: snap?.sourceUrl,
        },
        stage,
        notes: t?.notes ?? '',
        checks: t?.checks ?? {},
        conflict: t?.conflict ?? 'unchecked',
        addedAt: t?.addedAt ?? now,
        updatedAt: now,
      }
    })

  const checksDone = tracked ? BID_CHECKS.filter((c) => tracked.checks[c.id]).length : 0

  return (
    <Drawer title={title} eyebrow={snap?.buyer ?? 'Tender'} onClose={onClose}>
      <div className="flex flex-wrap items-center gap-2">
        <ClosingBadge iso={snap?.closingAt} status={snap?.status} />
        {snap?.category && (
          <span className="rounded border border-border px-2 py-0.5 text-[11px] text-text-secondary">
            {categoryLabel(snap.category)}
          </span>
        )}
        {snap?.province && <span className="text-[11px] text-text-secondary">{provinceLabel(snap.province)}</span>}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div>
          <dt className="text-xs text-text-secondary">Closes</dt>
          <dd className="text-text">{formatClosing(snap?.closingAt)}</dd>
        </div>
        {snap && 'publishedAt' in snap && snap.publishedAt && (
          <div>
            <dt className="text-xs text-text-secondary">Published</dt>
            <dd className="text-text">{formatClosing(snap.publishedAt)}</dd>
          </div>
        )}
        {tender?.value !== undefined && (
          <div>
            <dt className="text-xs text-text-secondary">Value</dt>
            <dd className="tabular-nums text-text">
              {tender.value.toLocaleString('en-ZA', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 0 })}
            </dd>
          </div>
        )}
        {tender?.reference && (
          <div className="col-span-2">
            <dt className="text-xs text-text-secondary">Bid number</dt>
            <dd className="break-all font-mono text-xs text-text">{tender.reference}</dd>
          </div>
        )}
        <div className="col-span-2">
          <dt className="text-xs text-text-secondary">OCDS id</dt>
          <dd className="break-all font-mono text-xs text-text">{ocid}</dd>
        </div>
      </dl>

      {tender && (
        <ConflictSection
          hits={conflictHits(tender, conflictKeywords)}
          tech={techHits(tender)}
          hasKeywords={conflictKeywords.length > 0}
          decision={tracked?.conflict}
          onDecide={tracked ? (d) => onTrack((t) => (t ? { ...t, conflict: d } : null)) : undefined}
        />
      )}

      {/* Tracking first: it's what you do with a tender. */}
      <section className="rounded-lg border border-border p-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">Your pipeline</h3>
          {tracked && (
            <button
              type="button"
              onClick={() => onTrack(() => null)}
              className={cn('rounded text-xs text-text-secondary hover:text-primary', focusRing)}
            >
              Remove
            </button>
          )}
        </div>
        {!tracked ? (
          <button
            type="button"
            onClick={() => track('watching')}
            className={cn(
              'mt-3 inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-on-primary hover:opacity-90',
              focusRing,
            )}
          >
            <Star aria-hidden="true" className="h-4 w-4" /> Add to pipeline
          </button>
        ) : (
          <div className="mt-3 space-y-4">
            <SelectField
              label="Stage"
              value={tracked.stage}
              onChange={(v) => track(v)}
              options={STAGES.map((s) => ({ value: s.value, label: s.hint ? `${s.label} — ${s.hint}` : s.label }))}
            />
            <label className="block">
              <span className="block text-xs font-medium text-text-secondary">Notes</span>
              <textarea
                rows={4}
                value={tracked.notes}
                onChange={(e) => onTrack((t) => (t ? { ...t, notes: e.target.value } : null))}
                placeholder="Requirements, questions for the buyer, who to partner with, pricing thoughts…"
                className={cn(inputClass, 'mt-1 resize-y leading-relaxed')}
              />
            </label>
            <fieldset>
              <legend className="text-xs font-medium text-text-secondary">
                Go / no-go — {checksDone} of {BID_CHECKS.length}
              </legend>
              <ul className="mt-2 space-y-1.5">
                {BID_CHECKS.map((c) => (
                  <li key={c.id}>
                    <label className="flex cursor-pointer items-start gap-2 text-sm text-text">
                      <input
                        type="checkbox"
                        checked={!!tracked.checks[c.id]}
                        onChange={(e) =>
                          onTrack((t) => (t ? { ...t, checks: { ...t.checks, [c.id]: e.target.checked } } : null))
                        }
                        className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                      />
                      {c.label}
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          </div>
        )}
      </section>

      {tender?.description && (
        <section>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">Description</h3>
          <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-text">{tender.description}</p>
        </section>
      )}

      <Lines title="Briefing" value={tender?.briefing} />
      <Lines title="Contact" value={tender?.contact} />

      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">Documents</h3>
        {loading && <p className="mt-2 text-sm text-text-secondary">Loading the full tender…</p>}
        {error && <p className="mt-2 text-sm text-text-secondary">{error}</p>}
        {!loading && tender && tender.documents.length === 0 && (
          <p className="mt-2 text-sm text-text-secondary">
            No document links in the data — search the reference on etenders.gov.za.
          </p>
        )}
        <ul className="mt-2 space-y-1.5">
          {tender?.documents.map((d) => (
            <li key={d.url}>
              <a
                href={d.url}
                target="_blank"
                rel="noreferrer"
                className={cn(
                  'inline-flex items-start gap-1.5 rounded text-sm text-primary hover:opacity-80',
                  focusRing,
                )}
              >
                <FileText aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="break-words">{d.title}</span>
              </a>
            </li>
          ))}
        </ul>
        {!snap?.sourceUrl && (
          <a
            href={`https://ocds-api.etenders.gov.za/api/OCDSReleases/release/${encodeURIComponent(ocid)}`}
            target="_blank"
            rel="noreferrer"
            className={cn(
              'mt-3 inline-flex items-center gap-1 rounded text-sm font-semibold text-primary hover:opacity-80',
              focusRing,
            )}
          >
            Official record (National Treasury) <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
          </a>
        )}
        {snap?.sourceUrl && (
          <a
            href={snap.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className={cn(
              'mt-3 inline-flex items-center gap-1 rounded text-sm font-semibold text-primary hover:opacity-80',
              focusRing,
            )}
          >
            Official listing <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
          </a>
        )}
        <p className="mt-2 text-[11px] text-text-secondary">
          The official tender documents are what counts — always bid from those.
        </p>
      </section>

      {tender && Object.keys(tender.raw).length > 0 && (
        <Disclosure title="All fields from the API">
          <pre className="max-h-80 overflow-auto rounded bg-text/[0.04] p-3 text-[11px] leading-snug text-text">
            {JSON.stringify(tender.raw, null, 2)}
          </pre>
        </Disclosure>
      )}

      <p className="text-[11px] text-text-secondary">
        {attribution.includes('GovPosts') ? (
          <a
            href="https://govposts.co.za"
            target="_blank"
            rel="noreferrer"
            className={cn('rounded hover:text-primary', focusRing)}
          >
            {attribution}
          </a>
        ) : (
          `Data: ${attribution}`
        )}
      </p>
    </Drawer>
  )
}
