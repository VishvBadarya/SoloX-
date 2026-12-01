const officialSuffixes = ['.gov.in', '.nic.in', '.gov', '.gc.ca', '.gov.uk', '.gov.au', '.govt.nz']
const trustedDomains = ['who.int', 'unicef.org', 'un.org', 'fao.org', 'unep.org', 'undrr.org', 'icrc.org']

function hostnameOf(value) {
  try { return new URL(value).hostname.toLowerCase().replace(/^www\./, '') } catch { return '' }
}

function authority(hostname) {
  if (officialSuffixes.some(suffix => hostname.endsWith(suffix))) return { score: 1, label: 'Government/public institution domain (not independently verified)' }
  if (trustedDomains.some(domain => hostname === domain || hostname.endsWith(`.${domain}`))) return { score: 0.84, label: 'Recognized organization domain (not independently verified)' }
  if (hostname.endsWith('.edu') || hostname.endsWith('.ac.in')) return { score: 0.78, label: 'Education institution domain (not independently verified)' }
  return { score: 0.48, label: 'Other web source; verify publisher' }
}

function queryOverlap(text, query) {
  const tokens = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [])].filter(token => !['official', 'information', 'about', 'what', 'where', 'which', 'with', 'from'].includes(token))
  if (!tokens.length) return 0.25
  const lower = text.toLowerCase()
  return tokens.filter(token => lower.includes(token)).length / Math.min(tokens.length, 10)
}

function freshness(date, now = Date.now()) {
  if (!date) return { score: 0.35, label: 'No publication date returned' }
  const relative = String(date).match(/^(\d+)\s+(day|week|month|year)s?\s+ago$/i)
  const units = { day: 1, week: 7, month: 30, year: 365 }
  const parsed = relative ? now - Number(relative[1]) * units[relative[2].toLowerCase()] * 86_400_000 : Date.parse(date)
  if (!Number.isFinite(parsed)) return { score: 0.35, label: `Date returned by search: ${date}` }
  const ageDays = Math.max(0, (now - parsed) / 86_400_000)
  const score = ageDays <= 30 ? 1 : ageDays <= 180 ? 0.8 : ageDays <= 365 ? 0.6 : ageDays <= 1095 ? 0.35 : 0.15
  return { score, label: `Search result date: ${date}` }
}

export function rankSearchResults(results, queries, retrievedAt = new Date().toISOString()) {
  const unique = new Map()
  for (const item of results) {
    let parsed
    try { parsed = new URL(item.link || '') } catch { continue }
    if (parsed.protocol !== 'https:' || !parsed.hostname) continue
    parsed.hash = ''
    for (const key of [...parsed.searchParams.keys()]) if (/^(utm_|gclid|fbclid)/i.test(key)) parsed.searchParams.delete(key)
    const canonical = parsed.toString().replace(/\/$/, '')
    const title = String(item.title || '').slice(0, 300)
    const snippet = String(item.snippet || item.rich_snippet?.top?.extensions?.join(' ') || '').slice(0, 1200)
    if (!title || (!snippet && !item.date)) continue
    const host = hostnameOf(canonical)
    const authorityInfo = authority(host)
    const relevance = Math.max(0, ...queries.map(query => queryOverlap(`${title} ${snippet}`, query)))
    const fresh = freshness(item.date)
    const completeness = Math.min(1, (title ? 0.25 : 0) + (snippet ? 0.55 : 0) + (item.date ? 0.2 : 0))
    const score = Math.round((authorityInfo.score * 0.35 + relevance * 0.35 + fresh.score * 0.2 + completeness * 0.1) * 100)
    const candidate = {
      id: '', title, source: item.source || host, domain: host, url: canonical, snippet,
      date: item.date || null, retrievedAt, category: authorityInfo.label,
      searchEngines: item.engine ? [item.engine] : [],
      ranking: { score, authority: Math.round(authorityInfo.score * 100), relevance: Math.round(relevance * 100), freshness: Math.round(fresh.score * 100), evidenceCompleteness: Math.round(completeness * 100), freshnessNote: fresh.label },
      resultPosition: Number(item.position) || null,
    }
    const previous = unique.get(canonical)
    if (!previous) unique.set(canonical, candidate)
    else {
      const searchEngines = [...new Set([...(previous.searchEngines || []), ...(candidate.searchEngines || [])])]
      unique.set(canonical, candidate.ranking.score > previous.ranking.score
        ? { ...candidate, searchEngines }
        : { ...previous, searchEngines })
    }
  }
  return [...unique.values()].sort((a, b) => b.ranking.score - a.ranking.score || (a.resultPosition || 999) - (b.resultPosition || 999)).slice(0, 12).map((source, index) => ({ ...source, id: `S${index + 1}` }))
}
