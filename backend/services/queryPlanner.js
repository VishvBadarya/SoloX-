const categories = ['education', 'farming', 'healthcare access', 'accessibility', 'disaster response', 'civic services']

export function classifyQuestion(question) {
  const text = question.toLowerCase()
  if (/scholarship|student|school|college|university|admission|exam|education|tuition|fee/.test(text)) return 'education'
  if (/farm|farmer|crop|agri|irrigat|seed|fertili|mandi|kisan/.test(text)) return 'farming'
  if (/health|hospital|clinic|medical|medicine|doctor|ayushman|healthcare/.test(text)) return 'healthcare access'
  if (/accessibility|disabil|assistive|wheelchair|blind|deaf/.test(text)) return 'accessibility'
  if (/disaster|flood|earthquake|cyclone|relief|shelter|emergency|fire/.test(text)) return 'disaster response'
  if (/civic|certificate|ration|government service|public service|legal aid|citizen/.test(text)) return 'civic services'
  return 'general public information'
}

export function detectLanguage(text, preferred) {
  if (preferred === 'hi' || preferred === 'en') return preferred
  return /[\u0900-\u097f]/.test(text) ? 'hi' : 'en'
}

export function buildFallbackQueries(question, category, location) {
  const situated = location ? `${question} ${location}` : question
  const intent = category === 'education' ? 'official eligibility application requirements'
    : category === 'farming' ? 'official agriculture department guidance schemes'
      : category === 'healthcare access' ? 'official public health services eligibility'
        : category === 'disaster response' ? 'official emergency alerts relief guidance'
          : category === 'accessibility' ? 'official disability support services eligibility'
            : 'official government services eligibility application'
  return [situated, `${situated} site:gov.in OR site:nic.in`, `${situated} ${intent}`].slice(0, 3)
}

export function normalizePlan(plan, question, fallbackCategory, location) {
  const category = categories.includes(plan?.category) ? plan.category : fallbackCategory
  const language = plan?.language === 'hi' ? 'hi' : plan?.language === 'en' ? 'en' : detectLanguage(question)
  const safeLocation = typeof plan?.location === 'string' && plan.location.trim().length < 100 ? plan.location.trim() : location || null
  const candidateQueries = Array.isArray(plan?.queries) ? plan.queries : []
  const queries = candidateQueries.map(query => typeof query === 'string' ? query.trim().slice(0, 240) : '').filter(Boolean).slice(0, 3)
  return { category, language, location: safeLocation, intent: typeof plan?.intent === 'string' ? plan.intent.slice(0, 180) : 'Find current, reliable information', queries: queries.length ? queries : buildFallbackQueries(question, category, safeLocation) }
}
