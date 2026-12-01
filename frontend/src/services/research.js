export const frontendOnly = import.meta.env.PROD && import.meta.env.VITE_FRONTEND_ONLY === 'true'
const apiBase = frontendOnly ? '' : (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

function requireResearch() {
  if (frontendOnly) throw new Error('Live research is not available on this site.')
}

async function request(path, options = {}) {
  requireResearch()
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 110_000)
  let response
  try { response = await fetch(`${apiBase}${path}`, { ...options, signal: controller.signal }) }
  catch (cause) {
    const error = cause.name === 'AbortError'
      ? new Error('The research request timed out. The search service may be busy; try again in a moment.')
      : new Error('Could not reach the backend. Confirm that npm run dev:backend is running on port 3001.')
    error.cause = cause
    throw error
  } finally { clearTimeout(timeout) }
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(data.error || `Request failed with status ${response.status}.`)
    error.status = response.status
    error.code = data.code || data.errors?.[0]?.code
    error.steps = data.steps || []
    error.data = data
    throw error
  }
  return data
}

export function runAgent(question, profile = {}) {
  return request('/api/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question, profile }) })
}

export function sendFollowUp(conversationId, message) {
  return request(`/api/chat/${encodeURIComponent(conversationId)}/message`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message }) })
}

export async function analyzeDocument(file) {
  requireResearch()
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('Could not read this file.'))
    reader.readAsDataURL(file)
  })
  return request('/api/agent/upload', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ filename: file.name, mimeType: file.type, data }) })
}
