// All URLs come from env (frontend/.env): VITE_API_URL, VITE_AI_URL
export const BACKEND_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
export const AI_URL = import.meta.env.VITE_AI_URL || 'http://localhost:8000';

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

/** fetch wrapper: adds the JWT, parses JSON, throws readable errors, logs out on 401. */
export async function apiFetch(url, { method = 'GET', body, auth = true, ...rest } = {}) {
  const token = localStorage.getItem('tm_token');
  const headers = { ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) };
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url, {
    method,
    headers,
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    ...rest,
  });
  const data = await res.json().catch(() => ({}));

  if (res.status === 401 && auth) onUnauthorized();
  if (!res.ok) {
    const detail = data.errors?.map((e) => e.message).join(', ');
    throw new Error(detail || data.message || data.detail || `Request failed (${res.status})`);
  }
  return data;
}
