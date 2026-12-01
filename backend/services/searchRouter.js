const categoryAliases = new Map([
  ['education', 'education'], ['education & scholarships', 'education'], ['scholarships', 'education'],
  ['farming', 'farming'], ['farming & agriculture', 'farming'], ['agriculture', 'farming'],
  ['healthcare', 'healthcare access'], ['healthcare access', 'healthcare access'], ['health', 'healthcare access'],
  ['accessibility', 'accessibility'], ['disability support', 'accessibility'],
  ['disaster response', 'disaster response'], ['disaster', 'disaster response'],
  ['civic services', 'civic services'], ['civic', 'civic services'],
])

export function routeCategory(question, selectedTopic) {
  const explicit = typeof selectedTopic === 'string' ? categoryAliases.get(selectedTopic.trim().toLowerCase()) : null
  if (explicit) return explicit
  const text = String(question || '').toLowerCase()
  if (/scholarship|student|school|college|university|admission|exam|education|tuition|fee/.test(text)) return 'education'
  if (/farm|farmer|crop|agri|irrigat|seed|fertili|mandi|kisan/.test(text)) return 'farming'
  if (/health|hospital|clinic|medical|medicine|doctor|ambulance|pharmacy|blood bank|ayushman|healthcare/.test(text)) return 'healthcare access'
  if (/accessibility|disabil|assistive|wheelchair|blind|deaf|accessible/.test(text)) return 'accessibility'
  if (/disaster|flood|earthquake|cyclone|relief|shelter|emergency|fire|wildfire|landslide|drought|tsunami|heatwave|storm|hurricane|tornado|evacuat|rescue/.test(text)) return 'disaster response'
  if (/civic|certificate|ration|government service|public service|legal aid|citizen|municipal|public office|passport|voter|driving licen|birth certificate|property tax/.test(text)) return 'civic services'
  return 'general public information'
}

const isNear = text => /\b(near me|nearby|nearest|around me|in my area|close to me)\b|find.{0,24}(hospital|clinic|shelter|office|service|center|centre)/i.test(text)
const isCurrent = text => /\b(latest|current|today|now|recent|breaking|alert|warning|outbreak|evacuat|road closure)\b/i.test(text)
const isAcademic = text => /\b(research|study|studies|paper|papers|journal|scientific|clinical evidence|peer.review|academic)\b/i.test(text)
const isSimple = text => /^(what is|define|meaning of|how does)\b/i.test(text.trim()) && text.length < 180

function withLocation(query, location) {
  if (!location || query.toLowerCase().includes(location.toLowerCase())) return query
  return `${query} ${location}`
}

export function selectSearchTasks({ question, plan, category, location }) {
  const text = String(question || '').trim()
  const planned = (Array.isArray(plan?.queries) ? plan.queries : []).filter(item => typeof item === 'string' && item.trim()).slice(0, 3)
  const base = withLocation(planned[0] || text, location)
  const targeted = withLocation(planned.find(item => item !== planned[0]) || text, location)
  const nearby = isNear(text)
  const current = isCurrent(text) || category === 'disaster response'
  const academic = isAcademic(text) || (category === 'farming' && /research|evidence|scientific|study/i.test(text))

  // At most two calls per request. The second engine is only used when intent benefits
  // from a different result type; ordinary questions use one cached web query.
  if (nearby && ['healthcare access', 'accessibility', 'disaster response', 'civic services'].includes(category)) {
    const placeQuery = withLocation(text.replace(/\b(near me|nearby|nearest|around me|in my area|close to me)\b/ig, '').trim(), location)
    if (!location) return [{ engine: 'google', query: `${placeQuery || base} official nearby services include a city or district`, purpose: 'Find current public guidance; location is needed for nearby listings' }]
    const tasks = [{ engine: 'google_maps', query: placeQuery || base, purpose: 'Nearby places and services' }]
    if (current && category === 'disaster response') tasks.unshift({ engine: 'google_news', query: base, purpose: 'Current reports and alerts' })
    else if (/eligib|scheme|benefit|how to|application|government/i.test(text)) tasks.push({ engine: 'google', query: targeted, purpose: 'Official service guidance' })
    return tasks.slice(0, 2)
  }
  if (category === 'disaster response' && current) {
    return [
      { engine: 'google_news', query: base, purpose: 'Current disaster reports and alerts' },
      { engine: 'google', query: withLocation(`${targeted} official government alert guidance`, location), purpose: 'Official instructions and response guidance' },
    ]
  }
  if (academic) {
    return [
      { engine: 'google_scholar', query: base, purpose: 'Academic evidence and research' },
      { engine: 'google', query: targeted, purpose: 'Practical and official guidance' },
    ]
  }
  if (nearby && ['farming', 'education', 'general public information'].includes(category)) {
    return [{ engine: 'google_maps', query: base, purpose: 'Nearby locations' }]
  }
  if (isSimple(text)) return [{ engine: 'google_light', query: base, purpose: 'Lightweight general lookup' }]
  if (category === 'disaster response') return [{ engine: 'google_news', query: base, purpose: 'Disaster reporting and updates' }]
  return [{ engine: 'google', query: base, purpose: 'General web search' }]
}
