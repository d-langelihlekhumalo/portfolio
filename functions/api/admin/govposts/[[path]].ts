// Server-side proxy for the GovPosts Tenders API (https://govposts.co.za/developers/tenders).
// Lives under /api/admin/*, so ../_middleware.ts has already verified the
// Cloudflare Access JWT and the owner's email before this runs.
//
// The key never reaches the browser: GovPosts refuses keys in URLs and asks
// for server-side use only. Set it as an encrypted Pages secret:
//   Cloudflare dashboard → Pages → this project → Settings → Variables and Secrets
//   → add GOVPOSTS_API_KEY (type: Secret) for Production (and Preview if wanted).
//
// Only read-only GETs to the documented tender endpoints are forwarded, with a
// whitelist of query parameters, so this can't be used as an open proxy.

interface Env {
  GOVPOSTS_API_KEY?: string
}

const UPSTREAM = 'https://govposts.co.za/api/v1'

const LIST_PARAMS = [
  'q',
  'category',
  'status',
  'province',
  'buyer',
  'closing_after',
  'closing_before',
  'published_since',
  'updated_since',
  'limit',
  'cursor',
]

/** Map our path to the upstream path and the query params it may carry. */
function route(segments: string[]): { path: string; params: string[] } | null {
  const [first, second, ...rest] = segments
  if (first !== 'tenders' || rest.length) return null
  if (second === undefined) return { path: '/tenders', params: LIST_PARAMS }
  if (second === 'categories') return { path: '/tenders/categories', params: [] }
  if (second === 'buyers') return { path: '/tenders/buyers', params: ['q', 'limit'] }
  // OCDS ids look like "ocds-9t57fa-123456"; keep it to safe characters.
  if (/^[A-Za-z0-9._:-]{3,120}$/.test(second)) return { path: `/tenders/${encodeURIComponent(second)}`, params: [] }
  return null
}

const json = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export const onRequestGet: PagesFunction<Env, 'path'> = async ({ request, env, params }) => {
  if (!env.GOVPOSTS_API_KEY) {
    return json(
      {
        error: {
          code: 'not_configured',
          message: 'GOVPOSTS_API_KEY is not set. Add it as a secret in the Cloudflare Pages project settings.',
        },
      },
      501,
    )
  }

  const segments = Array.isArray(params.path) ? params.path : params.path ? [params.path] : []
  const target = route(segments)
  if (!target) return json({ error: { code: 'not_found', message: 'Unknown tenders endpoint' } }, 404)

  const incoming = new URL(request.url)
  const upstream = new URL(UPSTREAM + target.path)
  for (const name of target.params) {
    const value = incoming.searchParams.get(name)
    if (value !== null && value !== '' && value.length <= 200) upstream.searchParams.set(name, value)
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${env.GOVPOSTS_API_KEY}`,
    Accept: 'application/json',
    'User-Agent': 'andilekhumalo.pages.dev admin (private use)',
  }
  const etag = request.headers.get('If-None-Match')
  if (etag) headers['If-None-Match'] = etag

  let res: Response
  try {
    res = await fetch(upstream.toString(), { headers })
  } catch (err) {
    return json({ error: { code: 'upstream_unreachable', message: (err as Error).message } }, 502)
  }

  // Pass through status, body and the headers the client can use; never echo auth.
  const out = new Headers({
    'Content-Type': res.headers.get('Content-Type') ?? 'application/json',
    'Cache-Control': 'private, max-age=60',
  })
  for (const h of ['ETag', 'Retry-After']) {
    const v = res.headers.get(h)
    if (v) out.set(h, v)
  }
  return new Response(res.status === 304 ? null : res.body, { status: res.status, headers: out })
}
