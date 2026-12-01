# SAHAYAK AI

SAHAYAK AI is a source-first research assistant for discovering public services and social-good information. It routes questions to SerpAPI Google, Google Light, Google News, Google Maps, or Google Scholar, ranks result snippets with disclosed signals, and can summarize them with Gemini. An optional OpenAI review compares supported findings. Results are not eligibility decisions, professional advice, or proof that a source page is current.

## Architecture

```mermaid
flowchart LR
  A[React question and profile] --> B[Vite /api proxy]
  B --> C[Node API]
  C --> D[Query planner]
  D --> E[Intent-routed SerpAPI engine]
  E --> F[URL filtering and source ranking]
  F --> G[Gemini evidence summary]
  G --> H[Optional OpenAI comparison]
  H --> I[Cited report and follow-up chat]
```

The API uses Node's built-in HTTP server. The frontend never receives provider keys. Locally, Vite proxies `/api` to the backend; in production, the frontend is hosted on Vercel and the API runs separately on Render. Search uses up to two engine requests per question; matching requests are cached briefly in backend memory, and SerpApi's own cache is allowed. Google News cache entries expire sooner than other engines. Search reads provider result snippets only; it does not fetch or verify full pages. AI claims are screened for source-ID validity and lexical overlap with linked source titles/snippets; this is not semantic fact verification. Source ranking is a heuristic, and a high rank is not proof of trustworthiness. Emergency wording pauses web search and gives a general direction to contact local emergency services without inventing numbers.

The router uses Google News for disaster/current-event reporting, Google Maps for nearby services when a location is available, Google Scholar for academic or scientific evidence requests, Google Light for short definition lookups, and Google for other research. It avoids a Maps request when the user has not provided a location.

## Run locally

Requires Node.js 20.19+ or 22.12+ and npm. From the repository root, install dependencies if needed:

```bash
npm install
```

Copy `backend/.env.example` to `backend/.env`, then add provider keys there. Live web results require `SERPAPI_API_KEY`; evidence summaries additionally require `GEMINI_API_KEY`. `OPENAI_API_KEY` enables an optional independent review. These keys must stay on the backend and must never be placed in `frontend/.env` or any `VITE_*` variable.

Start the API and frontend in separate terminals from the repository root:

```bash
npm run dev:backend
npm run dev:frontend
```

The frontend is at `http://localhost:5173`; the API is at `http://localhost:3001`. Vite proxies `/api` requests to the API. The API root (`/`) returns a small route index; use `/api/health` to check API health and `/api/config` to see whether providers are configured. Without provider keys the API stays running and returns a clear `configuration_required` response instead of fabricated results.

## Deploy the frontend only to Netlify

The Netlify project publishes `frontend/dist` from `main`. The Netlify configuration enables frontend-only mode: visitors can view the site and browse official sources, but live search, AI chat, and document checks are disabled. This mode does not use `VITE_API_BASE_URL` and does not affect local Vite development.

## Deploy frontend to Vercel and backend to Render

The root `vercel.json` builds and publishes only the Vite frontend from `frontend/dist`. The root `render.yaml` defines the Node API as a Render web service rooted at `backend/`, with `/api/health` as its health check.

1. In Vercel, import this repository. Set **Root Directory** to the repository root (`.`), not `frontend`. Use the checked-in install/build/output settings; remove old overrides such as `npm install --prefix=..`.
2. Deploy the frontend once to get its `*.vercel.app` domain.
3. In Render, create a new Blueprint from this repository and use `render.yaml`. Set `CORS_ORIGIN` to the exact Vercel production origin, including `https://` and no trailing slash. Enter `SERPAPI_API_KEY` and `GEMINI_API_KEY` as secrets when prompted. Add `OPENAI_API_KEY` in the Render dashboard only if you want the optional independent review.
4. After Render deploys, copy its service URL, such as `https://sahayak-ai-api.onrender.com`. In Vercel **Project Settings → Environment Variables**, set `VITE_API_BASE_URL` to that origin (no trailing slash) for Production and Preview, then redeploy the frontend. If Preview deployments should call Render too, add their exact `*.vercel.app` origins to Render's comma-separated `CORS_ORIGIN` value.
5. Verify `https://<render-service>.onrender.com/api/health`. Then open the Vercel app and submit a search.

For local development, either leave the frontend base URL blank and use the Vite proxy, or copy `frontend/.env.example` to `frontend/.env` to call `http://localhost:3001` directly. Vercel injects `VITE_API_BASE_URL` at build time; never put SerpAPI, Gemini, OpenAI, or Supabase secret keys in frontend variables. Render receives provider secrets from its environment settings; do not upload `backend/.env`.

The npm warning about `cache-dir` is separate from the failed install: it comes from an unsupported npm environment/config setting. If it persists, remove `npm_config_cache_dir` (or `NPM_CONFIG_CACHE_DIR`) from Vercel project environment variables; npm's supported setting is `cache`. The failed build was caused by `npm install --prefix=..`; the checked-in Vercel config now installs from the repository root.

Render's Free web services sleep after 15 minutes idle and can take about a minute to wake. For always-on production traffic, select a paid instance plan.

## API

- `GET /api/health` reports server and provider readiness without exposing secrets.
- `GET /api/config` reports enabled provider flags and model IDs.
- `POST /api/search` accepts `{ "question": "...", "profile": {} }` and returns a research report.
- `GET /api/search/:id` retrieves an in-memory report.
- `GET /api/search/:id/sources` retrieves its ranked sources.
- `POST /api/chat/:conversationId/message` asks a follow-up using the same source evidence.
- `GET /api/benefits` exposes the small legacy curated portal index; these records are not live search results.
- `POST /api/agent/upload` checks a PDF/image signature and size only. It does not retain, OCR, authenticate, or extract the document.

Search sessions and chat history are held in process memory and disappear on restart. A basic per-IP rate limit and origin allowlist are enabled. Configure `CORS_ORIGIN` with comma-separated exact origins when hosting the frontend separately. `VITE_API_BASE_URL` is optional for separate deployments; local development uses the Vite proxy.

The report includes `searchEngines` and `engineActivity` so the UI can display which engines ran, result counts, cache hits, and failures. Missing SerpAPI credentials return a setup response without making a search call. Gemini requests use low thinking effort for this structured extraction task. If the selected model is temporarily unavailable or times out, the backend tries the configured fallback models (default: Gemini 3.7 Flash, Gemini 3.6 Flash, then Gemini 3.5 Flash-Lite). Gemini summaries are withheld when their claims cannot be linked to supporting title/snippet text.

## Safety and limitations

- Snippets can be stale, incomplete, or misleading. Open linked pages and confirm rules with the responsible authority.
- The report cites source IDs returned with the search; this checks citation references, not whether a claim is true.
- The optional model comparison identifies agreement and differences; agreement is not verification.
- No benefit eligibility is guaranteed, no application is submitted, and no professional medical, legal, or financial advice is provided.
- Hindi support is available for search and model prompts, but existing interface translations need fluent-speaker review.
- The legacy benefit list is a discovery index, not a current scheme database.
- No authentication or persistent database is configured. Do not deploy publicly with sensitive personal information until production privacy, monitoring, and access controls are added.

## Build

```bash
npm run build
npm run lint
```

Build output is written to `frontend/dist` and is ignored by Git.
