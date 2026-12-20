# TicketMind: AI-first customer support with human escalation

TicketMind is a multi-company support desk: each business registers, gets its own customers, agents and knowledge base,
and sees only its own data. It answers customer questions from that company's help-center documents using **RAG + LangGraph**.
When the AI is not confident, it **escalates to a human agent**: it creates a triaged ticket
(category, priority, summary and the full AI conversation) and pushes it to the agents' live queue over WebSockets.

| | |
|---|---|
| **Frontend** | React 18, Vite, Socket.IO client |
| **Backend API** | Node.js, Express 5, MySQL, Redis, Socket.IO, zod, pino |
| **AI service** | Python, FastAPI, LangGraph, LangChain, FAISS, sentence-transformers, Groq LLM |

---

## How it works

1. A business **registers its company** and picks a company code. That person becomes its first admin.
2. The admin uploads help documents (PDF) under **Knowledge base** and adds agents under **Team**.
3. The company puts its signup link (`/?company=<code>`, shown in the Team tab) on its website.
4. A customer follows the link, creates an account and asks a question.
5. The AI answers from **that company's documents** with citations, or raises a ticket for that company's agents.

## Results

Offline evaluation on 24 labelled questions (16 answerable from the docs, 8 that must go to a human,
including a prompt-injection attempt). Run with `py eval/run_eval.py`; full table in
[`ai-service/eval/report.md`](ai-service/eval/report.md).

| Metric | Value |
|---|---|
| Escalation accuracy | **100%** (24/24) |
| Escalation precision / recall | **100% / 100%** |
| Answers containing the expected fact | **94%** (15/16, strict keyword match; varies slightly between runs) |
| Latency p50 / p95 | 538 ms / 782 ms |

The evaluation caught two real bugs. The Groq model the project started with had been retired, so every
question was escalated (33% accuracy). And 1000-character chunks buried short FAQ entries. Fixing the model
and using 500-character chunks raised accuracy from 33% to 100%.

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React app]
  end
  UI -- REST + JWT --> API[Node / Express API]
  UI -- WebSocket + JWT --> API
  UI -- REST + JWT --> AI[FastAPI AI service]
  AI -- X-Internal-Key --> API
  API --> DB[(MySQL)]
  API --> R[(Redis)]
  AI --> R
  AI --> VS[(FAISS index)]
  AI --> LLM[Groq LLM]
```

**LangGraph agent** (`ai-service/main.py`):

```mermaid
flowchart TD
  C[classify] -->|asked for a human, or security incident| E[escalate]
  C --> RW[rewrite query using chat history]
  RW --> RT[retrieve top-k chunks + distance threshold]
  RT -->|nothing relevant| E
  RT --> G[generate: structured output answerable / answer / reason]
  G -->|not answerable or LLM error| E
  G --> END((answer + citations))
  E --> T[triage: category, priority, summary] --> TK[create ticket via internal API] --> END2((ticket #))
```

Key design decisions:
- **Escalation is decided server-side.** The browser only asks a question. The AI service creates the ticket
  itself through an internal, key-protected endpoint, so a customer can't skip escalation, fake a priority
  or file a ticket as someone else.
- **Structured output instead of string matching.** The LLM returns `{answerable, answer, reason}` (validated
  with Pydantic). Chunks below a similarity threshold are dropped before the LLM sees them. Any LLM failure
  defaults to a human.
- **One identity across services.** Both services verify the same JWT. Logout writes the token's `jti` to a
  Redis block list that both check, so logging out works everywhere at once.

---

## Features

**Customer**
- Chat assistant with answers grounded in the knowledge base and cited (document + page)
- Follow-up questions understood (chat memory per user in Redis, 24 h TTL)
- Automatic hand-off to a human, with the ticket thread updating live as the agent replies

**Companies**
- Self-service company registration; the person registering becomes its first admin
- Customer signup link per company (`/?company=<code>`); admins add more agents from the Team tab
- Tickets, analytics, caches, live updates and the AI's knowledge base are all scoped to one company

**Support agent (admin)**
- Live queue (Socket.IO) sorted by AI-assigned priority, with filters
- AI triage summary on every ticket, plus the full AI conversation in the thread
- Assign → in progress → resolve with reply
- Analytics: % of questions resolved by AI, escalations, open tickets, resolution time, AI latency,
  questions per day, tickets by category
- Knowledge base management: upload, replace and remove PDFs (re-indexed live)

---

## Security

| Threat | Mitigation |
|---|---|
| Cross-company access | Company id comes from the signed JWT, never the request; every query filters on it; one FAISS index per company |
| Privilege escalation via signup | Signup always creates `customer`. Admins only via company registration or an existing admin of that company |
| IDOR (reading others' tickets) | Ownership check on every ticket/message route and Socket.IO room join (404, not 403) |
| Brute force / credential stuffing | Redis rate limits: 5/email and 20/IP per 15 min on login, 5 signups/h/IP |
| User enumeration | Identical error and bcrypt timing for unknown email vs wrong password |
| Stolen token after logout | `jti` revocation list in Redis, checked by API, AI service and WebSocket handshake |
| Forged tickets / priorities | AI-only fields accepted only on the internal API with a constant-time-compared service key |
| Prompt injection | Retrieved context and question are fenced as data. The model must answer only from context. Tested in eval |
| Malicious uploads | Admin-only, `%PDF-` magic-byte check, 10 MB cap, random temp path (no path traversal), name sanitised |
| Injection / bad input | zod (Node) and Pydantic (Python) validation on every endpoint, parameterised SQL only |
| Information leakage | Central error handler (no stack traces or SQL errors), request IDs, auth headers redacted from logs |
| XSS / clickjacking | React escaping, helmet on the API |
| CORS abuse | Explicit origin allow-list on both services (no `*`) |
| Weak secrets | Servers refuse to start with secrets under 32 chars |
| Supply chain / leaked keys | Pinned dependencies and lockfiles; `.env` files are git-ignored |
| DoS via large payloads | 100 KB JSON limit, question length limits, per-user AI rate limit (20/min) |

Known trade-off: the JWT is kept in `localStorage` (simple to share between two API origins). React's escaping limits XSS. A production deployment behind one domain could switch to httpOnly cookies + CSRF tokens.

---

## Run it

Install these first:

- [Node.js](https://nodejs.org) 22 or newer
- [Python](https://www.python.org/downloads/) 3.12 or newer
- [MySQL](https://dev.mysql.com/downloads/) 8 (remember the root password, and make sure it is running)
- A free [Groq API key](https://console.groq.com/keys)

Redis is optional (see below).

On Windows, start MySQL from PowerShell opened as administrator: `Start-Service MySQL80`.

### First-time setup

```bash
git clone https://github.com/Piyush05062006/TicketMind.git
cd TicketMind
node scripts/setup-env.js          # creates the three .env files
```

Open `backend/.env` and set `DB_PASSWORD` to your MySQL password.
Open `ai-service/.env` and set `GROQ_API_KEY` to your key. Then:

```bash
cd backend
npm install
npm run migrate                    # creates the database and tables

cd ../ai-service
pip install -r requirements.txt    # large download the first time

cd ../frontend
npm install
```

### Start the app

Use three terminals, each opened in the project folder, and keep all three running.

```bash
cd backend
npm run dev
```

```bash
cd ai-service
python -m uvicorn main:app --port 8000
```

```bash
cd frontend
npm run dev
```

Open http://localhost:5173.

1. Choose **Register your company** and pick a company code.
2. Sign in and upload a PDF under **Knowledge base** (`amazon_merged_sample.pdf` is a sample).
3. Open the signup link from the **Team** tab in a private window and ask a question as a customer.

Press `Ctrl+C` in each terminal to stop.

### Redis (optional)

Without Redis the app works, but caching, login rate limiting and server-side logout are off.
If you have a Redis server, uncomment `REDIS_URL` in `backend/.env` and `ai-service/.env`.

## Upgrading single-company data

`npm run migrate` moves existing users, tickets and AI events into one company (code `default`, or set
`MIGRATION_COMPANY_SLUG` / `MIGRATION_COMPANY_NAME`) and prints its id. Set `LEGACY_COMPANY_ID` to that id for the
AI service so the company keeps its uploaded documents. Back up the database first. Everyone signs in again.

## Tests

| Suite | Command | What it covers |
|---|---|---|
| Backend (Jest + Supertest) | `cd backend && npm test` | 23 tests: company isolation, auth, role escalation, IDOR, rate limiting, token revocation, internal key, CORS, error leakage |
| AI service (pytest) | `cd ai-service && pip install -r requirements-dev.txt && pytest` | 25 tests: company isolation, security incidents, JWT checks, escalation paths, identity from token, prompt fencing, LLM failure, uploads, KB delete |
| RAG evaluation | `cd ai-service && py eval/run_eval.py` | Escalation precision/recall + answer correctness against the real LLM |
| End-to-end | `node scripts/e2e.mjs` (app running) | Full flow across MySQL, Redis, Socket.IO, FastAPI and Groq |

---

## API

**Backend** (`:5000`, Bearer JWT unless noted)

| Method | Path | Who | Description |
|---|---|---|---|
| POST | `/api/auth/register-company` | public | Create a company and its first admin |
| GET | `/api/auth/company/:code` | public | Company name for the signup page |
| POST | `/api/auth/signup` | public | Create customer account in a company |
| GET/POST | `/api/team` | admin | List / add the company's admins |
| POST | `/api/auth/login` | public | Returns JWT (2 h) and user |
| POST | `/api/auth/logout` | any | Revokes the current token |
| GET | `/api/auth/me` | any | Current user |
| GET | `/api/tickets?status=&page=&limit=` | any | Admin: queue. Customer: own tickets |
| GET | `/api/tickets/:id` | owner/admin | Ticket detail |
| POST | `/api/tickets` | customer | Manual ticket |
| PATCH | `/api/tickets/:id/assign` | admin | Assign to me → in progress |
| PATCH | `/api/tickets/:id` | admin | Resolve with `admin_reply` |
| GET/POST | `/api/messages/:ticketId` | owner/admin | Thread |
| GET | `/api/analytics` | admin | Dashboard metrics |
| POST | `/api/internal/tickets`, `/api/internal/ai-events` | AI service (`X-Internal-Key`) | Escalation + metrics |

**AI service** (`:8000`, interactive docs at `/docs`)

| Method | Path | Who | Description |
|---|---|---|---|
| POST | `/api/chat` | customer | Ask a question → answer + sources, or ticket |
| GET | `/api/documents` | admin | Knowledge base documents |
| POST | `/api/ingest` | admin | Upload PDF |
| DELETE | `/api/documents/{name}` | admin | Remove PDF from the index |

**WebSocket events** (Socket.IO, JWT in handshake): `ticket:created`, `ticket:updated`, `message:new`.
Join a thread with `ticket:join` (access-checked).

---

## Project structure

```
backend/        Express API: routes/, middleware/ (auth, rate limit, validation, internal key),
                realtime.js (Socket.IO), redis.js, scripts/ (migrate, create-admin), tests/
ai-service/     FastAPI + LangGraph agent (main.py), tests/, eval/ (dataset + runner + report)
frontend/       React app: components/ (chat, ticket thread, queue, analytics, knowledge base)
db/schema.sql   MySQL schema
scripts/        setup-env.js (creates the .env files), e2e.mjs (end-to-end check of the running stack)
```

## Deploying

- **Frontend:** Vercel or Netlify (`VITE_API_URL`, `VITE_AI_URL` build vars) or any static host (add a Content-Security-Policy there)
- **Backend + AI service:** Render, Railway or Fly.io (`npm run migrate && npm start`, and `uvicorn main:app --host 0.0.0.0`). Set the same `JWT_SECRET` and `INTERNAL_API_KEY` on both
- **MySQL:** any managed MySQL 8 (set `DB_SSL=true` or `DB_SSL_CA` if it requires SSL). **Redis:** Upstash or Redis Cloud
- Set `CORS_ORIGINS` to your real frontend URL on both services

## Current limitations

- Emails are not verified, and anyone who knows a company code can sign up as its customer.
- Company registration is open. Add approval or verification before a public launch (the Groq quota is shared).
- Knowledge base accepts text PDFs only (no scanned images), up to 10 MB.
- Uploaded document indexes live on the AI service's disk, so hosting needs persistent storage.
- Ticket categories and the chat greeting assume an online shop.

## Roadmap

- Email verification, and an optional approved-customer list per company
- Single sign-on from a company's own website
- Stream answers token by token (SSE)
- Hybrid retrieval (BM25 + vectors) and a re-ranker
- httpOnly cookie sessions behind a single domain
- Agent "suggested reply" drafted by the LLM from the thread + knowledge base
