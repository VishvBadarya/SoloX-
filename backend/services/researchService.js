import { randomUUID } from 'node:crypto'
import { detectLanguage, normalizePlan } from './queryPlanner.js'
import { searchSerpApi } from './serpApi.js'
import { routeCategory, selectSearchTasks } from './searchRouter.js'
import { rankSearchResults } from './sourceRanking.js'
import { analyzeWithGemini, planWithGemini } from './geminiService.js'
import { reviewWithOpenAI } from './openaiService.js'

export const searchSessions = new Map()
export const conversations = new Map()

const timestamp = () => new Date().toISOString()
const step = (name, status, tool, detail, start = Date.now()) => ({ id: randomUUID(), name, status, tool, detail, durationMs: Date.now() - start, timestamp: timestamp() })

async function withGeminiFallback(operation, args, options, env) {
  const configured = String(env.GEMINI_FALLBACK_MODELS || 'gemini-3.7-flash,gemini-3.6-flash,gemini-3.5-flash-lite').split(',').map(model => model.trim()).filter(Boolean)
  const models = [...new Set([options.model, ...configured])].slice(0, 4)
  let lastError
  for (const [index, model] of models.entries()) {
    try { return { result: await operation(...args, { ...options, model }), model, fallback: index > 0 } }
    catch (error) {
      lastError = error
      if (!['GEMINI_UNAVAILABLE', 'GEMINI_TIMEOUT'].includes(error.code) || index === models.length - 1) {
        error.triedModels = models.slice(0, index + 1)
        throw error
      }
    }
  }
  throw lastError
}

export function providerStatus(env = process.env) {
  return { serpApi: Boolean(env.SERPAPI_API_KEY), gemini: Boolean(env.GEMINI_API_KEY), openai: Boolean(env.OPENAI_API_KEY), geminiModel: env.GEMINI_MODEL || 'gemini-3.8-flash', openaiModel: env.OPENAI_MODEL || 'gpt-6.2-astra' }
}

function locationFrom(question, profile) {
  const explicit = profile?.location || profile?.city || profile?.district
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim().slice(0, 100)
  const match = question.match(/\b(?:in|from|near|at)\s+([A-Z][\p{L}]+(?:[\s-]+[A-Z][\p{L}]+){0,3})/u)
  const inferred = match?.[1]
  if (inferred) return inferred.slice(0, 100)
  const broad = profile?.state || profile?.country
  return typeof broad === 'string' && broad.trim() ? broad.trim().slice(0, 100) : null
}

function extractEvidence(result) {
  return result.results
}

const stopWords = new Set(['about', 'after', 'also', 'because', 'before', 'being', 'could', 'from', 'have', 'into', 'more', 'most', 'only', 'other', 'should', 'some', 'than', 'that', 'their', 'there', 'these', 'they', 'this', 'through', 'under', 'were', 'what', 'when', 'where', 'which', 'while', 'with', 'your', 'must', 'will', 'would', 'using', 'used', 'based', 'according'])
function evidenceSupports(claim, source) {
  const terms = [...new Set(String(claim).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [])].filter(term => !stopWords.has(term))
  if (!terms.length) return false
  const text = `${source.title} ${source.snippet}`.toLowerCase()
  const matches = terms.filter(term => text.includes(term)).length
  const required = terms.length < 3 ? 1 : Math.max(2, Math.ceil(Math.min(terms.length, 8) * 0.3))
  return matches >= required
}

function supportingSourceIds(text, sources) {
  return sources.filter(source => evidenceSupports(text, source)).map(source => source.id)
}

function sourceExcerptsAnswer(sources) {
  const excerpts = sources.filter(source => source.snippet?.trim()).slice(0, 3)
  const sourceIds = excerpts.map(source => source.id)
  return {
    kind: 'source_excerpts',
    summary: excerpts.length
      ? 'AI summarization is unavailable right now. These are excerpts from the live search results; open each linked source to verify current details.'
      : 'AI summarization is unavailable and the search returned no usable text excerpts. Open the linked sources directly.',
    summarySourceIds: sourceIds,
    keyFindings: excerpts.map(source => ({ claim: source.snippet.slice(0, 420), sourceIds: [source.id], confidence: 'low' })),
    contradictions: [], actionPlan: [], relatedQuestions: [], missingInformation: [], safetyNote: null,
    unsupportedFindingsDiscarded: 0, unsupportedSummarySentencesDiscarded: 0,
  }
}

function filterModelOutput(output, sources) {
  const valid = new Set(sources.map(source => source.id))
  const keyFindings = (Array.isArray(output?.keyFindings) ? output.keyFindings : []).flatMap(finding => {
    const ids = Array.isArray(finding.sourceIds) ? [...new Set(finding.sourceIds.filter(id => valid.has(id)))] : []
    if (!ids.length || typeof finding.claim !== 'string' || !finding.claim.trim()) return []
    const supportedIds = ids.filter(id => evidenceSupports(finding.claim, sources.find(source => source.id === id)))
    if (!supportedIds.length) return []
    return [{ claim: finding.claim.slice(0, 700), sourceIds: supportedIds, confidence: ['high', 'medium', 'low'].includes(finding.confidence) ? finding.confidence : 'low' }]
  }).slice(0, 8)
  const contradictions = (Array.isArray(output?.contradictions) ? output.contradictions : []).flatMap(item => {
    const ids = Array.isArray(item.sourceIds) ? [...new Set(item.sourceIds.filter(id => valid.has(id)))] : []
    const supportedIds = typeof item.description === 'string' ? ids.filter(id => evidenceSupports(item.description, sources.find(source => source.id === id))) : []
    return typeof item.description === 'string' && supportedIds.length ? [{ description: item.description.slice(0, 600), sourceIds: supportedIds }] : []
  }).slice(0, 5)
  const actionPlan = (Array.isArray(output?.actionPlan) ? output.actionPlan : []).flatMap(item => {
    if (typeof item === 'string') return [{ text: item.slice(0, 300), sourceIds: [], type: 'general' }]
    const ids = Array.isArray(item?.sourceIds) ? [...new Set(item.sourceIds.filter(id => valid.has(id)))] : []
    if (item?.type === 'evidence_based' && (!ids.length || !ids.some(id => evidenceSupports(item.text, sources.find(source => source.id === id))))) return []
    return typeof item?.text === 'string' ? [{ text: item.text.slice(0, 300), sourceIds: ids, type: ids.length ? 'evidence_based' : 'general' }] : []
  }).slice(0, 8)
  const relatedQuestions = Array.isArray(output?.relatedQuestions) ? output.relatedQuestions.filter(item => typeof item === 'string').slice(0, 5).map(item => item.slice(0, 180)) : []
  const missingInformation = Array.isArray(output?.missingInformation) ? output.missingInformation.filter(item => typeof item === 'string').slice(0, 8).map(item => item.slice(0, 180)) : []
  const summarySentences = typeof output?.summary === 'string' ? output.summary.match(/[^.!?।]+(?:[.!?।]+|$)/gu) || [] : []
  const supportedSummary = summarySentences.flatMap(sentence => {
    const sourceIds = supportingSourceIds(sentence, sources)
    return sourceIds.length ? [{ sentence: sentence.trim(), sourceIds }] : []
  })
  const summary = supportedSummary.map(item => item.sentence).join(' ').slice(0, 1200)
  const summarySourceIds = [...new Set([...supportedSummary.flatMap(item => item.sourceIds), ...keyFindings.flatMap(item => item.sourceIds)])]
  return { summary, summarySourceIds, keyFindings, contradictions, actionPlan, relatedQuestions, missingInformation, safetyNote: typeof output?.safetyNote === 'string' ? output.safetyNote.slice(0, 600) : null, unsupportedFindingsDiscarded: (output?.keyFindings?.length || 0) - keyFindings.length, unsupportedSummarySentencesDiscarded: summarySentences.length - supportedSummary.length }
}

function compareReviews(primary, independent) {
  const normalize = value => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const primaryClaims = new Map(primary.keyFindings.map(item => [normalize(item.claim), item]))
  const independentClaims = new Map(independent.keyFindings.map(item => [normalize(item.claim), item]))
  const shared = [...primaryClaims.keys()].filter(key => independentClaims.has(key))
  const primaryOnly = [...primaryClaims].filter(([key]) => !independentClaims.has(key)).map(([, value]) => value.claim)
  const independentOnly = [...independentClaims].filter(([key]) => !primaryClaims.has(key)).map(([, value]) => value.claim)
  return {
    exactSharedFindings: shared.length,
    primaryOnly,
    independentOnly,
    sourceEvidenceIdsShared: [...new Set(primary.keyFindings.flatMap(item => item.sourceIds))].filter(id => independent.keyFindings.some(item => item.sourceIds.includes(id))),
    note: 'Model agreement is not proof. Source snippets and linked pages remain the evidence; unresolved differences are shown for review.',
  }
}

function safetyFor(question, category) {
  if (/can't breathe|cannot breathe|not breathing|severe bleeding|unconscious|chest pain|suicid|kill myself|trapped by (?:a )?flood|immediate danger/i.test(question)) {
    return { emergency: true, message: 'This may require immediate professional help. Contact local emergency services now or go to the nearest emergency facility. SAHAYAK cannot confirm live emergency availability or replace responders.' }
  }
  if (category === 'healthcare access') return { note: 'General information only; this is not diagnosis or treatment advice. Contact a qualified healthcare professional for personal medical decisions.' }
  if (category === 'farming') return { note: 'Agriculture guidance can depend on crop, location, and conditions. Confirm important actions with the local agriculture department or qualified extension service.' }
  if (category === 'civic services') return { note: 'This is general information, not legal advice. Verify requirements on the responsible official portal; no application is submitted.' }
  return null
}

export async function runResearch({ question, profile = {}, page = 0, env = process.env }) {
  const providers = providerStatus(env)
  const startedAt = Date.now()
  const steps = []
  const errors = []
  const categoryGuess = routeCategory(question, profile.topic)
  const location = locationFrom(question, profile)
  const preferredLanguage = typeof profile.preferred_language === 'string' ? profile.preferred_language.toLowerCase() : profile.language
  const languageGuess = detectLanguage(question, preferredLanguage === 'hindi' ? 'hi' : preferredLanguage === 'english' ? 'en' : preferredLanguage)
  const safety = safetyFor(question, categoryGuess)
  if (safety?.emergency) {
    steps.push(step('Checking immediate safety', 'completed', 'SafetyGuard', 'Potential emergency language detected; live search paused.'))
    return { id: randomUUID(), conversationId: randomUUID(), question, createdAt: timestamp(), providers, topic: categoryGuess, location, language: languageGuess, answer: { summary: safety.message, summarySourceIds: [], keyFindings: [], contradictions: [], actionPlan: [], missingInformation: [], safetyNote: safety.message }, sources: [], steps, errors: [], status: 'emergency_guidance', disclaimer: safety.message }
  }
  steps.push(step('Understanding your question', 'completed', 'QueryClassifier', `Topic: ${categoryGuess}; language: ${languageGuess}; location: ${location || 'not provided'}.`, startedAt))

  let plan = normalizePlan(null, question, categoryGuess, location)
  plan.category = categoryGuess
  plan.language = languageGuess
  let activeGeminiModel = providers.geminiModel
  if (providers.gemini) {
    const planStart = Date.now()
    try {
      const planned = await withGeminiFallback(planWithGemini, [question, profile], { apiKey: env.GEMINI_API_KEY, model: activeGeminiModel }, env)
      const generated = planned.result
      activeGeminiModel = planned.model
      plan = normalizePlan(generated, question, categoryGuess, location)
      plan.category = categoryGuess
      plan.language = languageGuess
      steps.push(step('Preparing targeted search queries', 'completed', activeGeminiModel, `${plan.queries.length} focused queries prepared${planned.fallback ? ' using a fallback model' : ''}.`, planStart))
    } catch (error) {
      errors.push({ provider: 'Gemini query planning', code: error.code || 'GEMINI_ERROR', message: error.message, triedModels: error.triedModels || [providers.geminiModel] })
      steps.push(step('Preparing targeted search queries', 'failed', error.triedModels?.join(' → ') || providers.geminiModel, 'AI query planning unavailable; used deterministic query templates.', planStart))
      plan = normalizePlan(null, question, categoryGuess, location)
      plan.category = categoryGuess
      plan.language = languageGuess
    }
  } else {
    steps.push(step('Preparing targeted search queries', 'completed', 'LocalQueryPlanner', 'Gemini is not configured; used deterministic topic-aware query templates.', Date.now()))
  }

  const searchTasks = selectSearchTasks({ question, plan, category: plan.category, location: plan.location }).slice(0, 2)
  if (!providers.serpApi) {
    steps.push(step('Searching the web', 'failed', 'SerpAPI', 'SERPAPI_API_KEY is missing; no live search was performed.'))
    return { id: randomUUID(), conversationId: randomUUID(), question, createdAt: timestamp(), providers, topic: plan.category, location: plan.location, language: plan.language, plan, searchEngines: [], engineActivity: searchTasks.map(task => ({ ...task, status: 'not_run', resultCount: 0 })), answer: null, sources: [], steps, errors: [...errors, { provider: 'SerpAPI', code: 'SERPAPI_NOT_CONFIGURED', message: 'Add SERPAPI_API_KEY to backend/.env and restart the backend to run live searches.' }], status: 'configuration_required', disclaimer: 'No web search was performed. Add SERPAPI_API_KEY to backend/.env and restart the backend.' }
  }

  const searchStart = Date.now()
  const pageNumber = Number.isInteger(Number(page)) ? Math.max(0, Math.min(10, Number(page))) : 0
  const calls = await Promise.allSettled(searchTasks.map(task => searchSerpApi(task.engine, task.query, { apiKey: env.SERPAPI_API_KEY, location: plan.location, language: plan.language, page: pageNumber, sortByDate: task.engine === 'google_news' })))
  const engineActivity = calls.map((item, index) => item.status === 'fulfilled'
    ? { ...searchTasks[index], status: 'completed', resultCount: item.value.results.length, cacheHit: item.value.cacheHit }
    : { ...searchTasks[index], status: 'failed', resultCount: 0, error: item.reason.message })
  const successful = calls.filter(item => item.status === 'fulfilled')
  calls.filter(item => item.status === 'rejected').forEach(item => errors.push({ provider: `SerpAPI ${item.reason.code || 'search'}`, code: item.reason.code || 'SERPAPI_ERROR', message: item.reason.message }))
  for (const activity of engineActivity) steps.push(step(`Searching with ${activity.engine}`, activity.status === 'completed' ? 'completed' : 'failed', `SerpAPI · ${activity.engine}`, activity.status === 'completed' ? `${activity.resultCount} results${activity.cacheHit ? ' (server cache)' : ''}. ${activity.purpose}.` : activity.error, searchStart))
  const searchEngines = [...new Set(successful.map(item => item.value.engine))]
  if (!successful.length) {
    const error = errors[0] || { code: 'SERPAPI_EMPTY', message: 'Search returned no usable response.' }
    return { id: randomUUID(), conversationId: randomUUID(), question, createdAt: timestamp(), providers, topic: plan.category, location: plan.location, language: plan.language, plan, searchEngines, engineActivity, answer: null, sources: [], steps, errors, status: 'search_failed', disclaimer: 'Live search failed. No cached or fabricated results were substituted.' }
  }
  const rawResults = successful.flatMap(item => extractEvidence(item.value))
  const sources = rankSearchResults(rawResults, searchTasks.map(task => task.query))
  steps.push(step('Ranking and deduplicating results', 'completed', 'SourceRanker', `${searchEngines.join(', ')} returned ${sources.length} unique usable sources.`, searchStart))
  steps.push(step('Filtering and ranking sources', 'completed', 'SourceRanker', 'Deduplicated URLs and ranked with disclosed authority-domain, relevance, freshness, and snippet-completeness signals; no score proves truth.'))

  if (!sources.length) {
    steps.push(step('Checking evidence', 'completed', 'EvidenceFilter', 'No usable organic results were returned.'))
    return { id: randomUUID(), conversationId: randomUUID(), question, createdAt: timestamp(), providers, topic: plan.category, location: plan.location, language: plan.language, plan, searchEngines, engineActivity, answer: null, sources: [], steps, errors, status: 'no_results', disclaimer: 'Search returned no usable sources. Try a more specific question or location.' }
  }

  if (!providers.gemini) {
    steps.push(step('Analyzing retrieved evidence', 'failed', 'Gemini', 'GEMINI_API_KEY is missing; sources are available, but no AI summary was generated.'))
    return { id: randomUUID(), conversationId: null, question, createdAt: timestamp(), providers, topic: plan.category, location: plan.location, language: plan.language, plan, searchEngines, engineActivity, answer: sourceExcerptsAnswer(sources), sources, steps, errors: [...errors, { provider: 'Gemini', code: 'GEMINI_NOT_CONFIGURED', message: 'Configure GEMINI_API_KEY on the backend to generate an AI summary.' }], status: 'sources_only', disclaimer: 'Live source excerpts are shown. AI summarization is unavailable because Gemini is not configured.' }
  }

  const analysisStart = Date.now()
  let primaryRaw
  try {
    const analyzed = await withGeminiFallback(analyzeWithGemini, [question, profile, sources], { apiKey: env.GEMINI_API_KEY, model: activeGeminiModel, language: plan.language }, env)
    primaryRaw = analyzed.result
    activeGeminiModel = analyzed.model
    steps.push(step('Analyzing source evidence', 'completed', activeGeminiModel, `Analyzed ${sources.length} search-result snippets${analyzed.fallback ? ' using a fallback model' : ''}; pages themselves were not fetched or fully verified.`, analysisStart))
  } catch (error) {
    errors.push({ provider: 'Gemini', code: error.code || 'GEMINI_ERROR', message: error.message, triedModels: error.triedModels || [activeGeminiModel] })
    steps.push(step('Analyzing source evidence', 'failed', error.triedModels?.join(' → ') || activeGeminiModel, 'No AI answer was generated; retrieved sources remain available for direct review.', analysisStart))
    return { id: randomUUID(), conversationId: null, question, createdAt: timestamp(), providers, topic: plan.category, location: plan.location, language: plan.language, plan, searchEngines, engineActivity, answer: sourceExcerptsAnswer(sources), sources, steps, errors, status: 'sources_only', disclaimer: 'AI summarization failed. Live source excerpts are shown below; open the linked pages to verify details.' }
  }

  const answer = filterModelOutput(primaryRaw, sources)
  if (!answer.summary && !answer.keyFindings.length) {
    steps.push(step('Using source excerpts', 'completed_with_warnings', 'SourceExcerptFallback', 'No AI claim passed the source-text checks; showing live search snippets instead.'))
    const session = { id: randomUUID(), conversationId: null, question, profile, createdAt: timestamp(), providers, topic: plan.category, location: plan.location, language: plan.language, plan, geminiModelUsed: activeGeminiModel, searchEngines, engineActivity, answer: sourceExcerptsAnswer(sources), independentReview: null, comparison: null, sources, steps, errors, status: 'sources_only', disclaimer: 'AI claims could not be matched to the retrieved source text. Live source excerpts are shown instead.' }
    searchSessions.set(session.id, session)
    return session
  }
  const removedEvidenceClaims = answer.unsupportedFindingsDiscarded + answer.unsupportedSummarySentencesDiscarded
  steps.push(step('Checking citations against source text', removedEvidenceClaims ? 'completed_with_warnings' : 'completed', 'EvidenceReferenceCheck', `${removedEvidenceClaims} unsupported findings or summary sentences were removed using source-title/snippet text overlap. This is a screening check, not proof that a source is true.`))
  if (safety?.note) answer.safetyNote = safety.note

  let independentReview = null
  let comparison = null
  if (providers.openai) {
    const reviewStart = Date.now()
    try {
      const independentRaw = await reviewWithOpenAI(question, profile, sources, { apiKey: env.OPENAI_API_KEY, model: providers.openaiModel, language: plan.language })
      independentReview = filterModelOutput(independentRaw, sources)
      comparison = compareReviews(answer, independentReview)
      steps.push(step('Running independent OpenAI review', 'completed', providers.openaiModel, `Compared supported findings from ${sources.length} sources; model agreement is not treated as proof.`, reviewStart))
    } catch (error) {
      errors.push({ provider: 'OpenAI', code: error.code || 'OPENAI_ERROR', message: error.message })
      steps.push(step('Running independent OpenAI review', 'failed', providers.openaiModel, 'Optional review failed; Gemini findings and the source evidence remain available.', reviewStart))
    }
  } else {
    steps.push(step('Running independent OpenAI review', 'skipped', 'OpenAI', 'OPENAI_API_KEY is not configured; this optional provider was not called.'))
  }

  const session = {
    id: randomUUID(), conversationId: randomUUID(), question, profile, createdAt: timestamp(), providers,
    topic: plan.category, location: plan.location, language: plan.language, plan, geminiModelUsed: activeGeminiModel, searchEngines, engineActivity, answer, independentReview, comparison, sources, steps, errors,
    status: 'complete', disclaimer: safety?.note || 'Search result snippets are partial evidence. Open each source and confirm current details with the responsible authority.',
  }
  searchSessions.set(session.id, session)
  conversations.set(session.conversationId, { id: session.conversationId, searchId: session.id, history: [], createdAt: session.createdAt })
  return session
}

export async function answerFollowUp(conversationId, message, env = process.env) {
  const conversation = conversations.get(conversationId)
  if (!conversation) throw Object.assign(new Error('Conversation not found.'), { code: 'CONVERSATION_NOT_FOUND' })
  const search = searchSessions.get(conversation.searchId)
  if (!search) throw Object.assign(new Error('Research session not found.'), { code: 'SEARCH_NOT_FOUND' })
  if (!env.GEMINI_API_KEY) throw Object.assign(new Error('Gemini is not configured; follow-up analysis is unavailable.'), { code: 'GEMINI_NOT_CONFIGURED' })
  const followUp = await withGeminiFallback(analyzeWithGemini, [`${search.question}\nFollow-up: ${message}`, search.profile, search.sources], { apiKey: env.GEMINI_API_KEY, model: search.geminiModelUsed || env.GEMINI_MODEL || 'gemini-3.8-flash', language: search.language, history: conversation.history }, env)
  const answer = followUp.result
  const filtered = filterModelOutput(answer, search.sources)
  conversation.history.push({ role: 'user', content: message.slice(0, 1200) }, { role: 'assistant', content: filtered.summary.slice(0, 1200) })
  conversation.history = conversation.history.slice(-12)
  return { conversationId, reply: filtered, history: conversation.history, evidenceSourceIds: [...new Set(filtered.keyFindings.flatMap(finding => finding.sourceIds))] }
}

export function getSearch(id) { return searchSessions.get(id) || null }
export function getConversation(id) { return conversations.get(id) || null }

export function configurationStatus(env = process.env) {
  const status = providerStatus(env)
  return { ...status, configuredForLiveSearch: status.serpApi, configuredForAnswering: status.serpApi && status.gemini }
}
