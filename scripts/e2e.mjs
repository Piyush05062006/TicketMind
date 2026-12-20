/**
 * End-to-end check against the running app (backend, AI service and frontend).
 * Cache, logout and rate-limit checks are skipped when the backend has no Redis.
 *   node scripts/e2e.mjs            (registers two throwaway companies itself)
 * Exercises the real MySQL, Redis, Socket.IO, FastAPI + Groq path and the security rules.
 */
import { readFile } from 'fs/promises';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { io } = require('../frontend/node_modules/socket.io-client');

const API = process.env.API_URL || 'http://localhost:5000';
const AI = process.env.AI_URL || 'http://localhost:8000';
const ORIGIN = { Origin: 'http://localhost:5173' };

let passed = 0;
let failed = 0;
const check = (name, ok, extra = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};

async function call(base, path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...ORIGIN, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  return { status: res.status, data, headers: res.headers };
}

const hasRedis = (await call(API, '/health')).data?.redis === true;
const suffix = Date.now();
const company = `e2e-${suffix}`;
const rival = `rival-${suffix}`;
const ADMIN = { company, email: `admin${suffix}@example.com`, password: 'AdminPass123' };
const RIVAL = { company: rival, email: ADMIN.email, password: 'RivalPass123' }; // same email, other company
const alice = { company, full_name: 'Alice Test', email: `alice${suffix}@example.com`, password: 'AlicePass123' };
const bob = { company, full_name: 'Bob Test', email: `bob${suffix}@example.com`, password: 'BobPass1234' };

// ---- two companies register; the first uploads its help document
for (const [admin, name] of [[ADMIN, 'E2E Co'], [RIVAL, 'Rival Co']]) {
  const res = await call(API, '/api/auth/register-company', {
    method: 'POST',
    body: { ...admin, company_name: name, full_name: 'Admin Test' },
  });
  check(`${name} registers`, res.status === 201, res.status);
}
const loginToken = async (who) =>
  (await call(API, '/api/auth/login', { method: 'POST', body: { company: who.company, email: who.email, password: who.password } })).data.token;
const rivalToken = await loginToken(RIVAL);
const form = new FormData();
const pdf = await readFile(new URL('../amazon_merged_sample.pdf', import.meta.url));
form.append('file', new Blob([pdf], { type: 'application/pdf' }), 'help.pdf');
const upload = await fetch(`${AI}/api/ingest`, {
  method: 'POST',
  headers: { ...ORIGIN, Authorization: `Bearer ${await loginToken(ADMIN)}` },
  body: form,
});
check('admin uploads the knowledge base', upload.status === 200, upload.status);

// ---- auth
let r = await call(API, '/api/auth/signup', { method: 'POST', body: { ...alice, role: 'admin' } });
check('signup succeeds', r.status === 201, r.status);
await call(API, '/api/auth/signup', { method: 'POST', body: bob });
r = await call(API, '/api/auth/login', { method: 'POST', body: { company, email: alice.email, password: alice.password } });
check('signup with role=admin still creates a customer', r.data?.user?.role === 'customer', r.data?.user?.role);
const aliceToken = r.data.token;
const bobToken = (await call(API, '/api/auth/login', { method: 'POST', body: { company, email: bob.email, password: bob.password } })).data.token;
r = await call(API, '/api/auth/login', { method: 'POST', body: ADMIN });
check('admin login', r.data?.user?.role === 'admin', r.status);
const adminToken = r.data?.token;

// ---- realtime: admin socket should hear about the escalation
const socket = io(API, { auth: { token: adminToken }, transports: ['websocket'] });
const createdEvent = new Promise((resolve) => {
  socket.on('ticket:created', resolve);
  setTimeout(() => resolve(null), 60000);
});
await new Promise((resolve) => socket.on('connect', resolve));
check('admin Socket.IO connects with JWT', socket.connected);
const bad = io(API, { auth: { token: 'forged' }, transports: ['websocket'] });
const badResult = await new Promise((resolve) => {
  bad.on('connect', () => resolve('connected'));
  bad.on('connect_error', (e) => resolve(e.message));
});
check('Socket.IO rejects a forged token', badResult === 'unauthorized', badResult);
bad.close();

// ---- AI answers from the knowledge base
let t0 = Date.now();
r = await call(AI, '/api/chat', { method: 'POST', token: aliceToken, body: { question: 'How can I track my order?' } });
check('AI answers a documented question', r.status === 200 && r.data.escalate_to_human === false, `${Date.now() - t0} ms: ${r.data?.answer?.slice(0, 70)}`);
check('answer cites its source', r.data?.sources?.length > 0);

// ---- AI escalates and creates a ticket server-side
t0 = Date.now();
r = await call(AI, '/api/chat', {
  method: 'POST',
  token: aliceToken,
  body: { question: 'I was charged twice for order #A-77123 and nobody replied to my emails', customer_id: 1 },
});
const ticketId = r.data?.ticket_id;
check('AI escalates an undocumented problem and creates a ticket', r.data?.escalate_to_human === true && Number.isInteger(ticketId), `${Date.now() - t0} ms, ticket #${ticketId}, priority ${r.data?.priority}`);
const ev = await createdEvent;
check('admin received ticket:created over Socket.IO', ev?.id === ticketId, ev ? `#${ev.id}` : 'timeout');

r = await call(API, `/api/tickets/${ticketId}`, { token: aliceToken });
check('ticket belongs to the logged-in customer (not body customer_id)', r.data?.customer_name === alice.full_name, r.data?.customer_name);
check('ticket has AI triage (category, priority, summary)', !!(r.data?.category && r.data?.priority && r.data?.ai_summary), `${r.data?.category}/${r.data?.priority}`);
r = await call(API, `/api/messages/${ticketId}`, { token: aliceToken });
check('AI transcript stored in the thread', r.data?.length >= 1, `${r.data?.length} messages`);

// ---- IDOR + role checks
check("Bob cannot read Alice's ticket", (await call(API, `/api/tickets/${ticketId}`, { token: bobToken })).status === 404);
check("Bob cannot read Alice's messages", (await call(API, `/api/messages/${ticketId}`, { token: bobToken })).status === 404);
check('customer cannot resolve', (await call(API, `/api/tickets/${ticketId}`, { method: 'PATCH', token: aliceToken, body: { admin_reply: 'x' } })).status === 403);
check('customer cannot upload documents', (await call(AI, '/api/documents', { token: aliceToken })).status === 403);
check('internal API rejects browsers', (await call(API, '/api/internal/tickets', { method: 'POST', token: aliceToken, body: {} })).status === 401);

// ---- admin workflow
r = await call(API, '/api/tickets', { token: adminToken });
check('ticket appears in the admin queue', r.data?.some((t) => t.id === ticketId));
r = await call(API, '/api/tickets', { token: adminToken });
if (hasRedis) check('second queue read is served from Redis', r.headers.get('x-cache') === 'HIT', r.headers.get('x-cache'));
r = await call(API, `/api/tickets/${ticketId}/assign`, { method: 'PATCH', token: adminToken });
check('admin assigns ticket → in_progress', r.data?.status === 'in_progress', r.data?.status);
r = await call(API, `/api/tickets/${ticketId}`, { method: 'PATCH', token: adminToken, body: { admin_reply: 'Refunded the duplicate charge.' } });
check('admin resolves with reply', r.status === 200 && r.data?.ticket?.status === 'resolved');
r = await call(API, `/api/tickets/${ticketId}`, { token: aliceToken });
check('customer sees resolution', r.data?.status === 'resolved' && r.data?.admin_reply === 'Refunded the duplicate charge.');
// the AI service records its metrics in the background, shortly after answering
for (let i = 0; i < 50; i++) {
  r = await call(API, '/api/analytics', { token: adminToken });
  if (r.data?.ai?.total_questions >= 2) break;
  await new Promise((resolve) => setTimeout(resolve, 200));
}
check('analytics counts AI questions', r.data?.ai?.total_questions >= 2, `deflection ${r.data?.ai?.deflection_rate}%`);
r = await call(AI, '/api/documents', { token: adminToken });
check('knowledge base lists the uploaded PDF', r.data?.length >= 1, r.data?.map((d) => `${d.source}:${d.chunks}`).join(', '));

// ---- company isolation
check("other company's admin cannot read the ticket", (await call(API, `/api/tickets/${ticketId}`, { token: rivalToken })).status === 404);
check("other company's admin cannot read the thread", (await call(API, `/api/messages/${ticketId}`, { token: rivalToken })).status === 404);
check("other company's queue is empty", (await call(API, '/api/tickets?status=all', { token: rivalToken })).data?.length === 0);
check("other company's analytics are empty", (await call(API, '/api/analytics', { token: rivalToken })).data?.ai?.total_questions === 0);
check("other company's knowledge base is empty", (await call(AI, '/api/documents', { token: rivalToken })).data?.length === 0);

if (hasRedis) {
  // ---- logout revokes on BOTH services (shared Redis)
  await call(API, '/api/auth/logout', { method: 'POST', token: aliceToken });
  check('revoked token rejected by backend', (await call(API, '/api/tickets', { token: aliceToken })).status === 401);
  check('revoked token rejected by AI service', (await call(AI, '/api/chat', { method: 'POST', token: aliceToken, body: { question: 'hi' } })).status === 401);

  // ---- brute force protection (Redis)
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await call(API, '/api/auth/login', { method: 'POST', body: { company, email: bob.email, password: 'wrong' } })).status);
  check('6th wrong password is rate limited', codes[5] === 429, codes.join(','));
}

socket.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
