import http from 'node:http'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { answerFollowUp, configurationStatus, getConversation, getSearch, runResearch } from './services/researchService.js'

const here = path.dirname(fileURLToPath(import.meta.url))
try {
  const envText = await readFile(path.join(here, '.env'), 'utf8')
  for (const line of envText.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (match && !match[1].startsWith('#') && process.env[match[1]] == null) {
      process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2')
    }
  }
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}

const benefits = JSON.parse(await readFile(path.join(here, 'data/benefits.json'), 'utf8'))
const sessions = new Map()
const rateBuckets = new Map()
const maxUploadBytes = 5 * 1024 * 1024
const allowedOrigins = new Set((process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',').map(origin => origin.trim()).filter(Boolean))
for (const vercelHost of [process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL].filter(Boolean)) {
  allowedOrigins.add(`https://${vercelHost}`)
}

const send = (res, status, data) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}
const applyCors = (req, res) => {
  const origin = req.headers.origin
  if (!origin) return true
  if (!allowedOrigins.has(origin)) return false
  res.setHeader('access-control-allow-origin', origin)
  res.setHeader('access-control-allow-headers', 'content-type')
  res.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS')
  res.setHeader('vary', 'Origin')
  return true
}
const readBody = (req, limit = 100_000) => new Promise((resolve, reject) => {
  if (req.body !== undefined) {
    const rawBody = typeof req.body === 'string' ? req.body : JSON.stringify(req.body)
    if (Buffer.byteLength(rawBody) > limit) return reject(new Error('Request is too large'))
    try { return resolve(typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body) }
    catch { return reject(new Error('Invalid JSON body')) }
  }
  let body = ''
  req.on('data', chunk => { body += chunk; if (body.length > limit) { reject(new Error('Request is too large')); req.destroy() } })
  req.on('end', () => { try { resolve(JSON.parse(body || '{}')) } catch { reject(new Error('Invalid JSON body')) } })
  req.on('error', reject)
})

function inferProfile(goal, answers = {}) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) answers = {}
  const text = `${goal} ${Object.values(answers).join(' ')}`.toLowerCase()
  const incomeMatch = text.match(/(?:₹|rs\.?\s?|inr\s?)([\d,]+(?:\.\d+)?)|income(?:\s+(?:is|of))?\s*(?:₹|rs\.?\s*)?([\d,]+)/i)
  const answerIncome = String(answers.annual_family_income || '').replace(/[₹,\s]/g, '')
  const parsedAnswerIncome = answerIncome ? Number(answerIncome) : null
  const income = Number.isFinite(parsedAnswerIncome) ? parsedAnswerIncome : incomeMatch ? Number((incomeMatch[1] || incomeMatch[2]).replaceAll(',', '')) : null
  const state = answers.state || (text.includes('madhya pradesh') || text.includes('mp ') ? 'Madhya Pradesh' : null)
  const course = /b\.?\s?tech|bachelor of technology/.test(text) ? 'BTech' : /engineering/.test(text) ? 'Engineering' : null
  const year = /first[- ]year|1st year/.test(text) ? '1st year' : /second[- ]year|2nd year/.test(text) ? '2nd year' : null
  const category = ['obc', 'sc', 'st', 'general', 'ews'].find(value => new RegExp(`\\b${value}\\b`, 'i').test(text)) || null
  return { goal: goal.slice(0, 2000), state, course: answers.course || course, year: answers.year || year, category: answers.category || category, annual_family_income: income, preferred_language: answers.preferred_language || (/[\u0900-\u097f]/.test(goal) ? 'hi' : 'en'), ...answers, annual_family_income: income }
}

function missingQuestions(profile) {
  const missing = []
  if (!profile.state) missing.push({ key: 'state', question: 'Which state are you currently studying in?', choices: ['Madhya Pradesh', 'Another Indian state'] })
  if (!profile.course) missing.push({ key: 'course', question: 'What course and year are you studying?', choices: ['BTech, 1st year', 'Another course or year'] })
  if (profile.annual_family_income == null) missing.push({ key: 'income', question: 'What is your approximate annual family income? You can skip this for now.' })
  return missing.slice(0, 2)
}

function checkEligibility(profile, benefit) {
  const matchedCriteria = []
  const missingInformation = []
  if (profile.state) matchedCriteria.push(`Location noted: ${profile.state}; this portal lists India-wide information.`)
  else missingInformation.push('Study state')
  if (profile.course) matchedCriteria.push(`Course noted: ${profile.course}.`)
  else missingInformation.push('Course and year')
  if (profile.annual_family_income != null) matchedCriteria.push('Income shared for scheme-specific comparison; this portal has no single income threshold.')
  else missingInformation.push('Annual family income (optional until a specific scheme is selected)')
  if (profile.category) matchedCriteria.push(`Category shared: ${profile.category}; check individual scheme rules.`)
  const status = 'cannot_determine'
  return { status, confidence: missingInformation.length ? 0.42 : 0.58, matchedCriteria, missingInformation, failedCriteria: [], explanation: 'This is a discovery portal, not one benefit with a universal eligibility rule. The official scheme details must be checked before drawing an eligibility conclusion.', benefitId: benefit.id }
}

function rateLimited(req) {
  const now = Date.now()
  const key = req.socket.remoteAddress || 'unknown'
  const bucket = rateBuckets.get(key) || { start: now, count: 0 }
  if (now - bucket.start > 60_000) { bucket.start = now; bucket.count = 0 }
  bucket.count += 1
  rateBuckets.set(key, bucket)
  if (rateBuckets.size > 2000) for (const [address, value] of rateBuckets) if (now - value.start > 120_000) rateBuckets.delete(address)
  return bucket.count > 40
}

export async function handleRequest(req, res) {
  const corsAllowed = applyCors(req, res)
  if (req.method === 'OPTIONS') return corsAllowed ? (res.writeHead(204), res.end()) : send(res, 403, { error: 'Origin is not allowed.' })
  if (!corsAllowed) return send(res, 403, { error: 'Origin is not allowed.' })
  try {
    const url = new URL(req.url, 'http://localhost')
    if (url.pathname.startsWith('/api/') && rateLimited(req)) return send(res, 429, { error: 'Too many requests. Please wait a minute and try again.', code: 'RATE_LIMITED' })
    if (req.method === 'GET' && url.pathname === '/') return send(res, 200, {
      name: 'SAHAYAK AI API',
      status: 'ok',
      message: 'API routes use the /api prefix.',
      health: '/api/health',
      routes: ['GET /api/health', 'GET /api/config', 'POST /api/search', 'GET /api/search/:id', 'GET /api/search/:id/sources', 'POST /api/chat/:conversationId/message', 'GET /api/benefits', 'POST /api/agent/upload'],
    })
    if (req.method === 'GET' && url.pathname === '/api/health') return send(res, 200, { ok: true, service: 'sahayak-api', port: Number(process.env.PORT || 3001), providers: configurationStatus() })
    if (req.method === 'GET' && url.pathname === '/api/config') return send(res, 200, configurationStatus())
    if (req.method === 'POST' && url.pathname === '/api/search') {
      const body = await readBody(req, 20_000)
      const question = typeof body.question === 'string' ? body.question.trim() : ''
      if (!question || question.length > 1200) return send(res, 400, { error: 'Question must contain 1–1200 characters.' })
      if (body.profile != null && (typeof body.profile !== 'object' || Array.isArray(body.profile))) return send(res, 400, { error: 'Profile must be an object.' })
      const result = await runResearch({ question, profile: body.profile || {}, page: body.page || 0 })
      const status = result.status === 'configuration_required' ? 503 : result.status === 'search_failed' ? 502 : 200
      return send(res, status, result)
    }
    const searchSourcesMatch = url.pathname.match(/^\/api\/search\/([\w-]+)\/sources$/)
    if (req.method === 'GET' && searchSourcesMatch) {
      const result = getSearch(searchSourcesMatch[1])
      return result ? send(res, 200, { searchId: result.id, sources: result.sources }) : send(res, 404, { error: 'Search session not found.' })
    }
    const searchMatch = url.pathname.match(/^\/api\/search\/([\w-]+)$/)
    if (req.method === 'GET' && searchMatch) {
      const result = getSearch(searchMatch[1])
      return result ? send(res, 200, result) : send(res, 404, { error: 'Search session not found.' })
    }
    const chatMessageMatch = url.pathname.match(/^\/api\/chat\/([\w-]+)\/message$/)
    if (req.method === 'POST' && chatMessageMatch) {
      const body = await readBody(req, 10_000)
      const message = typeof body.message === 'string' ? body.message.trim() : ''
      if (!message || message.length > 1200) return send(res, 400, { error: 'Message must contain 1–1200 characters.' })
      if (!getConversation(chatMessageMatch[1])) return send(res, 404, { error: 'Conversation not found.' })
      try { return send(res, 200, await answerFollowUp(chatMessageMatch[1], message)) }
      catch (error) { return send(res, error.code === 'GEMINI_NOT_CONFIGURED' ? 503 : 502, { error: error.message, code: error.code || 'CHAT_FAILED' }) }
    }
    if (req.method === 'GET' && url.pathname === '/api/benefits') return send(res, 200, { benefits, dataMode: 'curated_demo_index' })
    const benefitMatch = url.pathname.match(/^\/api\/benefits\/([\w-]+)$/)
    if (req.method === 'GET' && benefitMatch) {
      const benefit = benefits.find(item => item.id === benefitMatch[1])
      return benefit ? send(res, 200, benefit) : send(res, 404, { error: 'Benefit record not found.' })
    }
    if (req.method === 'POST' && url.pathname === '/api/agent/start') {
      const body = await readBody(req)
      if (typeof body.goal !== 'string' || !body.goal.trim() || body.goal.length > 2000) return send(res, 400, { error: 'Provide a goal of 1–2000 characters.' })
      const session = await runResearch({ question: body.goal.trim(), profile: body.answers || {} })
      const id = session.id
      sessions.set(id, session)
      return send(res, 200, session)
    }
    const messageMatch = url.pathname.match(/^\/api\/agent\/session\/([\w-]+)\/message$/)
    if (req.method === 'POST' && messageMatch) {
      const prior = sessions.get(messageMatch[1])
      if (!prior) return send(res, 404, { error: 'Session not found.' })
      const body = await readBody(req)
      if (typeof body.message !== 'string' || !body.message.trim() || body.message.length > 1200) return send(res, 400, { error: 'Message must contain 1–1200 characters.' })
      if (!prior.conversationId) return send(res, 409, { error: 'This search has no active research conversation. Start a new search.' })
      try { return send(res, 200, await answerFollowUp(prior.conversationId, body.message.trim())) }
      catch (error) { return send(res, error.code === 'GEMINI_NOT_CONFIGURED' ? 503 : 502, { error: error.message, code: error.code || 'CHAT_FAILED' }) }
    }
    const sessionMatch = url.pathname.match(/^\/api\/agent\/session\/([\w-]+)$/)
    if (req.method === 'GET' && sessionMatch) return sessions.has(sessionMatch[1]) ? send(res, 200, sessions.get(sessionMatch[1])) : send(res, 404, { error: 'Session not found.' })
    if (req.method === 'POST' && url.pathname === '/api/eligibility/check') {
      const body = await readBody(req)
      const benefit = benefits.find(item => item.id === body.benefitId)
      if (!benefit) return send(res, 404, { error: 'Benefit record not found.' })
      return send(res, 200, checkEligibility(body.profile || {}, benefit))
    }
    if (req.method === 'POST' && url.pathname === '/api/agent/upload') {
      const body = await readBody(req, maxUploadBytes * 1.5)
      if (!['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(body.mimeType)) return send(res, 415, { error: 'Supported files: PDF, PNG, JPEG, or WebP.' })
      const encoded = String(body.data || '').replace(/^data:[^,]+,/, '')
      const bytes = Buffer.from(encoded, 'base64')
      if (!bytes.length || bytes.length > maxUploadBytes) return send(res, 413, { error: 'Choose a non-empty document under 5 MB.' })
      const isPdf = body.mimeType === 'application/pdf' && bytes.subarray(0, 5).toString() === '%PDF-'
      const isImage = body.mimeType.startsWith('image/') && bytes[0] === 0xff && bytes[1] === 0xd8 || body.mimeType === 'image/png' && bytes.subarray(0, 4).toString('hex') === '89504e47' || body.mimeType === 'image/webp' && bytes.subarray(8, 12).toString() === 'WEBP'
      if (!isPdf && !isImage) return send(res, 400, { error: 'The file content does not match a supported PDF or image type.' })
      return send(res, 200, { filename: String(body.filename || 'document').slice(0, 120), status: 'received_not_analyzed', extracted: [], message: 'The file passed basic type and size checks. This demo does not retain, authenticate, OCR, or extract information from documents.', disclaimer: 'Document information is not verified. Final verification must be performed by the relevant authority.' })
    }
    send(res, 404, { error: 'API route not found.' })
  } catch (error) {
    send(res, error.message === 'Request is too large' ? 413 : 400, { error: error.message || 'Request could not be processed.' })
  }
}

const port = Number(process.env.PORT || 3001)
const server = http.createServer(handleRequest)
const isDirectExecution = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isDirectExecution) server.listen(port, () => console.log(`SAHAYAK API listening on http://localhost:${port}`))
