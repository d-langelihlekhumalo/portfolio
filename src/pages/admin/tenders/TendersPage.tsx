import { useCallback, useEffect, useMemo, useState } from 'react'
import { NavLink, useParams, useSearchParams } from 'react-router-dom'
import { Cloud, ExternalLink, HardDrive, KeyRound, RefreshCw, Search, ShieldAlert, Star } from 'lucide-react'
import { cn } from '@/utils/cn'
import { AdminNav } from '../AdminNav'
import { SelectField, Toggle, focusRing, inputClass } from '../salary/ui'
import { DEFAULT_ATTRIBUTION } from './api'
import { ACTIVE_STAGES, BID_CHECKS, PROVINCES, READINESS, STAGES, categoryLabel, provinceLabel } from './data'
import { daysUntil } from './normalise'
import { conflictHits, matchesQuery, techHits } from './ocds'
import { useDataset } from './useDataset'
import { ClosingBadge, TenderDrawer } from './TenderDrawer'
import { useTendersState } from './useTendersState'
import type { ConflictSettings, Tender, TrackedTender } from './types'

type Track = (ocid: string, fn: (t: TrackedTender | undefined) => TrackedTender | null) => void

function snapshotOf(t: Tender): TrackedTender['snapshot'] {
  return {
    title: t.title,
    buyer: t.buyer,
    closingAt: t.closingAt,
    province: t.province,
    category: t.category,
    status: t.status,
    sourceUrl: t.sourceUrl,
  }
}

function SetupCard() {
  return (
    <div className="rounded-xl border border-dashed border-border p-6 text-sm">
      <p className="flex items-center gap-2 font-semibold text-text">
        <KeyRound aria-hidden="true" className="h-4 w-4 text-primary" /> Connect your GovPosts key
      </p>
      <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-text-secondary">
        <li>
          Request a Tenders API key at{' '}
          <a
            href="https://govposts.co.za/developers"
            target="_blank"
            rel="noreferrer"
            className={cn('rounded text-primary', focusRing)}
          >
            govposts.co.za/developers
          </a>{' '}
          (free, approved by hand).
        </li>
        <li>
          In Cloudflare: Pages → this project → Settings → Variables and Secrets → add{' '}
          <code className="font-mono">GOVPOSTS_API_KEY</code> as a <em>Secret</em>, then redeploy.
        </li>
      </ol>
      <p className="mt-3 text-xs text-text-secondary">
        Until then, use the National Treasury feed — same underlying data, no key.
      </p>
    </div>
  )
}

interface LocalFilters {
  q: string
  techOnly: boolean
  openOnly: boolean
  category: string
  province: string
  closingWithin: string
  buyer: string
  conflicts: 'show' | 'hide' | 'only'
}

const DEFAULT_LOCAL: LocalFilters = {
  q: '',
  techOnly: true,
  openOnly: true,
  category: '',
  province: '',
  closingWithin: 'any',
  buyer: '',
  conflicts: 'show',
}
const LOCAL_FILTERS_KEY = 'tenders-local-filters-v1'

function loadLocalFilters(): LocalFilters {
  try {
    const raw = window.localStorage.getItem(LOCAL_FILTERS_KEY)
    return raw ? { ...DEFAULT_LOCAL, ...(JSON.parse(raw) as Partial<LocalFilters>) } : DEFAULT_LOCAL
  } catch {
    return DEFAULT_LOCAL
  }
}

const QUICK: { label: string; q: string }[] = [
  { label: 'Website', q: 'website' },
  { label: 'Software', q: 'software' },
  { label: 'System', q: 'system' },
  { label: 'App', q: 'app' },
  { label: 'Cloud / hosting', q: 'cloud' },
  { label: 'Microsoft', q: 'microsoft' },
  { label: 'Data', q: 'data' },
  { label: 'ICT', q: 'ict' },
  { label: 'Support', q: 'support' },
  { label: 'Training', q: 'training' },
]

function relative(iso: string | null) {
  if (!iso) return 'never'
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000)
  if (mins < 2) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const h = Math.round(mins / 60)
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`
}

function ConflictBadge({ hits }: { hits: string[] }) {
  if (!hits.length) return null
  return (
    <span
      title={`Mentions: ${hits.join(', ')}`}
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-primary/60 px-2 py-0.5 text-[11px] text-primary"
    >
      <ShieldAlert aria-hidden="true" className="h-3 w-3" /> Check contract
    </span>
  )
}

function TenderRow({
  t,
  tracked,
  conflicts,
  onOpen,
  onToggle,
}: {
  t: Tender
  tracked?: TrackedTender
  conflicts: string[]
  onOpen: () => void
  onToggle: () => void
}) {
  return (
    <li className="flex items-start gap-3 py-3">
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={!!tracked}
        aria-label={tracked ? `Remove “${t.title}” from pipeline` : `Add “${t.title}” to pipeline`}
        title={tracked ? 'In your pipeline' : 'Add to pipeline'}
        className={cn(
          'mt-0.5 rounded p-1 hover:text-primary',
          tracked ? 'text-primary' : 'text-text-secondary',
          focusRing,
        )}
      >
        <Star aria-hidden="true" className={cn('h-4 w-4', tracked && 'fill-current')} />
      </button>
      <button type="button" onClick={onOpen} className={cn('group min-w-0 flex-1 rounded text-left', focusRing)}>
        <span className="block text-sm font-semibold leading-snug text-text group-hover:text-primary">{t.title}</span>
        <span className="mt-0.5 block text-xs text-text-secondary">
          {[t.buyer, provinceLabel(t.province), t.reference].filter(Boolean).join(' · ')}
        </span>
      </button>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <ClosingBadge iso={t.closingAt} status={t.status} />
        <ConflictBadge hits={conflicts} />
      </span>
    </li>
  )
}

const PAGE = 60

function FindView({
  tracked,
  conflictKeywords,
  onTrack,
  onOpen,
  data,
}: {
  tracked: Record<string, TrackedTender>
  conflictKeywords: string[]
  onTrack: Track
  onOpen: (ocid: string) => void
  data: ReturnType<typeof useDataset>
}) {
  const [filters, setFilters] = useState<LocalFilters>(loadLocalFilters)
  const [shown, setShown] = useState(PAGE)
  const [sort, setSort] = useState<'closing' | 'newest'>('closing')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const { dataset, loaded, progress, syncing, error, sync, stop, source, setSource, windowDays, setWindowDays } = data

  useEffect(() => {
    try {
      window.localStorage.setItem(LOCAL_FILTERS_KEY, JSON.stringify(filters))
    } catch {
      /* not critical */
    }
    setShown(PAGE)
  }, [filters])

  const set = (patch: Partial<LocalFilters>) => setFilters((f) => ({ ...f, ...patch }))

  // Pre-compute per-tender flags once per dataset/keywords change.
  const enriched = useMemo(
    () => dataset.tenders.map((t) => ({ t, tech: techHits(t), conflicts: conflictHits(t, conflictKeywords) })),
    [dataset.tenders, conflictKeywords],
  )
  const categories = useMemo(
    () => [...new Set(dataset.tenders.map((t) => t.category).filter((c): c is string => !!c))].sort(),
    [dataset.tenders],
  )

  const results = useMemo(() => {
    const now = Date.now()
    const limit = filters.closingWithin === 'any' ? null : now + Number(filters.closingWithin) * 86_400_000
    const buyer = filters.buyer.trim().toLowerCase()
    const list = enriched.filter(({ t, tech, conflicts }) => {
      if (filters.openOnly && (t.status !== 'open' || (t.closingAt && Date.parse(t.closingAt) < now))) return false
      if (filters.techOnly && tech.length === 0) return false
      if (filters.category && t.category !== filters.category) return false
      if (filters.province && t.province !== filters.province) return false
      if (limit && (!t.closingAt || Date.parse(t.closingAt) > limit)) return false
      if (buyer && !(t.buyer ?? '').toLowerCase().includes(buyer)) return false
      if (filters.conflicts === 'hide' && conflicts.length) return false
      if (filters.conflicts === 'only' && !conflicts.length) return false
      return matchesQuery(t, filters.q)
    })
    const closing = (x: Tender) => (x.closingAt ? Date.parse(x.closingAt) : Number.MAX_SAFE_INTEGER)
    const published = (x: Tender) => (x.publishedAt ? Date.parse(x.publishedAt) : 0)
    return list.sort((a, b) => (sort === 'closing' ? closing(a.t) - closing(b.t) : published(b.t) - published(a.t)))
  }, [enriched, filters, sort])

  const conflictCount = results.filter((r) => r.conflicts.length).length

  const toggle = (t: Tender) =>
    onTrack(t.ocid, (cur) =>
      cur
        ? null
        : {
            ocid: t.ocid,
            snapshot: snapshotOf(t),
            stage: 'watching',
            notes: '',
            checks: {},
            conflict: 'unchecked',
            addedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
    )

  const empty = loaded && dataset.tenders.length === 0

  return (
    <div className="space-y-6">
      {/* Data status / sync */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border px-4 py-3">
        <div className="min-w-0 text-sm">
          <p className="font-medium text-text">
            {dataset.tenders.length.toLocaleString('en-ZA')} tenders in your copy
            <span className="font-normal text-text-secondary"> · synced {relative(dataset.lastSyncAt)}</span>
          </p>
          <p className="text-xs text-text-secondary">
            {source === 'etenders'
              ? `National Treasury eTenders feed, releases from the last ${windowDays} days`
              : 'GovPosts (National Treasury eTenders data)'}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-48">
            <SelectField
              label="Source"
              value={source}
              onChange={(v) => setSource(v)}
              options={[
                { value: 'etenders', label: 'National Treasury' },
                { value: 'govposts', label: 'GovPosts (key)' },
              ]}
            />
          </div>
          {source === 'etenders' && (
            <div className="w-32">
              <SelectField
                label="Window"
                value={windowDays}
                onChange={(v) => setWindowDays(Number(v))}
                options={[
                  { value: 14, label: '14 days' },
                  { value: 30, label: '30 days' },
                  { value: 60, label: '60 days' },
                ]}
              />
            </div>
          )}
          {syncing ? (
            <button
              type="button"
              onClick={stop}
              className={cn(
                'rounded-lg border border-border px-3 py-2 text-sm text-text hover:border-primary',
                focusRing,
              )}
            >
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void sync()}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-on-primary hover:opacity-90',
                focusRing,
              )}
            >
              <RefreshCw aria-hidden="true" className="h-4 w-4" />{' '}
              {dataset.tenders.length ? 'Sync now' : 'Start first sync'}
            </button>
          )}
        </div>
        {progress && (
          <div className="w-full" aria-live="polite">
            {progress.daysTotal > 0 && (
              <div className="h-1.5 overflow-hidden rounded-full bg-text/10">
                <div
                  className="h-full rounded-full bg-primary transition-[width]"
                  style={{ width: `${Math.max(3, (progress.daysDone / progress.daysTotal) * 100)}%` }}
                />
              </div>
            )}
            <p className="mt-1.5 text-xs text-text-secondary">
              {syncing ? 'Syncing' : 'Done'}
              {progress.daysTotal > 0 ? ` — ${progress.daysDone} of ${progress.daysTotal} days` : ''} ·{' '}
              {progress.releases.toLocaleString('en-ZA')} releases
              {progress.skipped
                ? ` · ${progress.skipped} broken release${progress.skipped === 1 ? '' : 's'} skipped`
                : ''}
              {progress.failedDays.length
                ? ` · ${progress.failedDays.length} day(s) timed out, will retry next sync`
                : ''}
              {syncing && source === 'etenders'
                ? '. The government feed is slow — you can keep browsing while it runs.'
                : ''}
            </p>
          </div>
        )}
        {error && <p className="w-full text-xs text-primary">{error.message}</p>}
      </div>

      {error?.code === 'not_configured' && <SetupCard />}

      {empty && !syncing ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-sm text-text-secondary">
          <p className="font-semibold text-text">No tenders yet</p>
          <p className="mt-2">
            Start the first sync to pull the last {windowDays} days of tenders from National Treasury into this browser.
            The government feed is slow, so the first sync can take several minutes; after that, search is instant and
            refreshes only fetch what&apos;s new.
          </p>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[17rem_1fr]">
          <aside className="space-y-5">
            <label className="block">
              <span className="block text-xs font-medium text-text-secondary">Search</span>
              <span className="relative mt-1 block">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
                />
                <input
                  type="search"
                  className={cn(inputClass, 'pl-9')}
                  value={filters.q}
                  onChange={(e) => set({ q: e.target.value })}
                  placeholder="Words in title, description, buyer"
                />
              </span>
            </label>
            <button
              type="button"
              onClick={() => setFiltersOpen((o) => !o)}
              aria-expanded={filtersOpen}
              aria-controls="tender-filters"
              className={cn('rounded text-sm font-medium text-primary lg:hidden', focusRing)}
            >
              {filtersOpen ? 'Hide filters' : 'Filters'}
            </button>
            <div id="tender-filters" className={cn('space-y-5', filtersOpen ? 'block' : 'hidden lg:block')}>
              <div className="flex flex-wrap gap-1.5">
                {QUICK.map((qk) => (
                  <button
                    key={qk.label}
                    type="button"
                    aria-pressed={filters.q === qk.q}
                    onClick={() => set({ q: filters.q === qk.q ? '' : qk.q })}
                    className={cn(
                      'rounded-full border px-2.5 py-0.5 text-xs',
                      filters.q === qk.q
                        ? 'border-primary text-primary'
                        : 'border-border text-text hover:border-primary hover:text-primary',
                      focusRing,
                    )}
                  >
                    {qk.label}
                  </button>
                ))}
              </div>
              <div className="space-y-2">
                <Toggle
                  label="Tech work only"
                  checked={filters.techOnly}
                  onChange={(b) => set({ techOnly: b })}
                  hint="Detected from the wording"
                />
                <Toggle label="Open only" checked={filters.openOnly} onChange={(b) => set({ openOnly: b })} />
              </div>
              <SelectField
                label="Contract check"
                value={filters.conflicts}
                onChange={(v) => set({ conflicts: v })}
                options={[
                  { value: 'show', label: 'Show all' },
                  { value: 'hide', label: 'Hide possible conflicts' },
                  { value: 'only', label: 'Only possible conflicts' },
                ]}
              />
              {conflictKeywords.length === 0 && (
                <p className="-mt-3 text-[11px] text-text-secondary">
                  Add words from your contract on the{' '}
                  <NavLink to="/admin/tenders/readiness" className={cn('rounded text-primary', focusRing)}>
                    Readiness
                  </NavLink>{' '}
                  tab to flag overlaps.
                </p>
              )}
              {categories.length > 0 && (
                <SelectField
                  label="Category"
                  value={filters.category}
                  onChange={(v) => set({ category: v })}
                  options={[
                    { value: '', label: 'Any category' },
                    ...categories.map((c) => ({ value: c, label: categoryLabel(c) ?? c })),
                  ]}
                />
              )}
              <SelectField
                label="Province"
                value={filters.province}
                onChange={(v) => set({ province: v })}
                options={[{ value: '', label: 'Anywhere' }, ...PROVINCES]}
              />
              <SelectField
                label="Closing"
                value={filters.closingWithin}
                onChange={(v) => set({ closingWithin: v })}
                options={[
                  { value: 'any', label: 'Any time' },
                  { value: '7', label: 'Within 7 days' },
                  { value: '14', label: 'Within 14 days' },
                  { value: '30', label: 'Within 30 days' },
                ]}
              />
              <label className="block">
                <span className="block text-xs font-medium text-text-secondary">Buyer contains</span>
                <input
                  className={cn(inputClass, 'mt-1')}
                  value={filters.buyer}
                  onChange={(e) => set({ buyer: e.target.value })}
                  placeholder="e.g. Health, SARS"
                />
              </label>
              <button
                type="button"
                onClick={() => setFilters(DEFAULT_LOCAL)}
                className={cn('rounded text-xs text-text-secondary hover:text-primary', focusRing)}
              >
                Reset filters
              </button>
            </div>
          </aside>

          <section aria-label="Results" className="min-w-0">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-3">
              <p className="text-sm text-text-secondary" aria-live="polite">
                {results.length.toLocaleString('en-ZA')} tender{results.length === 1 ? '' : 's'}
                {conflictKeywords.length > 0 && conflictCount > 0
                  ? ` · ${conflictCount} to check against your contract`
                  : ''}
              </p>
              <div className="w-44">
                <SelectField
                  label="Sort"
                  value={sort}
                  onChange={setSort}
                  options={[
                    { value: 'closing', label: 'Closing soonest' },
                    { value: 'newest', label: 'Newest first' },
                  ]}
                />
              </div>
            </div>
            {loaded && results.length === 0 && (
              <p className="py-8 text-sm text-text-secondary">
                Nothing matches.
                {filters.techOnly
                  ? ' Try switching off “Tech work only” — the detection reads the wording and can miss things.'
                  : ''}
              </p>
            )}
            <ul className="divide-y divide-border">
              {results.slice(0, shown).map(({ t, conflicts }) => (
                <TenderRow
                  key={t.ocid}
                  t={t}
                  tracked={tracked[t.ocid]}
                  conflicts={conflicts}
                  onOpen={() => onOpen(t.ocid)}
                  onToggle={() => toggle(t)}
                />
              ))}
            </ul>
            {results.length > shown && (
              <button
                type="button"
                onClick={() => setShown((n) => n + PAGE)}
                className={cn(
                  'mt-4 rounded-lg border border-border px-4 py-2 text-sm text-text hover:border-primary',
                  focusRing,
                )}
              >
                Show more ({(results.length - shown).toLocaleString('en-ZA')} left)
              </button>
            )}
            <p className="mt-6 text-[11px] text-text-secondary">
              {source === 'govposts'
                ? `${DEFAULT_ATTRIBUTION}. `
                : 'Data: National Treasury eTender Publication Portal (OCDS, public domain). '}
              Covers national and provincial government; most municipalities and state-owned entities publish elsewhere.
              Always bid from the official documents.
            </p>
          </section>
        </div>
      )}
    </div>
  )
}

function PipelineView({ items, onOpen }: { items: TrackedTender[]; onOpen: (ocid: string) => void }) {
  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border p-8 text-sm text-text-secondary">
        <p className="font-semibold text-text">Nothing in your pipeline yet</p>
        <p className="mt-2">
          Star a tender on the Find tab to start watching it, then move it through the stages as you decide.
        </p>
      </div>
    )
  }
  const byStage = (s: string) =>
    items
      .filter((i) => i.stage === s)
      .sort((a, b) => (daysUntil(a.snapshot.closingAt) ?? 9999) - (daysUntil(b.snapshot.closingAt) ?? 9999))
  const closedOut = items.filter((i) => !ACTIVE_STAGES.includes(i.stage))
  const Card = ({ t }: { t: TrackedTender }) => {
    const checks = BID_CHECKS.filter((c) => t.checks[c.id]).length
    return (
      <li>
        <button
          type="button"
          onClick={() => onOpen(t.ocid)}
          className={cn(
            'group block w-full rounded-lg border border-border p-3 text-left hover:border-primary/60',
            focusRing,
          )}
        >
          <span className="line-clamp-3 text-sm font-semibold leading-snug text-text group-hover:text-primary">
            {t.snapshot.title}
          </span>
          <span className="mt-1 block truncate text-xs text-text-secondary">{t.snapshot.buyer}</span>
          <span className="mt-2 flex items-center justify-between gap-2">
            <ClosingBadge iso={t.snapshot.closingAt} />
            <span className="text-[11px] tabular-nums text-text-secondary">
              {t.conflict === 'possible'
                ? 'Conflict · '
                : t.conflict === 'ask'
                  ? 'Ask employer · '
                  : t.conflict === 'clear'
                    ? 'Contract clear · '
                    : ''}
              Go/no-go {checks}/{BID_CHECKS.length}
            </span>
          </span>
        </button>
      </li>
    )
  }
  return (
    <div className="space-y-8">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {ACTIVE_STAGES.map((s) => {
          const stage = STAGES.find((x) => x.value === s)!
          const list = byStage(s)
          return (
            <section key={s} aria-labelledby={`stage-${s}`} className="min-w-0">
              <h2
                id={`stage-${s}`}
                className="flex items-baseline justify-between border-b border-border pb-2 text-sm font-semibold text-text"
              >
                {stage.label}{' '}
                <span className="text-xs font-normal tabular-nums text-text-secondary">{list.length}</span>
              </h2>
              <p className="mt-1 text-[11px] text-text-secondary">{stage.hint}</p>
              <ul className="mt-3 space-y-2">
                {list.map((t) => (
                  <Card key={t.ocid} t={t} />
                ))}
              </ul>
            </section>
          )
        })}
      </div>
      {closedOut.length > 0 && (
        <section aria-labelledby="closed-out">
          <h2 id="closed-out" className="border-b border-border pb-2 text-sm font-semibold text-text">
            Closed out
          </h2>
          <ul className="mt-3 divide-y divide-border">
            {closedOut.map((t) => (
              <li key={t.ocid} className="flex items-center justify-between gap-3 py-2 text-sm">
                <button
                  type="button"
                  onClick={() => onOpen(t.ocid)}
                  className={cn('min-w-0 truncate rounded text-left text-text hover:text-primary', focusRing)}
                >
                  {t.snapshot.title}
                </button>
                <span className="shrink-0 text-xs text-text-secondary">
                  {STAGES.find((s) => s.value === t.stage)?.label}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function ContractCard({
  conflict,
  update,
}: {
  conflict: ConflictSettings
  update: (p: Partial<ConflictSettings>) => void
}) {
  const [draft, setDraft] = useState(conflict.keywords.join(', '))
  useEffect(() => setDraft(conflict.keywords.join(', ')), [conflict.keywords])
  const commit = () =>
    update({
      keywords: [
        ...new Set(
          draft
            .split(/[,\n]/)
            .map((k) => k.trim())
            .filter((k) => k.length > 1),
        ),
      ],
    })
  return (
    <section aria-labelledby="contract-card" className="rounded-xl border border-border p-5">
      <h2 id="contract-card" className="flex items-center gap-2 text-sm font-semibold text-text">
        <ShieldAlert aria-hidden="true" className="h-4 w-4 text-primary" /> Your employment contract
      </h2>
      <p className="mt-1 text-sm text-text-secondary">
        Read the outside-work, conflict-of-interest and restraint clauses, then note them here. Tenders that mention any
        of your words get a “Check contract” flag on the Find tab. Saved privately with your pipeline — never in the
        site’s code.
      </p>
      <label className="mt-4 block">
        <span className="block text-xs font-medium text-text-secondary">
          Words that suggest overlap with your employer’s work
        </span>
        <textarea
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          placeholder="Comma-separated: their products, platforms, service lines, key clients…"
          className={cn(inputClass, 'mt-1 resize-y')}
        />
      </label>
      {conflict.keywords.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Contract keywords">
          {conflict.keywords.map((k) => (
            <span key={k} className="rounded-full border border-border px-2 py-0.5 text-[11px] text-text-secondary">
              {k}
            </span>
          ))}
        </div>
      )}
      <label className="mt-4 block">
        <span className="block text-xs font-medium text-text-secondary">What the contract says, in your words</span>
        <textarea
          rows={4}
          value={conflict.notes}
          onChange={(e) => update({ notes: e.target.value })}
          placeholder="e.g. Outside work needs written approval from… Can't compete with the company's services… Restraint for 12 months after leaving…"
          className={cn(inputClass, 'mt-1 resize-y leading-relaxed')}
        />
      </label>
      <p className="mt-3 text-[11px] text-text-secondary">
        This is a reading aid, not legal advice — if a clause is unclear, ask HR or a labour lawyer before bidding.
      </p>
    </section>
  )
}

function ReadinessView({
  readiness,
  update,
  conflict,
  updateConflict,
}: {
  readiness: Record<string, { done: boolean; note: string }>
  update: (id: string, patch: Partial<{ done: boolean; note: string }>) => void
  conflict: ConflictSettings
  updateConflict: (p: Partial<ConflictSettings>) => void
}) {
  const done = READINESS.filter((r) => readiness[r.id]?.done).length
  const groups = [...new Set(READINESS.map((r) => r.group))]
  return (
    <div className="max-w-3xl space-y-8">
      <ContractCard conflict={conflict} update={updateConflict} />
      <div>
        <p className="text-sm text-text-secondary">
          What a small supplier needs in place before bidding on government work. {done} of {READINESS.length} done.
        </p>
        <div
          role="meter"
          aria-label="Readiness"
          aria-valuemin={0}
          aria-valuemax={READINESS.length}
          aria-valuenow={done}
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-text/10"
        >
          <div
            className="h-full rounded-full bg-primary"
            style={{ width: `${Math.max(2, (done / READINESS.length) * 100)}%` }}
          />
        </div>
      </div>
      {groups.map((g) => (
        <section key={g} aria-labelledby={`group-${g}`}>
          <h2
            id={`group-${g}`}
            className="border-b border-border pb-2 text-xs font-semibold uppercase tracking-wider text-text-secondary"
          >
            {g}
          </h2>
          <ul className="divide-y divide-border">
            {READINESS.filter((r) => r.group === g).map((r) => {
              const entry = readiness[r.id] ?? { done: false, note: '' }
              return (
                <li key={r.id} className="py-4">
                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={entry.done}
                      onChange={(e) => update(r.id, { done: e.target.checked })}
                      className="mt-1 h-4 w-4 shrink-0 accent-primary"
                    />
                    <span>
                      <span
                        className={cn(
                          'block text-sm font-semibold',
                          entry.done ? 'text-text-secondary line-through' : 'text-text',
                        )}
                      >
                        {r.label}
                      </span>
                      <span className="mt-1 block text-sm text-text-secondary">{r.detail}</span>
                    </span>
                  </label>
                  <div className="ml-7 mt-2 flex flex-wrap items-center gap-3">
                    <input
                      aria-label={`Notes for ${r.label}`}
                      value={entry.note}
                      onChange={(e) => update(r.id, { note: e.target.value })}
                      placeholder="Notes, reference numbers (no ID numbers), dates…"
                      className={cn(inputClass, 'max-w-md flex-1 py-1.5 text-xs')}
                    />
                    {r.link && (
                      <a
                        href={r.link.url}
                        target="_blank"
                        rel="noreferrer"
                        className={cn('inline-flex items-center gap-1 rounded text-xs text-primary', focusRing)}
                      >
                        {r.link.label} <ExternalLink aria-hidden="true" className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      <p className="text-xs text-text-secondary">
        General guidance, not legal or tax advice. Each tender’s own documents set its requirements.
      </p>
    </div>
  )
}

const VIEWS = [
  { id: '', label: 'Find' },
  { id: 'pipeline', label: 'Pipeline' },
  { id: 'readiness', label: 'Readiness' },
]

function TendersPage() {
  const { view = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const { state, mode, updateTracked, updateReadiness, updateConflict } = useTendersState()
  const data = useDataset()
  const open = params.get('tender')

  useEffect(() => {
    document.title = 'Tenders · Admin'
  }, [])

  const openTender = useCallback(
    (ocid: string) =>
      setParams((prev) => {
        const next = new URLSearchParams(prev)
        next.set('tender', ocid)
        return next
      }),
    [setParams],
  )
  const close = useCallback(
    () =>
      setParams((prev) => {
        const next = new URLSearchParams(prev)
        next.delete('tender')
        return next
      }),
    [setParams],
  )

  const items = Object.values(state.items)
  const active = items.filter((i) => ACTIVE_STAGES.includes(i.stage)).length

  return (
    <div className="min-h-screen bg-background text-text">
      <header className="border-b border-border bg-surface/40">
        <div className="mx-auto max-w-6xl px-4 pt-6 md:px-10">
          <AdminNav />
        </div>
        <div className="mx-auto max-w-6xl px-4 pb-6 pt-8 md:px-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-primary">Side business</p>
              <h1 className="text-3xl font-bold text-text md:text-4xl">Tenders</h1>
              <p className="mt-2 max-w-2xl text-sm text-text-secondary">
                Government tech tenders from National Treasury, checked against your contract, your bid pipeline, and
                what to have in place before you bid.
              </p>
            </div>
            {mode !== 'loading' && (
              <span className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
                {mode === 'cloud' ? (
                  <Cloud aria-hidden="true" className="h-3.5 w-3.5" />
                ) : (
                  <HardDrive aria-hidden="true" className="h-3.5 w-3.5" />
                )}
                {mode === 'cloud' ? 'Pipeline synced' : 'Pipeline saved in this browser'}
              </span>
            )}
          </div>
          <nav aria-label="Tenders views" className="mt-6 flex gap-6 border-b border-border">
            {VIEWS.map((v) => (
              <NavLink
                key={v.id}
                to={v.id ? `/admin/tenders/${v.id}` : '/admin/tenders'}
                end
                className={({ isActive }) =>
                  cn(
                    '-mb-px border-b-2 pb-2 text-sm',
                    isActive
                      ? 'border-primary font-semibold text-text'
                      : 'border-transparent text-text-secondary hover:text-text',
                    focusRing,
                  )
                }
              >
                {v.label}
                {v.id === 'pipeline' && active > 0 && (
                  <span className="ml-1.5 text-xs tabular-nums text-text-secondary">{active}</span>
                )}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 md:px-10">
        {view === '' && (
          <FindView
            tracked={state.items}
            conflictKeywords={state.conflict.keywords}
            onTrack={updateTracked}
            onOpen={openTender}
            data={data}
          />
        )}
        {view === 'pipeline' && <PipelineView items={items} onOpen={openTender} />}
        {view === 'readiness' && (
          <ReadinessView
            readiness={state.readiness}
            update={updateReadiness}
            conflict={state.conflict}
            updateConflict={updateConflict}
          />
        )}
      </main>

      {open && (
        <TenderDrawer
          key={open}
          ocid={open}
          initial={data.dataset.tenders.find((t) => t.ocid === open)}
          source={data.source}
          conflictKeywords={state.conflict.keywords}
          tracked={state.items[open]}
          onTrack={(fn) => updateTracked(open, fn)}
          onClose={close}
        />
      )}
    </div>
  )
}

export default TendersPage
