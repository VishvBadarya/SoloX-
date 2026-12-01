import test from 'node:test'
import assert from 'node:assert/strict'
import { clearSerpApiCache, normalizeSerpResults, searchSerpApi } from '../services/serpApi.js'
import { routeCategory, selectSearchTasks } from '../services/searchRouter.js'
import { runResearch } from '../services/researchService.js'

test('routes all six supported categories and the appropriate engine types', () => {
  assert.equal(routeCategory('', 'Education & scholarships'), 'education')
  assert.equal(routeCategory('', 'Farming & agriculture'), 'farming')
  assert.equal(routeCategory('', 'Healthcare access'), 'healthcare access')
  assert.equal(routeCategory('', 'Accessibility'), 'accessibility')
  assert.equal(routeCategory('', 'Disaster response'), 'disaster response')
  assert.equal(routeCategory('', 'Civic services'), 'civic services')
  assert.equal(selectSearchTasks({ question: 'Scholarship application details', plan: { queries: ['Scholarship application details'] }, category: 'education' })[0].engine, 'google')
  assert.equal(selectSearchTasks({ question: 'How can farmers prevent crop pests?', plan: { queries: ['crop pests'] }, category: 'farming' })[0].engine, 'google')
  assert.equal(selectSearchTasks({ question: 'Public health services available', plan: { queries: ['public health services'] }, category: 'healthcare access' })[0].engine, 'google')
  assert.equal(selectSearchTasks({ question: 'Disability accessibility support', plan: { queries: ['accessibility support'] }, category: 'accessibility' })[0].engine, 'google')
  assert.equal(selectSearchTasks({ question: 'Latest government disaster alerts', plan: { queries: ['disaster alerts'] }, category: 'disaster response' })[0].engine, 'google_news')
  assert.equal(selectSearchTasks({ question: 'How to apply for a ration card', plan: { queries: ['ration card'] }, category: 'civic services' })[0].engine, 'google')
  assert.equal(selectSearchTasks({ question: 'What is a scholarship?', plan: { queries: ['What is a scholarship?'] }, category: 'education' })[0].engine, 'google_light')
  assert.equal(selectSearchTasks({ question: 'Latest flood alert in Bhopal', plan: { queries: ['Latest flood alert in Bhopal'] }, category: 'disaster response', location: 'Bhopal' })[0].engine, 'google_news')
  assert.equal(selectSearchTasks({ question: 'Find a nearby hospital', plan: { queries: ['hospital'] }, category: 'healthcare access', location: 'Indore' })[0].engine, 'google_maps')
  assert.equal(selectSearchTasks({ question: 'Research papers on crop irrigation', plan: { queries: ['crop irrigation'] }, category: 'farming' })[0].engine, 'google_scholar')
  assert.ok(selectSearchTasks({ question: 'Find a nearby ration office', plan: { queries: ['ration office'] }, category: 'civic services', location: 'Bhopal' }).length <= 2)
})

test('normalizes news and map result structures while requiring real result links', () => {
  const news = normalizeSerpResults('google_news', { news_results: [{ title: 'District flood warning', link: 'https://news.example.org/flood', source: { name: 'Local News' }, iso_date: '2026-11-30T00:00:00Z' }] })
  assert.equal(news[0].engine, 'google_news')
  assert.equal(news[0].date, '2026-11-30T00:00:00Z')
  const maps = normalizeSerpResults('google_maps', { local_results: [{ title: 'District Hospital', website: 'https://hospital.example.org', address: 'Bhopal', type: 'Hospital' }, { title: 'No verifiable URL' }] })
  assert.equal(maps.length, 1)
  assert.match(maps[0].snippet, /Bhopal/)
})

test('caches identical SerpAPI queries and marks cache hits', async () => {
  clearSerpApiCache()
  let calls = 0
  const fetchImpl = async url => {
    calls += 1
    const parsed = new URL(url)
    assert.equal(parsed.searchParams.get('engine'), 'google')
    assert.equal(parsed.searchParams.get('location'), 'Bhopal')
    assert.equal(parsed.searchParams.get('hl'), 'hi')
    return new Response(JSON.stringify({ organic_results: [{ title: 'Scholarship', link: 'https://example.org/scholarship', snippet: 'Student scholarship application.' }] }), { status: 200 })
  }
  const options = { apiKey: 'test-only', fetchImpl, location: 'Bhopal', language: 'hi' }
  const first = await searchSerpApi('google', 'student scholarship', options)
  const second = await searchSerpApi('google', 'student scholarship', options)
  assert.equal(calls, 1)
  assert.equal(first.cacheHit, false)
  assert.equal(second.cacheHit, true)
  clearSerpApiCache()
})

test('completes the search-to-citation workflow using mocked SerpAPI and Gemini', async () => {
  clearSerpApiCache()
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    calls.push(String(url))
    if (String(url).startsWith('https://serpapi.com/')) {
      return new Response(JSON.stringify({ organic_results: [{
        title: 'National Scholarship Portal', link: 'https://scholarships.gov.in/', source: 'Government of India',
        snippet: 'The National Scholarship Portal provides central and state scholarships. Students can register and apply online.', date: '2 days ago', position: 1,
      }] }), { status: 200 })
    }
    const body = JSON.parse(options.body)
    const prompt = body.contents[0].parts[0].text
    const isPlan = prompt.includes('classify and plan a web search')
    const output = isPlan
      ? { category: 'education', intent: 'Find scholarship applications', location: null, language: 'en', queries: ['National Scholarship Portal student application'] }
      : { summary: 'The National Scholarship Portal provides central and state scholarships for students.', keyFindings: [{ claim: 'The National Scholarship Portal provides central and state scholarships for students.', sourceIds: ['S1'], confidence: 'medium' }, { claim: 'Applications close next week for every student.', sourceIds: ['S1'], confidence: 'high' }], contradictions: [], missingInformation: [], actionPlan: [], relatedQuestions: [], safetyNote: null }
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] } }] }), { status: 200 })
  }
  try {
    const result = await runResearch({
      question: 'How can students apply for scholarships?', profile: { topic: 'Education & scholarships' },
      env: { SERPAPI_API_KEY: 'test-only', GEMINI_API_KEY: 'test-only', GEMINI_MODEL: 'test-model' },
    })
    assert.equal(result.status, 'complete')
    assert.deepEqual(result.searchEngines, ['google'])
    assert.equal(result.engineActivity[0].status, 'completed')
    assert.equal(result.sources[0].id, 'S1')
    assert.equal(result.answer.keyFindings.length, 1)
    assert.deepEqual(result.answer.keyFindings[0].sourceIds, ['S1'])
    assert.equal(calls.filter(url => url.startsWith('https://serpapi.com/')).length, 1)
    assert.ok(result.steps.some(item => item.name === 'Searching with google'))
  } finally {
    globalThis.fetch = originalFetch
    clearSerpApiCache()
  }
})

test('falls back to a secondary Gemini model only when the selected model is unavailable', async () => {
  clearSerpApiCache()
  const originalFetch = globalThis.fetch
  const models = []
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url)
    if (target.startsWith('https://serpapi.com/')) return new Response(JSON.stringify({ organic_results: [{ title: 'Government student scholarship portal', link: 'https://scholarships.gov.in/', snippet: 'Government student scholarship portal applications are open.' }] }), { status: 200 })
    const model = target.match(/\/models\/([^:]+)/)?.[1]
    models.push(model)
    if (model === 'requested-model') return new Response(JSON.stringify({ error: { status: 'UNAVAILABLE', message: 'Currently experiencing high demand.' } }), { status: 503 })
    const prompt = JSON.parse(options.body).contents[0].parts[0].text
    const output = prompt.includes('classify and plan a web search')
      ? { category: 'education', language: 'en', location: null, queries: ['government student scholarship portal'] }
      : { summary: 'The government student scholarship portal has applications.', keyFindings: [{ claim: 'The government student scholarship portal has applications.', sourceIds: ['S1'], confidence: 'medium' }], contradictions: [], missingInformation: [], actionPlan: [], relatedQuestions: [], safetyNote: null }
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] } }] }), { status: 200 })
  }
  try {
    const result = await runResearch({ question: 'Find government student scholarships', profile: {}, env: { SERPAPI_API_KEY: 'test-only', GEMINI_API_KEY: 'test-only', GEMINI_MODEL: 'requested-model', GEMINI_FALLBACK_MODELS: 'gemini-3.7-flash' } })
    assert.equal(result.status, 'complete')
    assert.deepEqual(models, ['requested-model', 'gemini-3.7-flash', 'gemini-3.7-flash'])
    assert.ok(result.steps.some(item => item.tool === 'gemini-3.7-flash' && /fallback model/.test(item.detail)))
  } finally {
    globalThis.fetch = originalFetch
    clearSerpApiCache()
  }
})

test('returns cited live source excerpts when Gemini is rate limited', async () => {
  clearSerpApiCache()
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    if (String(url).startsWith('https://serpapi.com/')) {
      return new Response(JSON.stringify({ organic_results: [{ title: 'National Scholarship Portal', link: 'https://scholarships.gov.in/', snippet: 'The National Scholarship Portal provides central and state scholarships for students.' }] }), { status: 200 })
    }
    return new Response(JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED', message: 'Rate limit exceeded.' } }), { status: 429 })
  }
  try {
    const result = await runResearch({ question: 'Find student scholarships', profile: {}, env: { SERPAPI_API_KEY: 'test-only', GEMINI_API_KEY: 'test-only', GEMINI_MODEL: 'rate-limited-model', GEMINI_FALLBACK_MODELS: '' } })
    assert.equal(result.status, 'sources_only')
    assert.equal(result.answer.kind, 'source_excerpts')
    assert.equal(result.answer.keyFindings[0].claim, result.sources[0].snippet)
    assert.deepEqual(result.answer.keyFindings[0].sourceIds, ['S1'])
    assert.ok(result.errors.some(error => error.code === 'GEMINI_RATE_LIMIT'))
  } finally {
    globalThis.fetch = originalFetch
    clearSerpApiCache()
  }
})

test('returns an explicit missing-credential state without making provider calls', async () => {
  const result = await runResearch({ question: 'Find a nearby hospital in Bhopal', profile: { topic: 'Healthcare access', state: 'Madhya Pradesh' }, env: {} })
  assert.equal(result.status, 'configuration_required')
  assert.equal(result.location, 'Bhopal')
  assert.deepEqual(result.searchEngines, [])
  assert.equal(result.engineActivity[0].status, 'not_run')
  assert.equal(result.engineActivity[0].engine, 'google_maps')
})
