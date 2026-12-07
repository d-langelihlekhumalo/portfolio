import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { NavLink, useParams, useSearchParams } from 'react-router-dom'
import { Cloud, ExternalLink, HardDrive, KeyRound, Search, Star } from 'lucide-react'
import { cn } from '@/utils/cn'
import { AdminNav } from '../AdminNav'
import { SelectField, focusRing, inputClass } from '../salary/ui'
import { ApiError, DEFAULT_ATTRIBUTION, listTenders, searchBuyers, type BuyerHit } from './api'
import {
  ACTIVE_STAGES,
  BID_CHECKS,
  CATEGORIES,
  PROVINCES,
  READINESS,
  STAGES,
  STATUSES,
  TECH_FILTERS,
  TECH_SEARCHES,
  categoryLabel,
  provinceLabel,
} from './data'
import { daysUntil } from './normalise'
import { ClosingBadge, TenderDrawer } from './TenderDrawer'
import { useTendersState } from './useTendersState'
import type { Filters, Tender, TrackedTender } from './types'

const FILTERS_KEY = 'tenders-filters-v1'

function loadFilters(): Filters {
  try {
    const raw = window.localStorage.getItem(FILTERS_KEY)
    return raw ? { ...TECH_FILTERS, ...(JSON.parse(raw) as Partial<Filters>) } : TECH_FILTERS
  } catch {
    return TECH_FILTERS
  }
}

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
          (free, approved by hand, shown once).
        </li>
        <li>
          In Cloudflare: Pages → this project → Settings → Variables and Secrets → add{' '}
          <code className="font-mono">GOVPOSTS_API_KEY</code> as a <em>Secret</em> for Production.
        </li>
        <li>Redeploy (or wait for the next deploy), then reload this page.</li>
      </ol>
      <p className="mt-3 text-xs text-text-secondary">
        The key stays on Cloudflare: this page calls your own Access-protected proxy, which adds the key server-side.
      </p>
    </div>
  )
}

function TenderRow({
  t,
  tracked,
  onOpen,
  onToggle,
}: {
  t: Tender
  tracked?: TrackedTender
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
          {[t.buyer, provinceLabel(t.province), categoryLabel(t.category)].filter(Boolean).join(' · ')}
        </span>
      </button>
      <ClosingBadge iso={t.closingAt} status={t.status} />
    </li>
  )
}

function BuyerPicker({ value, name, onPick }: { value: string; name: string; onPick: (b: BuyerHit | null) => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<BuyerHit[]>([])
  const timer = useRef<number | null>(null)
  useEffect(() => {
    if (timer.current) window.clearTimeout(timer.current)
    if (q.trim().length < 3) {
      setHits([])
      return
    }
    timer.current = window.setTimeout(() => {
      searchBuyers(q.trim())
        .then(setHits)
        .catch(() => setHits([]))
    }, 400)
  }, [q])

  if (value) {
    return (
      <div>
        <span className="block text-xs font-medium text-text-secondary">Buyer</span>
        <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
          <span className="truncate text-text">{name || value}</span>
          <button
            type="button"
            onClick={() => onPick(null)}
            className={cn('shrink-0 rounded text-xs text-primary', focusRing)}
          >
            Clear
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="relative">
      <label className="block">
        <span className="block text-xs font-medium text-text-secondary">Buyer</span>
        <input
          className={cn(inputClass, 'mt-1')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="e.g. SARS, Health"
          aria-autocomplete="list"
        />
      </label>
      {hits.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-border bg-background shadow-lg">
          {hits.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(b)
                  setQ('')
                  setHits([])
                }}
                className={cn(
                  'flex w-full justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-text/5',
                  focusRing,
                )}
              >
                <span className="text-text">{b.name}</span>
                {b.open !== undefined && <span className="shrink-0 text-xs text-text-secondary">{b.open} open</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function FindView({
  tracked,
  onTrack,
  onOpen,
  onResults,
}: {
  tracked: Record<string, TrackedTender>
  onTrack: Track
  onOpen: (ocid: string) => void
  onResults: (t: Tender[]) => void
}) {
  const [filters, setFilters] = useState<Filters>(loadFilters)
  const [draftQ, setDraftQ] = useState(filters.q)
  const [tenders, setTenders] = useState<Tender[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [attribution, setAttribution] = useState(DEFAULT_ATTRIBUTION)
  const [error, setError] = useState<ApiError | null>(null)
  const [loading, setLoading] = useState(false)
  const [sort, setSort] = useState<'newest' | 'closing'>('closing')
  const key = JSON.stringify({ ...filters, buyerName: undefined })

  useEffect(() => {
    try {
      window.localStorage.setItem(FILTERS_KEY, JSON.stringify(filters))
    } catch {
      /* not critical */
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    listTenders(filters)
      .then((r) => {
        if (cancelled) return
        setTenders(r.tenders)
        setCursor(r.nextCursor)
        setAttribution(r.attribution)
      })
      .catch((e: ApiError) => {
        if (cancelled) return
        setTenders([])
        setCursor(null)
        setError(e)
      })
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => onResults(tenders), [tenders, onResults])

  const loadMore = async () => {
    if (!cursor) return
    setLoading(true)
    try {
      const r = await listTenders(filters, cursor)
      setTenders((prev) => [...prev, ...r.tenders.filter((t) => !prev.some((p) => p.ocid === t.ocid))])
      setCursor(r.nextCursor)
    } catch (e) {
      setError(e as ApiError)
    } finally {
      setLoading(false)
    }
  }

  const sorted = useMemo(() => {
    if (sort === 'newest') return tenders
    return [...tenders].sort((a, b) => (daysUntil(a.closingAt) ?? 9999) - (daysUntil(b.closingAt) ?? 9999))
  }, [tenders, sort])

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    set({ q: draftQ })
  }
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
            addedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
    )

  // Without a key there's nothing to filter yet — show the setup steps on their own.
  if (error?.code === 'not_configured') return <SetupCard />

  return (
    <div className="grid gap-8 lg:grid-cols-[18rem_1fr]">
      <aside className="space-y-5">
        <div>
          <p className="mb-2 text-xs font-medium text-text-secondary">Tech searches</p>
          <div className="flex flex-wrap gap-1.5">
            {TECH_SEARCHES.map((s) => {
              const active =
                filters.q === (s.filters.q ?? filters.q) &&
                filters.category === (s.filters.category ?? filters.category)
              return (
                <button
                  key={s.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setDraftQ(s.filters.q ?? '')
                    set({ ...s.filters, status: 'open' })
                  }}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs',
                    active
                      ? 'border-primary text-primary'
                      : 'border-border text-text hover:border-primary hover:text-primary',
                    focusRing,
                  )}
                >
                  {s.label}
                </button>
              )
            })}
          </div>
        </div>
        <form onSubmit={submit} className="space-y-4" role="search">
          <label className="block">
            <span className="block text-xs font-medium text-text-secondary">Keywords</span>
            <span className="relative mt-1 block">
              <input
                type="search"
                className={cn(inputClass, 'pr-9')}
                value={draftQ}
                onChange={(e) => setDraftQ(e.target.value)}
                placeholder="All words must match"
              />
              <button
                type="submit"
                aria-label="Search"
                className={cn(
                  'absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-text-secondary hover:text-primary',
                  focusRing,
                )}
              >
                <Search aria-hidden="true" className="h-4 w-4" />
              </button>
            </span>
          </label>
        </form>
        <SelectField
          label="Category"
          value={filters.category}
          onChange={(v) => set({ category: v })}
          options={[{ value: '', label: 'Any category' }, ...CATEGORIES]}
        />
        <SelectField
          label="Province"
          value={filters.province}
          onChange={(v) => set({ province: v })}
          options={[{ value: '', label: 'Anywhere' }, ...PROVINCES]}
        />
        <SelectField label="Status" value={filters.status} onChange={(v) => set({ status: v })} options={STATUSES} />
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
        <BuyerPicker
          value={filters.buyer}
          name={filters.buyerName}
          onPick={(b) => set({ buyer: b?.id ?? '', buyerName: b?.name ?? '' })}
        />
        <button
          type="button"
          onClick={() => {
            setDraftQ('')
            setFilters(TECH_FILTERS)
          }}
          className={cn('rounded text-xs text-text-secondary hover:text-primary', focusRing)}
        >
          Reset to tech defaults
        </button>
      </aside>

      <section aria-label="Results" className="min-w-0">
        {
          <>
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-3">
              <p className="text-sm text-text-secondary" aria-live="polite">
                {loading && !tenders.length
                  ? 'Searching…'
                  : error
                    ? error.message + (error.retryAfter ? ` Try again in ${error.retryAfter}s.` : '')
                    : `${tenders.length}${cursor ? '+' : ''} tender${tenders.length === 1 ? '' : 's'}`}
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
            {!loading && !error && tenders.length === 0 && (
              <p className="py-8 text-sm text-text-secondary">
                No tenders match. Try fewer keywords or another category.
              </p>
            )}
            <ul className="divide-y divide-border">
              {sorted.map((t) => (
                <TenderRow
                  key={t.ocid}
                  t={t}
                  tracked={tracked[t.ocid]}
                  onOpen={() => onOpen(t.ocid)}
                  onToggle={() => toggle(t)}
                />
              ))}
            </ul>
            {cursor && (
              <button
                type="button"
                onClick={loadMore}
                disabled={loading}
                className={cn(
                  'mt-4 rounded-lg border border-border px-4 py-2 text-sm text-text hover:border-primary disabled:opacity-50',
                  focusRing,
                )}
              >
                {loading ? 'Loading…' : 'Load more'}
              </button>
            )}
            <p className="mt-6 text-[11px] text-text-secondary">
              <a
                href="https://govposts.co.za"
                target="_blank"
                rel="noreferrer"
                className={cn('rounded hover:text-primary', focusRing)}
              >
                {attribution}
              </a>
              . Covers National Treasury eTenders; most municipalities and state-owned entities publish elsewhere.
              Updated every 6 hours.
            </p>
          </>
        }
      </section>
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

function ReadinessView({
  readiness,
  update,
}: {
  readiness: Record<string, { done: boolean; note: string }>
  update: (id: string, patch: Partial<{ done: boolean; note: string }>) => void
}) {
  const done = READINESS.filter((r) => readiness[r.id]?.done).length
  const groups = [...new Set(READINESS.map((r) => r.group))]
  return (
    <div className="max-w-3xl space-y-8">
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
  const { state, mode, updateTracked, updateReadiness } = useTendersState()
  const [results, setResults] = useState<Tender[]>([])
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
                Government tech tenders from National Treasury eTenders, your bid pipeline, and what to have in place
                before you bid.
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
          <FindView tracked={state.items} onTrack={updateTracked} onOpen={openTender} onResults={setResults} />
        )}
        {view === 'pipeline' && <PipelineView items={items} onOpen={openTender} />}
        {view === 'readiness' && <ReadinessView readiness={state.readiness} update={updateReadiness} />}
      </main>

      {open && (
        <TenderDrawer
          key={open}
          ocid={open}
          initial={results.find((t) => t.ocid === open)}
          tracked={state.items[open]}
          onTrack={(fn) => updateTracked(open, fn)}
          onClose={close}
        />
      )}
    </div>
  )
}

export default TendersPage
