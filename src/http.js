// Small fetch wrapper that throws readable errors.

// Test hook: with MOCK_API_URL set, every external platform URL is sent to a mock server instead
// (https://graph.facebook.com/x → MOCK_API_URL/graph.facebook.com/x). Used by tests/e2e.mjs.
export function external(url) {
  const mock = process.env.MOCK_API_URL;
  if (!mock) return String(url);
  const u = new URL(url);
  if (['localhost', '127.0.0.1'].includes(u.hostname)) return u.toString();
  return `${mock.replace(/\/$/, '')}/${u.host}${u.pathname}${u.search}`;
}
export async function request(url, { method = 'GET', query, form, json, headers = {}, body, raw } = {}) {
  const u = new URL(external(url));
  if (query) for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) u.searchParams.set(k, v);
  const init = { method, headers: { ...headers } };
  if (form) {
    init.body = new URLSearchParams(Object.entries(form).filter(([, v]) => v !== undefined && v !== null));
  } else if (json) {
    init.body = JSON.stringify(json);
    init.headers['Content-Type'] = 'application/json';
  } else if (body) {
    init.body = body;
    if (body?.pipe || body?.getReader) init.duplex = 'half';
  }
  let res;
  try { res = await fetch(u, init); } catch (e) {
    throw new Error(`Could not reach ${u.host}: ${e.cause?.code || e.cause?.message || e.message}`);
  }
  if (raw) return res;
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!res.ok) {
    const msg = data?.error?.message || data?.error_description || data?.error?.errors?.[0]?.message ||
      (typeof data?.error === 'string' ? data.error : '') || data?.debug_message || text.slice(0, 300);
    const e = new Error(`${res.status} ${msg}`);
    e.status = res.status; e.data = data;
    throw e;
  }
  return data;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function poll(fn, { every = 5000, timeout = 20 * 60 * 1000 } = {}) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const r = await fn();
    if (r) return r;
    await sleep(every);
  }
  throw new Error('Timed out waiting for the platform to process the video');
}
