import { useMemo, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  CircleHelp,
  FileText,
  Globe2,
  Landmark,
  Languages,
  MapPin,
  Menu,
  Mic,
  Search,
  ShieldCheck,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react'
import { analyzeDocument, frontendOnly, runAgent, sendFollowUp } from './services/research'
import './App.css'

const copy = {
  en: {
    navHow: 'How it works',
    navImpact: 'Impact',
    navSources: 'Data sources',
    cta: 'Find help for me',
    language: 'English',
  },
  hi: {
    navHow: 'यह कैसे काम करता है',
    navImpact: 'प्रभाव',
    navSources: 'डेटा स्रोत',
    cta: 'मेरी मदद खोजें',
    language: 'हिंदी',
  },
}

const examplePrompts = [
  'I need financial help for my BTech first year',
  'Find scholarships for my family income',
  'My family income is low â€” I need education support',
]

function Logo() {
  return (
    <div className="brand" aria-label="Sahayak AI">
      <div className="brand-mark"><Sparkles size={18} fill="currentColor" /></div>
      <span>SAHAYAK <b>AI</b></span>
    </div>
  )
}

function App() {
  const [language, setLanguage] = useState('en')
  const [view, setView] = useState('home')
  const [goal, setGoal] = useState('')
  const [mobileMenu, setMobileMenu] = useState(false)
  const [session, setSession] = useState(null)
  const [showHindi, setShowHindi] = useState(false)
  const [homeQuery, setHomeQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('Education & scholarships')
  const [profile, setProfile] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('sahayak-profile') || '{}') } catch { return {} }
  })
  const t = copy[language]

  const openAgent = () => {
    setView(frontendOnly ? 'sources' : 'agent')
    setMobileMenu(false)
  }

  const submitGoal = (text = goal) => {
    if (!text.trim()) return
    setGoal(text)
    setView('agent')
  }

  const runAgentWorkflow = async (text = goal, answers = {}) => {
    setSession({ status: 'running', steps: [{ id: 'request-in-flight', name: 'Sending your research request', status: 'pending', tool: 'SAHAYAK API', detail: 'Waiting for live search and source analysis to respond.' }], result: null })
    try {
      const result = await runAgent(text, { ...profile, ...answers })
      const steps = result.steps || []
      if (!steps.length) { setSession({ status: result.status || 'complete', steps, result }); return }
      steps.forEach((item, index) => setTimeout(() => setSession({ status: index === steps.length - 1 ? (result.status || 'complete') : 'running', steps: steps.slice(0, index + 1), result: index === steps.length - 1 ? result : null }), 250 + index * 240))
    } catch (error) {
      const failure = error.data || { status: 'error', error: error.message, disclaimer: error.message, sources: [], answer: null }
      setSession({ status: 'error', steps: error.steps || failure.steps || [], result: { ...failure, error: error.message || failure.error } })
    }
  }
  const startResearch = (text = homeQuery) => {
    const query = text.trim()
    if (!query) return
    setGoal(query)
    setMobileMenu(false)
    setView('agent')
    runAgentWorkflow(query, { ...profile, topic: selectedCategory, preferred_language: language })
  }

  const askAI = () => {
    if (!homeQuery.trim()) return
    setGoal(homeQuery.trim())
    setSession(null)
    setView('agent')
  }

  const currentNav = useMemo(() => view, [view])

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand-button" onClick={() => setView('home')}><Logo /></button>
        <nav className={mobileMenu ? 'nav-links open' : 'nav-links'} aria-label="Main navigation">
          <button onClick={() => document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' })}>{t.navHow}</button>
          <button onClick={() => setView('impact')}>{t.navImpact}</button>
          <button onClick={() => setView('sources')}>{t.navSources}</button>
        </nav>
        <div className="nav-actions">
          <button className="language-button" onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}>
            <Languages size={16} /> {language === 'en' ? 'EN | हिंदी' : 'हिंदी | EN'}
          </button>
          {!frontendOnly && <button className="profile-button" aria-label="User profile" onClick={() => setView('profile')}><UserRound size={18} /></button>}
          <button className="menu-button" aria-label="Menu" onClick={() => setMobileMenu(!mobileMenu)}>
            {mobileMenu ? <X size={21} /> : <Menu size={21} />}
          </button>
        </div>
      </header>

      {view === 'home' && (
        <main>
          <section className="hero-section">
            <div className="hero-copy">
              <div className="eyebrow"><span className="eyebrow-dot" /> Social-good information, grounded in sources</div>
              <h1>{language === 'en' ? <>Find the right help.<br /><span>Know what to do next.</span></> : <>à¤†à¤ªà¤•à¥€ à¤¸à¥à¤¥à¤¿à¤¤à¤¿à¥¤<br /><span>à¤†à¤ªà¤•à¤¾ à¤…à¤—à¤²à¤¾ à¤•à¤¦à¤®à¥¤</span></>}</h1>
              <p>{frontendOnly ? (
                language === 'en' ? 'Explore official resources for education support and scholarships.' : 'शिक्षा सहायता और छात्रवृत्ति के आधिकारिक स्रोत देखें।'
              ) : language === 'en'
                ? 'Tell us what you need. Weâ€™ll help you understand what may apply to your situation and what to do next.'
                : 'à¤…à¤ªà¤¨à¥€ à¤œà¤°à¥‚à¤°à¤¤ à¤¬à¤¤à¤¾à¤à¤‚à¥¤ à¤¹à¤® à¤†à¤ªà¤•à¥€ à¤¸à¥à¤¥à¤¿à¤¤à¤¿ à¤•à¥‡ à¤…à¤¨à¥à¤°à¥‚à¤ª à¤¸à¤¹à¤¾à¤¯à¤¤à¤¾ à¤”à¤° à¤…à¤—à¤²à¥‡ à¤¸à¥à¤ªà¤·à¥à¤Ÿ à¤•à¤¦à¤® à¤¸à¤®à¤à¤¨à¥‡ à¤®à¥‡à¤‚ à¤®à¤¦à¤¦ à¤•à¤°à¥‡à¤‚à¤—à¥‡à¥¤'}</p>
              {frontendOnly ? (
                <p className="coverage-note"><ShieldCheck size={14} /> Live search, AI chat, and document checks are not available on this site. You can still browse official sources.</p>
              ) : (
                <>
                  <form className="home-search" onSubmit={(event) => { event.preventDefault(); startResearch() }}>
                    <label htmlFor="home-query">What do you need help with?</label>
                    <textarea id="home-query" value={homeQuery} onChange={(event) => setHomeQuery(event.target.value)} placeholder="e.g. Am I eligible for a scholarship? What support is available for farmers?" rows={2} />
                    <div className="home-search-actions">
                      <span><ShieldCheck size={14} /> Coverage and sources are shown clearly.</span>
                      <div><button type="button" className="secondary-button" onClick={askAI} disabled={!homeQuery.trim()}><Sparkles size={15} /> Ask AI</button><button type="submit" className="primary-button" disabled={!homeQuery.trim()}><Search size={15} /> Search</button></div>
                    </div>
                  </form>
                  <div className="topic-picker" aria-label="Choose an information area">
                    {['Education & scholarships', 'Farming & agriculture', 'Healthcare access', 'Accessibility', 'Disaster response', 'Civic services'].map((topic) => <button type="button" key={topic} className={selectedCategory === topic ? 'active' : ''} onClick={() => setSelectedCategory(topic)}>{topic}</button>)}
                  </div>
                  <p className="coverage-note"><ShieldCheck size={14} /> Live web search is available when the backend search provider is configured. Results are snippets; open sources to verify current details.</p>
                </>
              )}
              <div className="hero-actions">
                <button className="primary-button" onClick={openAgent}>{frontendOnly ? t.navSources : t.cta} <ArrowRight size={18} /></button>
                <button className="secondary-button" onClick={() => document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' })}>
                  <CircleHelp size={18} /> {language === 'en' ? 'See how it works' : 'à¤œà¤¾à¤¨à¥‡à¤‚ à¤•à¥ˆà¤¸à¥‡ à¤•à¤¾à¤® à¤•à¤°à¤¤à¤¾ à¤¹à¥ˆ'}
                </button>
              </div>
              <div className="trust-row">
                <span><ShieldCheck size={16} /> Trusted source-first approach</span>
                <span><Languages size={16} /> English / à¤¹à¤¿à¤‚à¤¦à¥€</span>
              </div>
            </div>

            <div className="hero-visual" aria-label="Example personalized assistance report">
              <div className="visual-grid" />
              <div className="floating-card profile-card">
                <div className="mini-avatar">RM</div>
                <div>
                  <strong>Your profile</strong>
                  <span><MapPin size={12} /> Madhya Pradesh</span>
                </div>
                <Check className="mini-check" size={16} />
              </div>
              <div className="report-card">
                <div className="report-head">
                  <div>
                    <span className="overline">PERSONALIZED REPORT</span>
                    <h3>Explore official sources</h3>
                  </div>
                  <div className="report-badge"><Sparkles size={13} /> Source index</div>
                </div>
                <div className="match-card">
                  <div className="match-status likely">Official portal</div>
                  <div className="match-content">
                    <div className="match-icon green"><Landmark size={19} /></div>
                    <div>
                      <h4>National Scholarship Portal</h4>
                      <p>Education support Â· Central government</p>
                      <div className="match-meta"><span>Income criteria</span><span>Student status</span></div>
                    </div>
                    <ChevronRight size={18} />
                  </div>
                </div>
                <div className="match-card muted">
                  <div className="match-status verify">Needs verification</div>
                  <div className="match-content">
                    <div className="match-icon amber"><BookOpen size={19} /></div>
                    <div>
                      <h4>AICTE student resources</h4>
                      <p>Check current scheme notices</p>
                    </div>
                    <ChevronRight size={18} />
                  </div>
                </div>
              </div>
              <div className="floating-card ai-card">
                <div className="ai-pulse"><Sparkles size={14} /></div>
                <div>
                  <strong>SAHAYAK agent</strong>
                  <span>Searching trusted sources...</span>
                </div>
              </div>
            </div>
          </section>

          <section className="how-section" id="how">
            <div className="section-heading">
              <span>HOW IT WORKS</span>
              <h2>From uncertainty to a clear next step</h2>
            </div>
            <div className="how-grid">
              {[
                { n: '01', icon: <MessageIcon />, title: 'Tell us your situation', text: 'Describe your need in your own words â€” English or Hindi.' },
                { n: '02', icon: <Search size={22} />, title: 'We understand what is missing', text: 'The agent asks only for information needed to continue.' },
                { n: '03', icon: <Globe2 size={22} />, title: 'We compare trusted sources', text: 'Results are matched against structured, verified guidance.' },
                { n: '04', icon: <FileText size={22} />, title: 'You get a practical action plan', text: 'Know what to prepare, verify, and do next.' },
              ].map((item) => (
                <article className="how-card" key={item.n}>
                  <div className="how-card-top"><span>{item.n}</span><div className="how-icon">{item.icon}</div></div>
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="coverage-strip">
            <div><strong>India</strong><span>Initial geographic coverage</span></div>
            <div><strong>Education</strong><span>Students & families</span></div>
            <div><strong>2 languages</strong><span>English & Hindi</span></div>
            <div><strong>Source-first</strong><span>Official links shown</span></div>
          </section>
        </main>
      )}

      {!frontendOnly && view === 'agent' && (
        <AgentView
          goal={goal}
          submitGoal={submitGoal}
          session={session}
          runAgent={runAgentWorkflow}
          language={language}
          setView={setView}
          showHindi={showHindi}
          setShowHindi={setShowHindi}
          profile={profile}
        />
      )}

      {view === 'impact' && <ImpactView setView={setView} />}
      {view === 'sources' && <SourcesView setView={setView} />}
      {!frontendOnly && view === 'profile' && <ProfileView setView={setView} profile={profile} onSave={(next) => { setProfile(next); sessionStorage.setItem('sahayak-profile', JSON.stringify(next)) }} />}

      {currentNav === 'home' && (
        <footer>
          <Logo />
          <p>A source-first personal benefits navigator for education assistance.</p>
          <button onClick={openAgent}>{frontendOnly ? t.navSources : 'Start an assistance request'} <ArrowRight size={14} /></button>
        </footer>
      )}
    </div>
  )
}

function MessageIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z" />
      <path d="M8 9h8M8 13h5" />
    </svg>
  )
}

function AgentView({ goal, submitGoal, session, runAgent, language, setView, showHindi, setShowHindi, profile }) {
  const [hasSubmitted, setHasSubmitted] = useState(Boolean(goal))
  const [input, setInput] = useState(goal)
  const [answers, setAnswers] = useState(profile)
  const [uploadStatus, setUploadStatus] = useState('')
  const speechAvailable = typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)
  const startVoiceInput = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognition) return
    const recognition = new SpeechRecognition()
    recognition.lang = language === 'hi' ? 'hi-IN' : 'en-IN'
    recognition.onresult = (event) => setInput(event.results[0][0].transcript)
    recognition.start()
  }
  const start = () => {
    submitGoal(input)
    setHasSubmitted(true)
  }

  const result = session?.result

  return (
    <main className="agent-page">
      <div className="agent-main">
        <div className="agent-heading">
          <button className="back-link" onClick={() => setView('home')}><X size={16} /> Close</button>
          <span className="demo-label">RESEARCH WORKFLOW</span>
        </div>
        {!hasSubmitted ? (
          <section className="goal-panel">
            <div className="goal-icon"><Sparkles size={24} /></div>
            <h1>{language === 'en' ? 'What help are you looking for?' : 'à¤†à¤ª à¤•à¤¿à¤¸ à¤¤à¤°à¤¹ à¤•à¥€ à¤®à¤¦à¤¦ à¤šà¤¾à¤¹à¤¤à¥‡ à¤¹à¥ˆà¤‚?'}</h1>
            <p>{language === 'en' ? 'Describe your situation in simple words.' : 'à¤…à¤ªà¤¨à¥€ à¤¸à¥à¤¥à¤¿à¤¤à¤¿ à¤•à¥‹ à¤¸à¤°à¤² à¤¶à¤¬à¥à¤¦à¥‹à¤‚ à¤®à¥‡à¤‚ à¤¬à¤¤à¤¾à¤à¤‚à¥¤'}</p>
            <div className="goal-input-wrap">
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder={language === 'en' ? 'For example, I need financial help for my first-year BTech studies...' : 'à¤‰à¤¦à¤¾à¤¹à¤°à¤£: à¤®à¥à¤à¥‡ BTech à¤•à¥‡ à¤ªà¤¹à¤²à¥‡ à¤µà¤°à¥à¤· à¤•à¥€ à¤ªà¤¢à¤¼à¤¾à¤ˆ à¤•à¥‡ à¤²à¤¿à¤ à¤†à¤°à¥à¤¥à¤¿à¤• à¤®à¤¦à¤¦ à¤šà¤¾à¤¹à¤¿à¤...'}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    start()
                  }
                }}
              />
              <div className="input-footer">
                <button className="mic-button" aria-label="Voice input" title={speechAvailable ? 'Speak your request' : 'Voice input is not supported in this browser'} disabled={!speechAvailable} onClick={startVoiceInput}><Mic size={17} /></button>
                <button className="send-button" onClick={start} disabled={!input.trim()}><ArrowRight size={18} /></button>
              </div>
            </div>
            <div className="suggestions">
              <span>{language === 'en' ? 'Try an example' : 'à¤‰à¤¦à¤¾à¤¹à¤°à¤£ à¤†à¤œà¤¼à¤®à¤¾à¤à¤‚'}</span>
              {examplePrompts.map((prompt) => (
                <button key={prompt} onClick={() => setInput(prompt)}>{prompt}</button>
              ))}
            </div>
          </section>
        ) : (
          <section className="conversation">
            <div className="conversation-head">
              <div>
                <span className="overline">ASSISTANCE REQUEST</span>
                <h1>{language === 'en' ? "Let's understand your situation" : 'आपकी स्थिति समझते हैं'}</h1>
              </div>
              {result && <button className="language-toggle" onClick={() => setShowHindi(!showHindi)}><Languages size={15} /> {showHindi ? 'English' : 'à¤¹à¤¿à¤‚à¤¦à¥€'}</button>}
            </div>

            <div className="user-message">
              <div className="mini-avatar">YOU</div>
              <div><span>You</span><p>{goal}</p></div>
            </div>

            {session?.status === 'running' && !result && <div className="research-loading" role="status" aria-live="polite"><span className="research-spinner" /><div><strong>Research is in progress</strong><p>The backend is searching and preparing a source-grounded reply. Sources and progress will appear when the request finishes.</p></div></div>}

            {!session && (
              <>
                <div className="agent-message">
                  <div className="ai-avatar"><Sparkles size={16} /></div>
                  <div>
                    <span>SAHAYAK AI</span>
                    <p>I found a few details in your request. Before searching, Iâ€™ll verify the state and course year.</p>
                    <div className="question-card">
                      <label>Which state are you currently studying in?</label>
                      <div className="choice-row">
                        {['Madhya Pradesh', 'Another Indian state'].map((choice) => <button className={answers.state === choice ? 'selected' : ''} onClick={() => setAnswers((current) => ({ ...current, state: choice }))} key={choice}>{choice}</button>)}
                      </div>
                    </div>
                  </div>
                </div>
                {session?.missingQuestions?.length > 0 && <p className="question-hint">Weâ€™ll ask only the details that are still missing after this check.</p>}
                <button className="primary-button compact" onClick={() => runAgent(goal, answers)}>Continue with these details <ArrowRight size={17} /></button>
              </>
            )}

            {result && <ResearchResults result={result} showHindi={showHindi} answers={answers} onAnswer={(key, value) => setAnswers((current) => ({ ...current, [key]: value }))} onContinue={() => runAgent(goal, answers)} uploadStatus={uploadStatus} onUpload={async (file) => {
              setUploadStatus('Checking fileâ€¦')
              try { const response = await analyzeDocument(file); setUploadStatus(response.message) }
              catch (error) { setUploadStatus(error.message) }
            }} />}
          </section>
        )}
      </div>

      <AgentActivity session={session} />
    </main>
  )
}

function AgentActivity({ session }) {
  const defaultSteps = [
    { name: 'Understanding your situation', status: 'pending', tool: null, detail: 'Waiting to begin' },
    { name: 'Creating a plan', status: 'pending', tool: null, detail: 'Profile and missing information' },
    { name: 'Searching trusted sources', status: 'pending', tool: 'SerpAPI', detail: 'Live search results, when configured' },
    { name: 'Analyzing source evidence', status: 'pending', tool: 'Gemini', detail: 'Citations are checked against retrieved source IDs' },
    { name: 'Preparing next steps', status: 'pending', tool: 'ActionPlan', detail: 'General guidance; verify with the source' },
  ]
  const steps = session?.steps?.length ? session.steps : defaultSteps

  return (
    <aside className="agent-activity">
      <div className="activity-head">
        <div><div className="activity-orb"><Sparkles size={15} /></div><strong>Agent Activity</strong></div>
        <span className={session?.status === 'running' ? 'live' : ''}>{session?.status === 'running' ? 'Working' : session?.result ? 'Updated' : 'Ready'}</span>
      </div>
      <div className="activity-list">
        {steps.map((step, index) => (
          <div className={`activity-step ${step.status}`} key={`${step.name}-${index}`}>
            <div className="activity-timeline">
              <div className="step-dot">{step.status === 'completed' ? <Check size={12} /> : index + 1}</div>
              {index < steps.length - 1 && <div className="step-line" />}
            </div>
            <div className="step-content">
              <strong>{step.name}</strong>
              {step.tool && <span className="tool-name">{step.tool}</span>}
              <p>{step.detail}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="privacy-note"><ShieldCheck size={16} /><div><strong>Privacy note</strong><p>Search history is kept in server memory only and clears when the backend restarts.</p></div></div>
    </aside>
  )
}

function ResearchResults({ result, uploadStatus, onUpload }) {
  const [checked, setChecked] = useState([])
  const [message, setMessage] = useState('')
  const [history, setHistory] = useState([])
  const [chatBusy, setChatBusy] = useState(false)
  const [chatError, setChatError] = useState('')
  const sources = result.sources || []
  const answer = result.answer
  const cite = (ids = []) => ids.map((id) => {
    const source = sources.find((item) => item.id === id)
    return source ? <a className="citation-chip" href={source.url} target="_blank" rel="noreferrer" key={id}>{id}</a> : null
  })
  const submitMessage = async (event) => {
    event.preventDefault()
    const text = message.trim()
    if (!text || !result.conversationId) return
    setChatBusy(true)
    setChatError('')
    setHistory((items) => [...items, { role: 'user', content: text }])
    setMessage('')
    try {
      const response = await sendFollowUp(result.conversationId, text)
      setHistory((items) => [...items, { role: 'assistant', content: response.reply.summary, citations: response.reply.summarySourceIds }])
    } catch (error) { setChatError(error.message) }
    finally { setChatBusy(false) }
  }
  const toggleAction = (text) => setChecked((items) => items.includes(text) ? items.filter((item) => item !== text) : [...items, text])

  return (
    <section className="results research-results">
      <div className="result-banner"><span className="result-icon"><Sparkles size={17} /></span><div><strong>{result.status === 'complete' ? 'Research report' : result.status === 'sources_only' ? 'Sources found Â· analysis unavailable' : result.status === 'configuration_required' ? 'Search setup required' : result.status === 'emergency_guidance' ? 'Immediate safety guidance' : result.status === 'error' ? 'Research could not be completed' : 'Research results'}</strong><p>{result.question || 'Your research request'}</p></div><span className="source-count">{sources.length} sources</span></div>
      <section className="engine-activity" aria-label="Search engine activity">
        <div className="engine-activity-heading"><strong>Search engines</strong><span>{result.searchEngines?.length ? `Ran: ${result.searchEngines.map((engine) => engine.replaceAll('_', ' ')).join(' · ')}` : result.engineActivity?.length ? `Ready: ${result.engineActivity.map((item) => item.engine.replaceAll('_', ' ')).join(' · ')}` : 'No engine ran'}</span></div>
        {result.engineActivity?.length > 0 && <div className="engine-activity-list">{result.engineActivity.map((item, index) => <div className={`engine-activity-item ${item.status}`} key={`${item.engine}-${index}`}><div><b>{item.engine.replaceAll('_', ' ')}</b><span>{item.purpose}</span></div><small>{item.status === 'completed' ? `${item.resultCount} results${item.cacheHit ? ' · cached' : ''}` : item.status === 'not_run' ? 'Waiting · configure backend/.env' : item.error}</small></div>)}</div>}
      </section>
      {result.disclaimer && <div className="data-mode-note"><ShieldCheck size={15} /><span>{result.disclaimer}</span></div>}
      {result.errors?.length > 0 && <div className="research-error"><strong>Provider status</strong>{result.errors.map((item, index) => <p key={`${item.code}-${index}`}>{item.provider}: {item.message}</p>)}</div>}

      {answer && <article className="answer-card"><div className="answer-heading"><span className="overline">{answer.kind === 'source_excerpts' ? 'LIVE SEARCH EXCERPTS · AI SUMMARY UNAVAILABLE' : 'EVIDENCE-BASED SUMMARY'}</span><span className="answer-language">{result.language === 'hi' ? 'Hindi' : 'English'}</span></div><p className="answer-summary">{answer.summary || 'No supported summary was returned.'} {cite(answer.summarySourceIds)}</p>
        {answer.safetyNote && <div className="research-warning"><ShieldCheck size={16} />{answer.safetyNote}</div>}
        {answer.keyFindings?.length > 0 && <div className="finding-list"><h3>{answer.kind === 'source_excerpts' ? 'Search result excerpts' : 'Key findings'}</h3>{answer.keyFindings.map((finding, index) => <article className="finding-row" key={`${finding.claim}-${index}`}><p>{finding.claim}</p><div>{cite(finding.sourceIds)}<span className={`confidence-tag ${finding.confidence}`}>{answer.kind === 'source_excerpts' ? 'Source excerpt' : `${finding.confidence} confidence`}</span></div></article>)}</div>}
        {answer.contradictions?.length > 0 && <div className="conflict-card"><strong>Sources may disagree</strong>{answer.contradictions.map((item, index) => <p key={index}>{item.description} {cite(item.sourceIds)}</p>)}<small>Review the linked pages; this summary does not resolve conflicts automatically.</small></div>}
        {answer.missingInformation?.length > 0 && <div className="missing-info-card"><strong>Details that may change the answer</strong><ul>{answer.missingInformation.map((item) => <li key={item}>{item}</li>)}</ul></div>}
      </article>}

      {result.comparison && <details className="comparison-card"><summary>Independent model comparison Â· OpenAI review used</summary><p>{result.comparison.note}</p><p>Exact shared findings: {result.comparison.exactSharedFindings} Â· Shared source IDs: {result.comparison.sourceEvidenceIdsShared?.join(', ') || 'none'}</p>{result.comparison.primaryOnly?.length > 0 && <div><strong>Gemini-only findings</strong><ul>{result.comparison.primaryOnly.map((item) => <li key={item}>{item}</li>)}</ul></div>}{result.comparison.independentOnly?.length > 0 && <div><strong>OpenAI-only findings</strong><ul>{result.comparison.independentOnly.map((item) => <li key={item}>{item}</li>)}</ul></div>}</details>}

      {answer?.actionPlan?.length > 0 && <div className="action-card research-action-card"><span className="overline">WHAT SHOULD I DO NEXT?</span><h2>Suggested next steps</h2>{answer.actionPlan.map((item, index) => <label className={checked.includes(item.text) ? 'action-item checked' : 'action-item'} key={`${item.text}-${index}`}><input type="checkbox" checked={checked.includes(item.text)} onChange={() => toggleAction(item.text)} /><span className="custom-check">{checked.includes(item.text) && <Check size={12} />}</span><span>{index + 1}. {item.text} {cite(item.sourceIds)}</span></label>)}</div>}

      <div className="research-sources-head"><div><span className="overline">SOURCE EXPLORER</span><h2>Evidence collected from the web</h2></div><span>Ranking signals are not proof of accuracy.</span></div>
      {sources.length === 0 ? <div className="research-empty"><div className="activity-orb"><CircleHelp size={18} /></div><div><strong>No source results to show</strong><p>{result.disclaimer || 'No live sources were retrieved for this request.'}</p></div></div> : <div className="research-source-list">{sources.map((source) => <article className="research-source-card" key={source.id}><div className="research-source-top"><span className="source-id">{source.id}</span><div><h3><a href={source.url} target="_blank" rel="noreferrer">{source.title}</a></h3><span>{source.source} Â· {source.domain}</span></div><span className="rank-score">Rank {source.ranking.score}</span></div><p>{source.snippet || 'No snippet was returned; open the source to review it.'}</p><div className="source-quality"><span>{source.category}</span>{source.searchEngines?.map((engine) => <span key={engine}>Via {engine.replaceAll('_', ' ')}</span>)}<span>Relevance {source.ranking.relevance}</span><span>Authority signal {source.ranking.authority}</span><span>Freshness {source.ranking.freshness}</span><span>{source.date ? `Search date ${source.date}` : 'No publication date returned'}</span></div><a className="source-open" href={source.url} target="_blank" rel="noreferrer">Open source <ArrowRight size={14} /></a></article>)}</div>}

      {answer?.relatedQuestions?.length > 0 && <div className="related-questions"><strong>Related questions</strong>{answer.relatedQuestions.map((question) => <button key={question} onClick={() => setMessage(question)}>{question} <ChevronRight size={14} /></button>)}</div>}
      {result.status === 'complete' && result.conversationId && <section className="followup-panel"><div className="conversation-head"><div><span className="overline">FOLLOW-UP CHAT</span><h2>Ask about these sources</h2></div></div>{history.map((item, index) => <div className={`followup-message ${item.role}`} key={`${item.role}-${index}`}><strong>{item.role === 'user' ? 'You' : 'SAHAYAK'}</strong><p>{item.content} {cite(item.citations)}</p></div>)}{chatError && <p className="research-error">{chatError}</p>}<form className="followup-form" onSubmit={submitMessage}><input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Ask for a simpler explanation, more detail, or next steps..." maxLength={1200} /><button className="primary-button" disabled={!message.trim() || chatBusy}>{chatBusy ? 'Workingâ€¦' : 'Ask'} <ArrowRight size={15} /></button></form></section>}

      <aside className="documents-card research-documents"><h3>Document check</h3><label className="upload-button">Upload a document <ArrowRight size={14} /><input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" onChange={(event) => event.target.files?.[0] && onUpload(event.target.files[0])} /></label>{uploadStatus && <p className="upload-status" role="status">{uploadStatus}</p>}<p className="upload-disclaimer">File checks only; this demo does not retain, extract, or verify documents.</p></aside>
      <div className="disclaimer"><ShieldCheck size={18} /><p><strong>Open the original sources.</strong> Search snippets can be incomplete or stale. Confirm current information on the linked page or with the responsible authority.</p></div>
    </section>
  )
}

function ImpactView({ setView }) {
  return (
    <main className="inner-page">
      <button className="back-link" onClick={() => setView('home')}>â† Back to home</button>
      <div className="inner-heading"><span>PROJECT IMPACT</span><h1>Designed to measure what matters</h1><p>These figures are clearly labeled demonstration metrics, not verified real-world outcomes.</p></div>
      <div className="metric-grid">
        {[['1,250', 'Potential users modeled'], ['42', 'Benefits indexed'], ['6', 'Average guidance steps'], ['2', 'Languages supported']].map(([value, label]) => (
          <div className="metric-card" key={label}><strong>{value}</strong><span>{label}</span><small>Demo data</small></div>
        ))}
      </div>
      <div className="impact-section">
        <h2>Metrics to track in deployment</h2>
        {['Time saved finding relevant assistance', 'Relevant assistance identified', 'Document readiness', 'Action-plan completion', 'Successful referral or application'].map((metric) => <div className="impact-row" key={metric}><Check size={16} /><span>{metric}</span></div>)}
      </div>
    </main>
  )
}

function SourcesView({ setView }) {
  return (
    <main className="inner-page">
      <button className="back-link" onClick={() => setView('home')}>â† Back to home</button>
      <div className="inner-heading"><span>DATA COVERAGE</span><h1>Transparent about where guidance comes from</h1></div>
      <div className="source-list">
        {[
          ['National Scholarship Portal', 'Government of India scholarship discovery portal', 'https://scholarships.gov.in/'],
          ['AICTE', 'Official technical education and student scheme notices', 'https://www.aicte-india.org/'],
          ['Madhya Pradesh Government', 'State government portal for public information', 'https://mp.gov.in/'],
        ].map(([name, description, url]) => (
          <article className="source-card" key={name}><div className="source-logo"><Landmark size={20} /></div><div><h3>{name}</h3><p>{description}</p><small>Portal link Â· scheme details require current official verification</small></div><a href={url} target="_blank" rel="noreferrer">Open official site <ArrowRight size={14} /></a></article>
        ))}
      </div>
      <div className="disclaimer"><ShieldCheck size={18} /><p><strong>How to use these sources:</strong> The links here are official starting points. Open the official source and confirm current rules before applying.</p></div>
    </main>
  )
}

function ProfileView({ setView, profile, onSave }) {
  const [values, setValues] = useState({ state: '', district: '', course: '', year: '', category: '', annual_family_income: '', preferred_language: 'English', ...profile })
  const update = (key, value) => setValues((current) => ({ ...current, [key]: value }))
  return (
    <main className="inner-page profile-page">
      <button className="back-link" onClick={() => setView('home')}>â† Back to home</button>
      <div className="profile-card-page">
        <div className="profile-avatar"><UserRound size={28} /></div>
        <h1>Your assistance profile</h1>
        <p>Optional details are kept in this browser tab only and can be edited at any time.</p>
        <div className="profile-fields profile-edit-fields">
          <label><span>State</span><input value={values.state} onChange={(event) => update('state', event.target.value)} placeholder="e.g. Madhya Pradesh" /></label>
          <label><span>District (optional)</span><input value={values.district} onChange={(event) => update('district', event.target.value)} placeholder="District" /></label>
          <label><span>Course</span><input value={values.course} onChange={(event) => update('course', event.target.value)} placeholder="e.g. BTech" /></label>
          <label><span>Year of study</span><input value={values.year} onChange={(event) => update('year', event.target.value)} placeholder="e.g. 1st year" /></label>
          <label><span>Category (optional)</span><input value={values.category} onChange={(event) => update('category', event.target.value)} placeholder="Only if you choose to share" /></label>
          <label><span>Annual family income (optional)</span><input inputMode="numeric" value={values.annual_family_income} onChange={(event) => update('annual_family_income', event.target.value)} placeholder="â‚¹" /></label>
        </div>
        <div className="profile-actions"><button className="secondary-button" onClick={() => { const blank = {}; setValues({ state: '', district: '', course: '', year: '', category: '', annual_family_income: '', preferred_language: 'English' }); onSave(blank) }}>Clear profile</button><button className="primary-button" onClick={() => { onSave(values); setView('agent') }}>Save and continue <ArrowRight size={17} /></button></div>
      </div>
    </main>
  )
}

export default App

