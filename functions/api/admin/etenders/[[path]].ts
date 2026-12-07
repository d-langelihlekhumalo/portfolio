// Proxy for National Treasury's public eTenders OCDS API (no key needed;
// data published under the PDDL). Lives under /api/admin/*, so
// ../_middleware.ts has already verified Cloudflare Access.
//
// Why a proxy at all: the browser can't call the API directly (no CORS
// guarantee), and this keeps the calls narrow — two read-only endpoints with
// validated parameters, so it can't be used as an open relay.
//
//   GET /api/admin/etenders/releases?dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD&PageNumber=1&PageSize=50
//   GET /api/admin/etenders/release/{ocid}
//
// The upstream is slow (often tens of seconds per call) and returns HTTP 500
// for any page that contains a broken release; the client (src/pages/admin/
// tenders/sync.ts) works around both.

const UPSTREAM = 'https://ocds-api.etenders.gov.za/api/OCDSReleases'
const DATE = /^\d{4}-\d{2}-\d{2}$/

const json = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

function intParam(v: string | null, min: number, max: number): number | null {
  if (v === null || !/^\d+$/.test(v)) return null
  const n = Number(v)
  return n >= min && n <= max ? n : null
}

export const onRequestGet: PagesFunction<Record<string, never>, 'path'> = async ({ request, params }) => {
  const segments = Array.isArray(params.path) ? params.path : params.path ? [params.path] : []
  const url = new URL(request.url)
  let upstream: URL

  if (segments.length === 1 && segments[0] === 'releases') {
    const dateFrom = url.searchParams.get('dateFrom') ?? ''
    const dateTo = url.searchParams.get('dateTo') ?? ''
    const page = intParam(url.searchParams.get('PageNumber'), 1, 2000)
    const size = intParam(url.searchParams.get('PageSize'), 1, 100)
    if (!DATE.test(dateFrom) || !DATE.test(dateTo) || dateFrom > dateTo || !page || !size) {
      return json(
        {
          error: {
            code: 'bad_parameter',
            message: 'Need dateFrom, dateTo (YYYY-MM-DD), PageNumber and PageSize (1–100).',
          },
        },
        400,
      )
    }
    upstream = new URL(UPSTREAM)
    upstream.searchParams.set('PageNumber', String(page))
    upstream.searchParams.set('PageSize', String(size))
    upstream.searchParams.set('dateFrom', dateFrom)
    upstream.searchParams.set('dateTo', dateTo)
  } else if (segments.length === 2 && segments[0] === 'release' && /^ocds-[A-Za-z0-9-]{3,80}$/.test(segments[1])) {
    upstream = new URL(`${UPSTREAM}/release/${encodeURIComponent(segments[1])}`)
  } else {
    return json({ error: { code: 'not_found', message: 'Unknown eTenders endpoint' } }, 404)
  }

  let res: Response
  try {
    res = await fetch(upstream.toString(), {
      headers: { Accept: 'application/json', 'User-Agent': 'andilekhumalo.pages.dev admin (private use)' },
    })
  } catch (err) {
    return json({ error: { code: 'upstream_unreachable', message: (err as Error).message } }, 502)
  }

  if (!res.ok) {
    // Keep the upstream status (500 = page with a broken release) so the client can split the page.
    return json(
      { error: { code: `upstream_${res.status}`, message: `eTenders returned ${res.status}` } },
      res.status >= 500 ? res.status : 502,
    )
  }
  return new Response(res.body, {
    status: 200,
    headers: {
      'Content-Type': res.headers.get('Content-Type') ?? 'application/json',
      'Cache-Control': 'private, max-age=300',
    },
  })
}
