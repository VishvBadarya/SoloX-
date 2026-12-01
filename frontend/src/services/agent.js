const localBenefits = [
  { id: 'national-scholarship-portal', name: 'National Scholarship Portal', description: 'Government of India portal for discovering participating scholarship schemes. A portal is not one benefit or an eligibility decision.', official_url: 'https://scholarships.gov.in/', source: 'National Scholarship Portal, Government of India', verification_status: 'curated demo record', last_verified: null, required_documents: ['Documents vary by scheme; consult current scheme guidelines.'], eligibility_rules: ['Individual schemes have their own rules.'], evaluation: { status: 'cannot_determine', confidence: 0.4, matchedCriteria: [], missingInformation: ['Specific scheme and its current rules'], failedCriteria: [], explanation: 'This discovery portal has no single eligibility threshold.' } },
  { id: 'aicte-student-resources', name: 'AICTE student scholarship information', description: 'AICTE publishes student support information. Check current scheme availability and rules with AICTE.', official_url: 'https://www.aicte-india.org/', source: 'All India Council for Technical Education', verification_status: 'curated demo record', last_verified: null, required_documents: ['Documents depend on the specific scheme.'], eligibility_rules: ['Eligibility depends on the specific current scheme.'], evaluation: { status: 'cannot_determine', confidence: 0.35, matchedCriteria: [], missingInformation: ['Specific scheme and its current rules'], failedCriteria: [], explanation: 'Check the official notice for current criteria.' } },
]
const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

export async function runAgent(goal, answers = {}) {
  try {
    const response = await fetch(`${apiBase}/api/agent/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal, answers }) })
    if (!response.ok) throw new Error(`Agent API returned ${response.status}`)
    const data = await response.json()
    return { ...data, matches: data.matches.map(item => ({ ...item, status: item.evaluation?.status === 'likely_eligible' ? 'likely' : 'verify', confidence: Math.round((item.evaluation?.confidence || 0) * 100), reasons: item.evaluation?.matchedCriteria || [], missing: item.evaluation?.missingInformation || [], url: item.official_url, lastVerified: item.last_verified || 'Not verified in this demo' })) }
  } catch {
    const data = runDemoAgent(goal, answers)
    return { ...data, matches: data.matches.map(item => ({ ...item, status: 'verify', confidence: Math.round((item.evaluation.confidence || 0) * 100), reasons: [], missing: item.evaluation.missingInformation, url: item.official_url, lastVerified: 'Not verified in this demo' })), dataMode: 'curated_demo_index_offline', disclaimer: 'The API is unavailable. Showing only the local curated demo index; this is not live search.' }
  }
}

export function runDemoAgent(goal, answers = {}) {
  const lower = `${goal} ${JSON.stringify(answers)}`.toLowerCase()
  const state = answers.state || (/madhya pradesh|\bmp\b/.test(lower) ? 'Madhya Pradesh' : '')
  const course = /b\.?\s?tech|engineering/.test(lower) ? 'BTech / Engineering' : ''
  const missingQuestions = []
  if (!state) missingQuestions.push({ key: 'state', question: 'Which state are you currently studying in?', choices: ['Madhya Pradesh', 'Another Indian state'] })
  if (!course) missingQuestions.push({ key: 'course', question: 'What course are you studying?', choices: ['BTech / Engineering', 'Another course'] })
  const steps = [
    { id: 'local-1', type: 'analysis', name: 'Understanding your situation', status: 'completed', detail: `Education assistance${state ? ` · ${state}` : ''}${course ? ` · ${course}` : ''}`, timestamp: new Date().toISOString() },
    { id: 'local-2', type: 'tool_call', name: 'Searching trusted sources', status: 'completed', tool: 'BenefitSearch', detail: '2 curated official discovery portals; no live search', timestamp: new Date().toISOString() },
    { id: 'local-3', type: 'tool_call', name: 'Comparing eligibility', status: 'completed', tool: 'EligibilityEngine', detail: 'Cannot determine scheme eligibility from a portal record', timestamp: new Date().toISOString() },
    { id: 'local-4', type: 'planning', name: 'Preparing next steps', status: 'completed', tool: 'ActionPlan', detail: 'General, source-first steps prepared', timestamp: new Date().toISOString() },
  ]
  return { profile: { goal, state: state || null, course: course || null, ...answers }, missingQuestions, matches: localBenefits, steps, actionPlan: ['Choose a specific scheme on the official portal and read its current guidelines', 'Check your course, institution, state, and application dates against that scheme', 'Prepare only the documents listed in the current official guidelines', 'Apply through the official portal if you meet the published criteria', 'Save your application reference number and track its status'], dataMode: 'curated_demo_index_offline' }
}

export async function analyzeDocument(file) {
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
  const response = await fetch(`${apiBase}/api/agent/upload`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ filename: file.name, mimeType: file.type, data }) })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Document could not be checked.')
  return result
}
