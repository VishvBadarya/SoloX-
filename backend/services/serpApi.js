const endpoint = 'https://serpapi.com/search.json'
const cache = new Map()
const pending = new Map()
const engineNames = new Set(['google', 'google_light', 'google_news', 'google_maps', 'google_scholar'])
const maxEntries = 300

function text(...values) { return values.find(value => typeof value === 'string' && value.trim())?.trim() || '' }

function normalizeItem(item, engine, index) {
  const publication = item.publication_info?.summary || item.publication_info?.authors?.map(author => author.name).filter(Boolean).join(', ')
  const mapDetails = [item.type, item.address, item.phone, item.hours].filter(Boolean).join(' · ')
  const source = typeof item.source === 'string' ? item.source : item.source?.name
  const link = text(item.link, item.website)
  const date = text(item.iso_date, item.date, engine === 'google_scholar' ? (publication || '').match(/\b(?:19|20)\d{2}\b/)?.[0] : '')
  return {
    title: text(item.title, item.place_name, item.name), link,
    source: text(source, engine === 'google_maps' ? 'Google Maps listing' : engine === 'google_scholar' ? publication : ''),
    snippet: text(item.snippet, item.description, publication, mapDetails), date: date || null,
    position: Number(item.position) || index + 1, engine,
  }
}

export function normalizeSerpResults(engine, data = {}) {
  let items = []
  if (engine === 'google_news') items = [...(data.news_results || []), ...(data.stories || []).flatMap(story => story.articles || [story])]
  else if (engine === 'google_maps') items = Array.isArray(data.local_results) ? data.local_results : data.place_results ? (Array.isArray(data.place_results) ? data.place_results : [data.place_results]) : []
  else items = data.organic_results || []
  return items.filter(item => item && typeof item === 'object').map((item, index) => normalizeItem(item, engine, index)).filter(item => item.title && item.link)
}

function searchParams(engine, query, { apiKey, location, language, country, page, sortByDate }) {
  const params = new URLSearchParams({ engine, q: query, api_key: apiKey, hl: language, gl: country })
  if (['google', 'google_light', 'google_scholar'].includes(engine)) {
    params.set('num', '10')
    params.set('start', String(Math.max(0, page) * 10))
    if (location) params.set('location', location)
  } else if (engine === 'google_news') {
    if (sortByDate) params.set('so', '1')
  } else if (engine === 'google_maps') {
    params.set('type', 'search')
    params.set('start', String(Math.max(0, page) * 20))
    if (location) params.set('location', location)
  }
  return params
}

export async function searchSerpApi(engine, query, { apiKey, location, language = 'en', country = 'in', page = 0, sortByDate = false, timeoutMs = 12000, fetchImpl = globalThis.fetch } = {}) {
  if (!apiKey) throw Object.assign(new Error('SerpAPI is not configured.'), { code: 'SERPAPI_NOT_CONFIGURED' })
  if (!engineNames.has(engine)) throw Object.assign(new Error(`Unsupported SerpAPI engine: ${engine}`), { code: 'SERPAPI_ENGINE_UNSUPPORTED' })
  const safePage = Math.max(0, Math.min(10, Number.isInteger(Number(page)) ? Number(page) : 0))
  const key = JSON.stringify([engine, query.trim(), location || '', language, country, safePage, sortByDate])
  const now = Date.now()
  const cached = cache.get(key)
  if (cached && cached.expiresAt > now) return { ...cached.value, cacheHit: true }
  if (pending.has(key)) return { ...(await pending.get(key)), cacheHit: true }

  const request = (async () => {
    const params = searchParams(engine, query, { apiKey, location, language, country, page: safePage, sortByDate })
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetchImpl(`${endpoint}?${params}`, { signal: controller.signal, headers: { accept: 'application/json' } })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || data.error) {
        const code = response.status === 429 ? 'SERPAPI_RATE_LIMIT' : response.status === 401 || response.status === 403 ? 'SERPAPI_INVALID_KEY' : 'SERPAPI_ERROR'
        const message = String(data.error || `SerpAPI returned ${response.status}.`).split(apiKey).join('[redacted]')
        throw Object.assign(new Error(message), { code, retryable: response.status >= 500 })
      }
      const value = { engine, query, results: normalizeSerpResults(engine, data), metadata: data.search_metadata || {}, cacheHit: false }
      const ttl = engine === 'google_news' ? 60_000 : 5 * 60_000
      cache.set(key, { value, expiresAt: Date.now() + ttl })
      while (cache.size > maxEntries) cache.delete(cache.keys().next().value)
      return value
    } catch (error) {
      if (error.name === 'AbortError') throw Object.assign(new Error(`SerpAPI ${engine} request timed out.`), { code: 'SERPAPI_TIMEOUT', retryable: true })
      throw error
    } finally {
      clearTimeout(timeout)
      pending.delete(key)
    }
  })()
  pending.set(key, request)
  return request
}

export function clearSerpApiCache() { cache.clear(); pending.clear() }
export { endpoint as SERPAPI_ENDPOINT }
